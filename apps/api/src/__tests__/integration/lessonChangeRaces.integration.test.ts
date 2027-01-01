// Two requests changing the same lesson at the same moment (ADR 051).
//
// Each test holds the lesson row, lines both requests up behind it in a known
// order, then lets go. Every request has read the lesson by then, so the second
// one is working from what it saw before the first one finished. It must
// notice and refuse, never write over the first.

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray, sql } from "drizzle-orm";
import { priceForLesson } from "@swim-app/shared";

import { createApp } from "../../app";
import { db } from "../../db/client";
import {
  availabilitySeasons,
  bookingBatches,
  bulkCancellations,
  coachNotifications,
  householdBalanceLedger,
  lessonEmailOutbox,
  lessonSwimmers,
  lessons,
  profiles,
  swimmers,
} from "../../db/schema";
import { cancelFutureLessons } from "../../services/accountDeletion/deletion";
import { getHouseholdBalance } from "../../services/balance";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  pickActiveSharedLocationIds,
  seedHouseholdBalanceForTest,
  settleAndCleanupCoachNotificationsForHousehold,
  type TestUser,
} from "./helpers";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const SEED_BALANCE_CENTS = 200_000;
const PRICE_30 = priceForLesson(30, 1);
const CRON_SECRET = process.env["CRON_SECRET"] ?? "test-cron-secret-aaaaaaaaaaaaaaaaaa";

const app = createApp(pino({ level: "silent" }));

let coach: TestUser;
let owner: TestUser;
let swimmerId: string;
let locationId: string;
let originalSeasons: Array<{ id: string; teachesDays: number[] }> = [];

type LessonStatus = (typeof lessons.$inferSelect)["status"];

interface Answer {
  status: number;
  body: Record<string, unknown>;
}

async function seedLesson(
  overrides: {
    startsAt?: Date;
    status?: LessonStatus;
    batchId?: string;
    expiresAt?: Date;
  } = {},
): Promise<string> {
  const [row] = await adminDb()
    .insert(lessons)
    .values({
      householdId: owner.householdId,
      locationId,
      startsAt: new Date(Date.now() + 20 * DAY_MS),
      durationMinutes: 30,
      type: "private",
      status: "approved",
      requestedBy: owner.userId,
      ...overrides,
    })
    .returning({ id: lessons.id });
  const lessonId = row!.id;
  await adminDb().insert(lessonSwimmers).values({ lessonId, swimmerId });
  await adminDb().insert(householdBalanceLedger).values({
    householdId: owner.householdId,
    actorId: owner.userId,
    entryType: "lesson_charge",
    amountCents: -PRICE_30,
    lessonId,
  });
  return lessonId;
}

async function seedBatch(status: LessonStatus, lessonCount: number) {
  const [batch] = await adminDb()
    .insert(bookingBatches)
    .values({ householdId: owner.householdId, createdBy: owner.userId, mode: "manual" })
    .returning({ id: bookingBatches.id });
  const lessonIds: string[] = [];
  for (let index = 0; index < lessonCount; index++) {
    lessonIds.push(
      await seedLesson({
        batchId: batch!.id,
        status,
        startsAt: new Date(Date.now() + (20 + index * 7) * DAY_MS),
      }),
    );
  }
  return { batchId: batch!.id, lessonIds };
}

async function readLesson(lessonId: string) {
  const [row] = await adminDb().select().from(lessons).where(eq(lessons.id, lessonId)).limit(1);
  return row!;
}

// What the family is paying for this lesson right now: charges minus refunds.
async function paidForLesson(lessonId: string): Promise<number> {
  const rows = await adminDb()
    .select({ amountCents: householdBalanceLedger.amountCents })
    .from(householdBalanceLedger)
    .where(eq(householdBalanceLedger.lessonId, lessonId));
  return rows.reduce((total, row) => total - row.amountCents, 0);
}

async function countWaiting(): Promise<number> {
  const rows = await adminDb().execute<{ total: number }>(sql`
    SELECT count(*)::int AS total FROM pg_stat_activity
    WHERE datname = current_database() AND wait_event_type = 'Lock'
  `);
  return rows[0]!.total;
}

async function waitUntilQueued(target: number, settled: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (settled() || (await countWaiting()) >= target) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`no ${target} requests waiting on the lesson`);
}

