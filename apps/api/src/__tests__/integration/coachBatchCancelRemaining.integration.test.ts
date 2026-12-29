// DELETE /coach/batches/:id/remaining, the money fields GET
// /coach/batches/:id reports for it, and PATCH
// /coach/batches/:id/decline-pending, against the real DB.
//
// Each test seeds one batch directly: two upcoming approved lessons (one with a
// calendar invite), one upcoming request, one past approved lesson, and one
// already canceled lesson. Only the three upcoming active ones may be canceled,
// and only the request may be declined.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  seedHouseholdBalanceForTest,
  settleAndCleanupCoachNotificationsForHousehold,
  type TestUser,
} from "./helpers";
import {
  bookingBatches,
  coachNotifications,
  householdAuditLog,
  householdBalanceLedger,
  lessonEmailOutbox,
  lessonLocations,
  lessonSwimmers,
  lessons,
  profiles,
  swimmers,
} from "../../db/schema";
import { __setClockForTests } from "../../lib/clock";
import { getHouseholdBalance } from "../../services/balance";
import * as googleSync from "../../services/googleCalendarSync";
import * as emailSender from "../../services/emails/sender";
import type { BatchEmailPayload } from "../../services/emails/batchTypes";

const PINNED_NOW = new Date("2035-11-05T18:00:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const PRICE_CENTS = 6000;
const SEED_BALANCE_CENTS = 100_000;

const app = createApp(pino({ level: "silent" }));

let coach: TestUser;
let owner: TestUser;
let locationId: string;
let swimmerId: string;

interface SeededBatch {
  batchId: string;
  invitedId: string;
  uninvitedId: string;
  pendingId: string;
  pastId: string;
  canceledId: string;
}

async function seedLesson(
  batchId: string,
  dayOffset: number,
  status: "approved" | "pending" | "canceled",
  options: { isInvited?: boolean; isCharged?: boolean } = {},
): Promise<string> {
  const rows = await adminDb()
    .insert(lessons)
    .values({
      batchId,
      householdId: owner.householdId,
      locationId,
      startsAt: new Date(PINNED_NOW.getTime() + dayOffset * DAY_MS),
      durationMinutes: 30,
      type: "private",
      status,
      requestedBy: owner.userId,
      ...(options.isInvited && { calendarInviteSentAt: PINNED_NOW, calendarSequence: 1 }),
    })
    .returning({ id: lessons.id });
  const lessonId = rows[0]!.id;
  await adminDb().insert(lessonSwimmers).values({ lessonId, swimmerId });
  if (options.isCharged) {
    await adminDb().insert(householdBalanceLedger).values({
      householdId: owner.householdId,
      actorId: owner.userId,
      entryType: "lesson_charge",
      amountCents: -PRICE_CENTS,
      lessonId,
    });
  }
  return lessonId;
}

async function seedBatch(): Promise<SeededBatch> {
  const batchRows = await adminDb()
    .insert(bookingBatches)
    .values({ householdId: owner.householdId, createdBy: owner.userId, mode: "manual" })
    .returning({ id: bookingBatches.id });
  const batchId = batchRows[0]!.id;
  return {
    batchId,
    pastId: await seedLesson(batchId, -2, "approved", { isCharged: true }),
    invitedId: await seedLesson(batchId, 7, "approved", { isInvited: true, isCharged: true }),
    // Free lesson: canceling it refunds nothing.
    uninvitedId: await seedLesson(batchId, 8, "approved"),
    pendingId: await seedLesson(batchId, 9, "pending", { isCharged: true }),
    canceledId: await seedLesson(batchId, 10, "canceled"),
  };
}

async function cleanupBatches(): Promise<void> {
  await settleAndCleanupCoachNotificationsForHousehold(owner.householdId);
  const batchRows = await adminDb()
    .select({ id: bookingBatches.id })
    .from(bookingBatches)
    .where(eq(bookingBatches.householdId, owner.householdId));
  const batchIds = batchRows.map((row) => row.id);
  if (batchIds.length === 0) return;
  const lessonRows = await adminDb()
    .select({ id: lessons.id })
    .from(lessons)
    .where(inArray(lessons.batchId, batchIds));
  const lessonIds = lessonRows.map((row) => row.id);
  await adminDb().delete(coachNotifications).where(inArray(coachNotifications.batchId, batchIds));
  await adminDb().delete(lessonEmailOutbox).where(inArray(lessonEmailOutbox.batchId, batchIds));
  if (lessonIds.length > 0) {
    await adminDb().delete(lessonSwimmers).where(inArray(lessonSwimmers.lessonId, lessonIds));
    await adminDb().delete(lessons).where(inArray(lessons.id, lessonIds));
  }
  await adminDb().delete(bookingBatches).where(inArray(bookingBatches.id, batchIds));
  await adminDb()
    .delete(householdAuditLog)
    .where(
      and(
        eq(householdAuditLog.householdId, owner.householdId),
        inArray(householdAuditLog.action, [
          "lesson_batch_canceled_remaining",
          "lesson_batch_declined",
        ]),
      ),
    );
}

function declinePending(batchId: string, user: TestUser, body: object = {}) {
  return request(app)
    .patch(`/coach/batches/${batchId}/decline-pending`)
    .set("Authorization", `Bearer ${user.accessToken}`)
    .send(body);
}

function cancelRemaining(batchId: string, user: TestUser) {
  return request(app)
    .delete(`/coach/batches/${batchId}/remaining`)
    .set("Authorization", `Bearer ${user.accessToken}`);
}

async function readStatuses(batchId: string): Promise<Record<string, string>> {
  const rows = await adminDb()
    .select({ id: lessons.id, status: lessons.status })
    .from(lessons)
    .where(eq(lessons.batchId, batchId))
    .orderBy(asc(lessons.startsAt));
  return Object.fromEntries(rows.map((row) => [row.id, row.status]));
}

beforeAll(async () => {
  coach = await createTestUser("coach-batch-cancel-coach");
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, coach.userId));
  owner = await createTestUser("coach-batch-cancel-owner");
  await seedHouseholdBalanceForTest({
    householdId: owner.householdId,
    actorId: owner.userId,
    amountCents: SEED_BALANCE_CENTS,
  });

  const locationRows = await adminDb()
    .select({ id: lessonLocations.id })
    .from(lessonLocations)
    .where(and(eq(lessonLocations.isActive, true), isNull(lessonLocations.householdId)))
    .limit(1);
  locationId = locationRows[0]!.id;

  const swimmerRows = await adminDb()
    .insert(swimmers)
    .values({
      firstName: "Casey",
      lastName: "Cancel",
      birthDate: "2016-01-01",
      sex: "female",
      isPublic: false,
      householdId: owner.householdId,
    })
    .returning({ id: swimmers.id });
  swimmerId = swimmerRows[0]!.id;
});

afterAll(async () => {
  try {
    if (swimmerId) await adminDb().delete(swimmers).where(eq(swimmers.id, swimmerId));
    await owner?.cleanup();
    await coach?.cleanup();
  } finally {
    await closeAdminDb();
  }
});

beforeEach(() => {
  __setClockForTests(PINNED_NOW);
  vi.spyOn(googleSync, "syncLessonToGoogle").mockResolvedValue(undefined);
  vi.spyOn(emailSender, "sendLessonEmailOutboxRow").mockResolvedValue(undefined);
});

afterEach(async () => {
  await cleanupBatches();
  vi.restoreAllMocks();
  __setClockForTests(null);
});

describe("DELETE /coach/batches/:id/remaining", () => {
  it("cancels only the upcoming active lessons and refunds exactly what the page previewed", async () => {
    const batch = await seedBatch();
    const balanceBefore = await getHouseholdBalance(owner.householdId);

    const detail = await request(app)
      .get(`/coach/batches/${batch.batchId}`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.householdId).toBe(owner.householdId);
    expect(detail.body.balanceCents).toBe(balanceBefore);
    expect(detail.body.cancelRemaining).toEqual({
      lessonCount: 3,
      refundCents: PRICE_CENTS * 2,
    });

    const cancel = await cancelRemaining(batch.batchId, coach);
    expect(cancel.status).toBe(200);
    expect(cancel.body.canceledCount).toBe(detail.body.cancelRemaining.lessonCount);
    expect(cancel.body.totalRefundAmountCents).toBe(detail.body.cancelRemaining.refundCents);
    expect(cancel.body.newBalanceCents).toBe(balanceBefore + PRICE_CENTS * 2);
    expect(await getHouseholdBalance(owner.householdId)).toBe(balanceBefore + PRICE_CENTS * 2);

    expect(await readStatuses(batch.batchId)).toEqual({
      [batch.pastId]: "approved",
      [batch.invitedId]: "canceled",
      [batch.uninvitedId]: "canceled",
      [batch.pendingId]: "canceled",
      [batch.canceledId]: "canceled",
    });
  });

  it("writes one email, one audit row with the coach as actor, and no coach alert", async () => {
    const batch = await seedBatch();
    expect((await cancelRemaining(batch.batchId, coach)).status).toBe(200);

    const outboxRows = await adminDb()
      .select()
      .from(lessonEmailOutbox)
      .where(eq(lessonEmailOutbox.batchId, batch.batchId));
    expect(outboxRows).toHaveLength(1);
    expect(outboxRows[0]!.event).toBe("batch_canceled");
    expect(outboxRows[0]!.recipientProfileIds).toEqual([owner.userId]);
    const payload = outboxRows[0]!.payload as BatchEmailPayload;
    expect(payload.swimmerFirstNames).toEqual(["Casey"]);
    expect(
      payload.lessons.map(({ lessonId, wasInvited, calendarSequence }) => ({
        lessonId,
        wasInvited,
        calendarSequence,
      })),
    ).toEqual([
      { lessonId: batch.invitedId, wasInvited: true, calendarSequence: 1 },
      { lessonId: batch.uninvitedId, wasInvited: false, calendarSequence: 0 },
      { lessonId: batch.pendingId, wasInvited: false, calendarSequence: 0 },
    ]);

    const auditRows = await adminDb()
      .select()
      .from(householdAuditLog)
      .where(
        and(
          eq(householdAuditLog.householdId, owner.householdId),
          eq(householdAuditLog.action, "lesson_batch_canceled_remaining"),
        ),
      );
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]!.actorId).toBe(coach.userId);

    const alertRows = await adminDb()
      .select({ id: coachNotifications.id })
      .from(coachNotifications)
      .where(eq(coachNotifications.batchId, batch.batchId));
    expect(alertRows).toHaveLength(0);
  });

  it("returns 409 the second time and refunds nothing more", async () => {
    const batch = await seedBatch();
    const first = await cancelRemaining(batch.batchId, coach);
    const second = await cancelRemaining(batch.batchId, coach);
    expect(second.status).toBe(409);
    expect(second.body.error).toBe("no_remaining_lessons");
    expect(await getHouseholdBalance(owner.householdId)).toBe(first.body.newBalanceCents);
  });

  it("returns 404 for an unknown batch", async () => {
    const unknownId = "00000000-0000-4000-8000-000000000000";
    expect((await cancelRemaining(unknownId, coach)).status).toBe(404);
  });

  it("returns 403 for the batch's own parent and changes nothing", async () => {
    const batch = await seedBatch();
    const before = await readStatuses(batch.batchId);
    expect((await cancelRemaining(batch.batchId, owner)).status).toBe(403);
    expect(await readStatuses(batch.batchId)).toEqual(before);
  });
});