async function race(
  lessonId: string,
  first: () => Promise<Answer>,
  second: () => Promise<Answer>,
): Promise<[Answer, Answer]> {
  let firstAnswer!: Promise<Answer>;
  let secondAnswer!: Promise<Answer>;
  await adminDb().transaction(async (tx) => {
    await tx.execute(sql`SELECT id FROM lessons WHERE id = ${lessonId}::uuid FOR UPDATE`);
    let firstSettled = false;
    firstAnswer = first().finally(() => {
      firstSettled = true;
    });
    await waitUntilQueued(1, () => firstSettled);
    let secondSettled = false;
    secondAnswer = second().finally(() => {
      secondSettled = true;
    });
    await waitUntilQueued(2, () => secondSettled);
  });
  return Promise.all([firstAnswer, secondAnswer]);
}

async function send(
  user: TestUser,
  method: "get" | "post" | "patch" | "delete",
  path: string,
  body?: object,
): Promise<Answer> {
  const pending = request(app)[method](path).set("Authorization", `Bearer ${user.accessToken}`);
  const response = await (body ? pending.send(body) : pending);
  return { status: response.status, body: response.body as Record<string, unknown> };
}

const cancelAs = (user: TestUser, lessonId: string) => () =>
  send(user, "delete", `/lessons/${lessonId}`);

const resizeAsParent = (lessonId: string, durationMinutes: number) => () =>
  send(owner, "patch", `/lessons/${lessonId}`, { durationMinutes });

const coachMove = (lessonId: string, startsAt: Date) => () =>
  send(coach, "patch", `/lessons/${lessonId}`, {
    startsAt: startsAt.toISOString(),
    overrideWindow: true,
    acknowledgedWarnings: {
      outsideHours: true,
      maxAdvanceExceeded: true,
      travelBufferViolated: true,
      dailyCapExceeded: true,
      blockedTimeOverlap: true,
    },
  });

async function openSlots(howMany: number): Promise<Date[]> {
  const found: Date[] = [];
  for (let week = 1; week < 9 && found.length < howMany; week++) {
    const response = await request(app)
      .get("/lessons/available-range")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .query({
        view: "week",
        date: new Date(Date.now() + week * 7 * DAY_MS).toISOString().slice(0, 10),
        durationMinutes: "60",
        locationId,
      });
    const days = (response.body.days ?? []) as Array<{
      slots: Array<{ startsAt: string; state: string }>;
    }>;
    const open = days.flatMap((day) => day.slots).find((slot) => slot.state === "available");
    if (open) found.push(new Date(open.startsAt));
  }
  if (found.length < howMany) throw new Error(`only ${found.length} open slots`);
  return found;
}

function movedTo(days: number): Date {
  const date = new Date(Date.now() + days * DAY_MS);
  date.setUTCMinutes(0, 0, 0);
  date.setUTCHours(20);
  return date;
}

beforeAll(async () => {
  coach = await createTestUser("race-coach");
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, coach.userId));
  owner = await createTestUser("race-owner");
  locationId = (await pickActiveSharedLocationIds(1))[0]!;
  const [swimmer] = await adminDb()
    .insert(swimmers)
    .values({
      firstName: "Race",
      lastName: "Swimmer",
      birthDate: "2016-01-01",
      sex: "male",
      isPublic: false,
      householdId: owner.householdId,
    })
    .returning({ id: swimmers.id });
  swimmerId = swimmer!.id;
  originalSeasons = await adminDb()
    .select({ id: availabilitySeasons.id, teachesDays: availabilitySeasons.teachesDays })
    .from(availabilitySeasons);
  await adminDb().update(availabilitySeasons).set({ teachesDays: [1, 2, 3, 4, 5, 6, 7] });
  await seedHouseholdBalanceForTest({
    householdId: owner.householdId,
    actorId: owner.userId,
    amountCents: SEED_BALANCE_CENTS,
  });
});