describe("PATCH /coach/batches/:id/decline-pending", () => {
  it("does not supersede an older batch email, but a cancel does", async () => {
    const batch = await seedBatch();
    expect((await declinePending(batch.batchId, coach)).status).toBe(200);
    const outboxFilter = eq(lessonEmailOutbox.batchId, batch.batchId);
    await adminDb().update(lessonEmailOutbox).set({ sentAt: new Date() }).where(outboxFilter);
    const [declineRow] = await adminDb().select().from(lessonEmailOutbox).where(outboxFilter);
    const { declined: _declined, ...payload } = declineRow!.payload as BatchEmailPayload;
    const olderRow = {
      batchId: batch.batchId,
      event: "batch_canceled" as const,
      payload,
      createdAt: new Date(declineRow!.createdAt.getTime() - 60_000),
    };
    expect(await emailSender.evaluateBatchSupersede(olderRow, new Map())).toBeNull();

    expect((await cancelRemaining(batch.batchId, coach)).status).toBe(200);
    await adminDb().update(lessonEmailOutbox).set({ sentAt: new Date() }).where(outboxFilter);
    expect(await emailSender.evaluateBatchSupersede(olderRow, new Map())).toBe(
      "newer_sent_batch_row",
    );
  });

  it("declines only the requests, refunds them, and writes one email and one audit row", async () => {
    const batch = await seedBatch();
    const secondPendingId = await seedLesson(batch.batchId, 11, "pending", { isCharged: true });
    const balanceBefore = await getHouseholdBalance(owner.householdId);

    const decline = await declinePending(batch.batchId, coach, { reason: "Pool closed" });
    expect(decline.status).toBe(200);
    expect(decline.body).toEqual({
      batchId: batch.batchId,
      declinedLessonIds: [batch.pendingId, secondPendingId],
      declinedCount: 2,
      totalRefundAmountCents: PRICE_CENTS * 2,
      newBalanceCents: balanceBefore + PRICE_CENTS * 2,
    });
    expect(await getHouseholdBalance(owner.householdId)).toBe(balanceBefore + PRICE_CENTS * 2);
    expect(await readStatuses(batch.batchId)).toEqual({
      [batch.pastId]: "approved",
      [batch.invitedId]: "approved",
      [batch.uninvitedId]: "approved",
      [batch.pendingId]: "declined",
      [batch.canceledId]: "canceled",
      [secondPendingId]: "declined",
    });

    const declinedRows = await adminDb()
      .select({ declinedBy: lessons.declinedBy, declineReason: lessons.declineReason })
      .from(lessons)
      .where(inArray(lessons.id, [batch.pendingId, secondPendingId]));
    expect(declinedRows).toEqual([
      { declinedBy: coach.userId, declineReason: "Pool closed" },
      { declinedBy: coach.userId, declineReason: "Pool closed" },
    ]);

    // batchId rows plus any per-lesson rows: the family gets exactly one.
    const batchOutboxRows = await adminDb()
      .select()
      .from(lessonEmailOutbox)
      .where(eq(lessonEmailOutbox.batchId, batch.batchId));
    const lessonOutboxRows = await adminDb()
      .select({ id: lessonEmailOutbox.id })
      .from(lessonEmailOutbox)
      .where(inArray(lessonEmailOutbox.lessonId, [batch.pendingId, secondPendingId]));
    expect(batchOutboxRows).toHaveLength(1);
    expect(lessonOutboxRows).toHaveLength(0);
    expect((batchOutboxRows[0]!.payload as BatchEmailPayload).declined).toEqual({
      reason: "Pool closed",
      refundAmountCents: PRICE_CENTS * 2,
      newBalanceCents: balanceBefore + PRICE_CENTS * 2,
    });

    const auditRows = await adminDb()
      .select()
      .from(householdAuditLog)
      .where(
        and(
          eq(householdAuditLog.householdId, owner.householdId),
          eq(householdAuditLog.action, "lesson_batch_declined"),
        ),
      );
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]!.actorId).toBe(coach.userId);
  });

  it("returns 409 the second time and refunds nothing more", async () => {
    const batch = await seedBatch();
    const first = await declinePending(batch.batchId, coach);
    const second = await declinePending(batch.batchId, coach);
    expect(second.status).toBe(409);
    expect(second.body.error).toBe("no_pending_lessons");
    expect(await getHouseholdBalance(owner.householdId)).toBe(first.body.newBalanceCents);
  });

  it("returns 403 for the batch's own parent and changes nothing", async () => {
    const batch = await seedBatch();
    const before = await readStatuses(batch.batchId);
    expect((await declinePending(batch.batchId, owner)).status).toBe(403);
    expect(await readStatuses(batch.batchId)).toEqual(before);
  });
});