afterEach(async () => {
  // Post-commit sends run as microtasks; let them settle before deleting rows.
  await new Promise((resolve) => setTimeout(resolve, 150));
  await settleAndCleanupCoachNotificationsForHousehold(owner.householdId);
  const batches = await adminDb()
    .select({ id: bookingBatches.id })
    .from(bookingBatches)
    .where(eq(bookingBatches.householdId, owner.householdId));
  const rows = await adminDb()
    .select({ id: lessons.id })
    .from(lessons)
    .where(eq(lessons.householdId, owner.householdId));
  const lessonIds = rows.map((row) => row.id);
  const batchIds = batches.map((row) => row.id);
  await adminDb()
    .delete(lessonEmailOutbox)
    .where(eq(lessonEmailOutbox.householdId, owner.householdId));
  await adminDb().delete(bulkCancellations).where(eq(bulkCancellations.coachProfileId, coach.userId));
  if (batchIds.length > 0) {
    await adminDb().delete(coachNotifications).where(inArray(coachNotifications.batchId, batchIds));
    await adminDb().delete(lessonEmailOutbox).where(inArray(lessonEmailOutbox.batchId, batchIds));
  }
  if (lessonIds.length > 0) {
    await adminDb()
      .delete(lessonEmailOutbox)
      .where(inArray(lessonEmailOutbox.lessonId, lessonIds));
    await adminDb().delete(lessonSwimmers).where(inArray(lessonSwimmers.lessonId, lessonIds));
    await adminDb().transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL session_replication_role = replica`);
      await tx
        .delete(householdBalanceLedger)
        .where(inArray(householdBalanceLedger.lessonId, lessonIds));
    });
    await adminDb().delete(lessons).where(inArray(lessons.id, lessonIds));
  }
  if (batchIds.length > 0) {
    await adminDb().delete(bookingBatches).where(inArray(bookingBatches.id, batchIds));
  }
});

afterAll(async () => {
  for (const season of originalSeasons) {
    await adminDb()
      .update(availabilitySeasons)
      .set({ teachesDays: season.teachesDays })
      .where(eq(availabilitySeasons.id, season.id));
  }
  await owner.cleanup();
  await coach.cleanup();
  await closeAdminDb();
});

function expectRefused(answer: Answer): void {
  expect(answer).toMatchObject({ status: 409, body: { error: "lesson_changed" } });
}

describe("family requests", () => {
  it("cancel, then move: the lesson stays canceled and refunded", async () => {
    const [current, target] = await openSlots(2);
    const lessonId = await seedLesson({ startsAt: current! });

    const [canceled, moved] = await race(lessonId, cancelAs(owner, lessonId), () =>
      send(owner, "patch", `/lessons/${lessonId}`, { startsAt: target!.toISOString() }),
    );

    expect(canceled.status).toBe(200);
    expectRefused(moved);
    expect((await readLesson(lessonId)).status).toBe("canceled");
    expect(await paidForLesson(lessonId)).toBe(0);
  });

  it("move, then cancel: the lesson stays booked at the new time and paid for", async () => {
    const [current, target] = await openSlots(2);
    const lessonId = await seedLesson({ startsAt: current! });

    const [moved, canceled] = await race(
      lessonId,
      () => send(owner, "patch", `/lessons/${lessonId}`, { startsAt: target!.toISOString() }),
      cancelAs(owner, lessonId),
    );

    expect(moved.status).toBe(200);
    expectRefused(canceled);
    expect(await readLesson(lessonId)).toMatchObject({ status: "approved", startsAt: target });
    expect(await paidForLesson(lessonId)).toBe(PRICE_30);
  });

  it("two length changes: the family pays for the length the lesson has", async () => {
    const [current] = await openSlots(1);
    const lessonId = await seedLesson({ startsAt: current! });

    const [longer, doubled] = await race(
      lessonId,
      resizeAsParent(lessonId, 60),
      resizeAsParent(lessonId, 60),
    );

    expect(longer.status).toBe(200);
    expectRefused(doubled);
    expect((await readLesson(lessonId)).durationMinutes).toBe(60);
    expect(await paidForLesson(lessonId)).toBe(PRICE_30 * 2);
  });

  it("two cancels: one refund and one email", async () => {
    const lessonId = await seedLesson();
    const before = await getHouseholdBalance(owner.householdId);

    const [canceled, repeated] = await race(
      lessonId,
      cancelAs(owner, lessonId),
      cancelAs(owner, lessonId),
    );

    expect(canceled.status).toBe(200);
    expectRefused(repeated);
    expect(await getHouseholdBalance(owner.householdId)).toBe(before + PRICE_30);
    const emails = await adminDb()
      .select({ id: lessonEmailOutbox.id })
      .from(lessonEmailOutbox)
      .where(
        and(
          eq(lessonEmailOutbox.lessonId, lessonId),
          eq(lessonEmailOutbox.event, "lesson_canceled"),
        ),
      );
    expect(emails).toHaveLength(1);
  });

  it("cancel the rest of a set, then cancel one of them: neither request crashes", async () => {
    const { batchId, lessonIds } = await seedBatch("approved", 3);
    const before = await getHouseholdBalance(owner.householdId);

    const [all, one] = await race(
      lessonIds[0]!,
      () => send(owner, "delete", `/lessons/batch/${batchId}/remaining`),
      cancelAs(owner, lessonIds[0]!),
    );

    expect(all).toMatchObject({ status: 200, body: { canceledCount: 3 } });
    expectRefused(one);
    expect(await getHouseholdBalance(owner.householdId)).toBe(before + PRICE_30 * 3);
  });

  it("cancel one of a set, then cancel the rest: each lesson is refunded once", async () => {
    const { batchId, lessonIds } = await seedBatch("approved", 3);
    const before = await getHouseholdBalance(owner.householdId);

    const [one, rest] = await race(lessonIds[0]!, cancelAs(owner, lessonIds[0]!), () =>
      send(owner, "delete", `/lessons/batch/${batchId}/remaining`),
    );

    expect(one.status).toBe(200);
    expect(rest).toMatchObject({
      status: 200,
      body: { canceledCount: 2, totalRefundAmountCents: PRICE_30 * 2 },
    });
    expect(await getHouseholdBalance(owner.householdId)).toBe(before + PRICE_30 * 3);
  });
});

describe("coach requests", () => {
  it("move, then approve: the coach approves the time they can see", async () => {
    const lessonId = await seedLesson({ status: "pending" });

    const [moved, approved] = await race(lessonId, coachMove(lessonId, movedTo(44)), () =>
      send(coach, "patch", `/coach/lessons/${lessonId}/approve`),
    );

    expect(moved.status).toBe(200);
    expectRefused(approved);
    expect((await readLesson(lessonId)).status).toBe("pending");
  });

  it("move, then decline: the moved request is not declined or refunded", async () => {
    const lessonId = await seedLesson({ status: "pending" });

    const [moved, declined] = await race(lessonId, coachMove(lessonId, movedTo(44)), () =>
      send(coach, "patch", `/coach/lessons/${lessonId}/decline`, {}),
    );

    expect(moved.status).toBe(200);
    expectRefused(declined);
    expect((await readLesson(lessonId)).status).toBe("pending");
    expect(await paidForLesson(lessonId)).toBe(PRICE_30);
  });

  it("family cancels, then the coach approves: the lesson stays canceled", async () => {
    const lessonId = await seedLesson({ status: "pending" });

    const [canceled, approved] = await race(lessonId, cancelAs(owner, lessonId), () =>
      send(coach, "patch", `/coach/lessons/${lessonId}/approve`),
    );

    expect(canceled.status).toBe(200);
    expectRefused(approved);
    expect((await readLesson(lessonId)).status).toBe("canceled");
  });

  it("decline, then the family cancels: the decline stands", async () => {
    const lessonId = await seedLesson({ status: "pending" });

    const [declined, canceled] = await race(
      lessonId,
      () => send(coach, "patch", `/coach/lessons/${lessonId}/decline`, {}),
      cancelAs(owner, lessonId),
    );

    expect(declined.status).toBe(200);
    expectRefused(canceled);
    expect((await readLesson(lessonId)).status).toBe("declined");
  });

  it("no-show, then cancel: the no-show stands", async () => {
    const lessonId = await seedLesson({ startsAt: new Date(Date.now() - 2 * HOUR_MS) });

    const [marked, canceled] = await race(
      lessonId,
      () => send(coach, "patch", `/coach/lessons/${lessonId}/no-show`, {}),
      cancelAs(coach, lessonId),
    );

    expect(marked.status).toBe(200);
    expectRefused(canceled);
    expect((await readLesson(lessonId)).status).toBe("no_show");
  });

  it("two no-show undos: the family is charged again once", async () => {
    const lessonId = await seedLesson({ startsAt: new Date(Date.now() - 2 * HOUR_MS) });
    await send(coach, "patch", `/coach/lessons/${lessonId}/no-show`, {});
    const undo = () =>
      send(coach, "patch", `/coach/lessons/${lessonId}/no-show/undo`, { chargeType: "balance" });

    const [undone, repeated] = await race(lessonId, undo, undo);

    expect(undone.status).toBe(200);
    expectRefused(repeated);
    expect(await paidForLesson(lessonId)).toBe(PRICE_30);
  });

  it("move, then move to the next open pool: the second is refused", async () => {
    const lessonId = await seedLesson();

    const [moved, autoMoved] = await race(lessonId, coachMove(lessonId, movedTo(44)), () =>
      send(coach, "post", `/coach/lessons/${lessonId}/auto-move`),
    );

    expect(moved.status).toBe(200);
    expectRefused(autoMoved);
  });

  it("approve all, then move one: the approval is not undone", async () => {
    const { batchId, lessonIds } = await seedBatch("pending", 2);

    const [approved, moved] = await race(
      lessonIds[0]!,
      () => send(coach, "patch", `/coach/lessons/batch/${batchId}/approve-pending`),
      coachMove(lessonIds[0]!, movedTo(47)),
    );

    expect(approved.status).toBe(200);
    expectRefused(moved);
    expect((await readLesson(lessonIds[0]!)).status).toBe("approved");
  });

  it("decline all, then move one: the decline is not undone", async () => {
    const { batchId, lessonIds } = await seedBatch("pending", 2);

    const [declined, moved] = await race(
      lessonIds[0]!,
      () => send(coach, "patch", `/coach/batches/${batchId}/decline-pending`, {}),
      coachMove(lessonIds[0]!, movedTo(47)),
    );

    expect(declined.status).toBe(200);
    expectRefused(moved);
    expect((await readLesson(lessonIds[0]!)).status).toBe("declined");
  });

  it("cancel all, then move one: the lesson stays canceled", async () => {
    const { batchId, lessonIds } = await seedBatch("approved", 2);

    const [canceled, moved] = await race(
      lessonIds[0]!,
      () => send(coach, "delete", `/coach/batches/${batchId}/remaining`),
      coachMove(lessonIds[0]!, movedTo(47)),
    );

    expect(canceled.status).toBe(200);
    expectRefused(moved);
    expect((await readLesson(lessonIds[0]!)).status).toBe("canceled");
  });

  it("bulk cancel a day, then move a lesson off it: the lesson stays canceled", async () => {
    const startsAt = movedTo(51);
    const lessonId = await seedLesson({ startsAt });
    const date = startsAt.toISOString().slice(0, 10);

    const [canceled, moved] = await race(
      lessonId,
      () =>
        send(coach, "post", "/coach/lessons/bulk-cancel", {
          startDate: date,
          endDate: date,
          blockRange: false,
        }),
      coachMove(lessonId, movedTo(47)),
    );

    expect(canceled.status).toBeLessThan(300);
    expectRefused(moved);
    expect((await readLesson(lessonId)).status).toBe("canceled");
    expect(await paidForLesson(lessonId)).toBe(0);
  });
});

describe("automatic changes", () => {
  it.each([
    [
      "the timer",
      async (): Promise<Answer> => {
        const response = await request(app)
          .post("/internal/cron/tick")
          .set("cron-secret", CRON_SECRET);
        return { status: response.status, body: response.body as Record<string, unknown> };
      },
    ],
    ["the coach's list", () => send(coach, "get", "/coach/lessons?status=pending")],
  ])("request expires through %s, then the family cancels: it stays expired", async (_name, expire) => {
    const lessonId = await seedLesson({
      status: "pending",
      expiresAt: new Date(Date.now() - HOUR_MS),
    });

    const [expired, canceled] = await race(lessonId, expire, cancelAs(owner, lessonId));

    expect(expired.status).toBe(200);
    expectRefused(canceled);
    expect((await readLesson(lessonId)).status).toBe("expired");
    expect(await paidForLesson(lessonId)).toBe(0);
  });

  it("account deletion cancels the lesson, then the coach moves it: it stays canceled", async () => {
    const lessonId = await seedLesson();

    const [, moved] = await race(
      lessonId,
      async () => {
        await db.transaction((tx) =>
          cancelFutureLessons(tx, owner.householdId, owner.userId, new Date()),
        );
        return { status: 200, body: {} };
      },
      coachMove(lessonId, movedTo(44)),
    );

    expectRefused(moved);
    expect((await readLesson(lessonId)).status).toBe("canceled");
    expect(await paidForLesson(lessonId)).toBe(0);
  });
});
