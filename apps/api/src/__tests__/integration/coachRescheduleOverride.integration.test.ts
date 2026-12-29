// Coach reschedule to a custom time (ADR 029 rules on PATCH /lessons/:id).
// Lessons sit at 5:00 and 6:00 AM at a home pool made for this file, so no
// seeded lesson, season, or yearly closure gets in the way. 5:00 AM is always
// outside teaching hours, so at least one warning always fires.

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray, sql } from "drizzle-orm";
import { fromZonedTime } from "date-fns-tz";
import { priceForLesson, type CoachBookingWarnings } from "@swim-app/shared";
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
  householdAuditLog,
  lessonEmailOutbox,
  lessonLocations,
  lessonSwimmers,
  lessons,
  poolClosures,
  profiles,
  swimmers,
} from "../../db/schema";
import { getDateInLA } from "../../lib/slots";

vi.mock("../../services/googleCalendarSync", () => ({
  syncLessonToGoogle: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../services/emails/sender", () => ({
  sendLessonEmailOutboxRow: vi.fn().mockResolvedValue(undefined),
}));

const ALL_ACKNOWLEDGED: CoachBookingWarnings = {
  outsideHours: true,
  maxAdvanceExceeded: true,
  travelBufferViolated: true,
  dailyCapExceeded: true,
  blockedTimeOverlap: true,
};
const DAY_MS = 24 * 60 * 60 * 1000;
const LESSON_DATE = getDateInLA(new Date(Date.now() + 20 * DAY_MS));
const NEW_DATE = getDateInLA(new Date(Date.now() + 22 * DAY_MS));

const app = createApp(pino({ level: "silent" }));

let coach: TestUser;
let owner: TestUser;
let otherOwner: TestUser;
let poolId: string;
let otherFamilyPoolId: string;
let swimmerId: string;

function laTime(date: string, time: string): string {
  return fromZonedTime(`${date}T${time}:00`, "America/Los_Angeles").toISOString();
}

async function bookLesson(
  startsAt: string,
  chargeType: "balance" | "free" = "free",
): Promise<string> {
  const res = await request(app)
    .post("/coach/lessons")
    .set("Authorization", `Bearer ${coach.accessToken}`)
    .send({
      householdId: owner.householdId,
      swimmerIds: [swimmerId],
      locationId: poolId,
      startsAt,
      durationMinutes: 30,
      chargeType,
      overrideWindow: true,
      acknowledgedWarnings: ALL_ACKNOWLEDGED,
    });
  if (res.status !== 201) {
    throw new Error(`booking failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.id as string;
}

function moveLesson(user: TestUser, lessonId: string, body: Record<string, unknown>) {
  return request(app)
    .patch(`/lessons/${lessonId}`)
    .set("Authorization", `Bearer ${user.accessToken}`)
    .send(body);
}

async function readStartsAt(lessonId: string): Promise<string | undefined> {
  const rows = await adminDb()
    .select({ startsAt: lessons.startsAt })
    .from(lessons)
    .where(eq(lessons.id, lessonId));
  return rows[0]?.startsAt.toISOString();
}

async function readMoveAudits() {
  return adminDb()
    .select()
    .from(householdAuditLog)
    .where(
      and(
        eq(householdAuditLog.householdId, owner.householdId),
        eq(householdAuditLog.action, "lesson_moved_by_coach"),
      ),
    );
}

async function wipeLessons(): Promise<void> {
  await settleAndCleanupCoachNotificationsForHousehold(owner.householdId);
  const lessonRows = await adminDb()
    .select({ id: lessons.id })
    .from(lessons)
    .where(eq(lessons.householdId, owner.householdId));
  const lessonIds = lessonRows.map((row) => row.id);
  if (lessonIds.length > 0) {
    await adminDb().delete(lessonEmailOutbox).where(inArray(lessonEmailOutbox.lessonId, lessonIds));
    await adminDb().delete(lessonSwimmers).where(inArray(lessonSwimmers.lessonId, lessonIds));
    await adminDb().delete(lessons).where(inArray(lessons.id, lessonIds));
  }
  await adminDb()
    .delete(householdAuditLog)
    .where(eq(householdAuditLog.householdId, owner.householdId));
  // The ledger is append-only, so its trigger has to be bypassed.
  await adminDb().transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL session_replication_role = replica`);
    await tx.execute(
      sql`DELETE FROM household_balance_ledger
          WHERE household_id = ${owner.householdId}::uuid AND lesson_id IS NOT NULL`,
    );
  });
}

beforeAll(async () => {
  coach = await createTestUser("reschedule-override-coach");
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, coach.userId));
  owner = await createTestUser("reschedule-override-owner");
  // Exactly one 30-minute lesson, so a longer one can't be covered.
  await seedHouseholdBalanceForTest({
    householdId: owner.householdId,
    actorId: owner.userId,
    amountCents: priceForLesson(30, 1),
  });
  const poolRows = await adminDb()
    .insert(lessonLocations)
    .values({
      name: "Override Home Pool",
      address: "3 Test Lane",
      city: "Irvine",
      state: "CA",
      zip: "92602",
      householdId: owner.householdId,
      isActive: true,
    })
    .returning({ id: lessonLocations.id });
  poolId = poolRows[0]!.id;
  otherOwner = await createTestUser("reschedule-override-other");
  const otherPoolRows = await adminDb()
    .insert(lessonLocations)
    .values({
      name: "Other Family Pool",
      address: "4 Test Lane",
      city: "Irvine",
      state: "CA",
      zip: "92602",
      householdId: otherOwner.householdId,
      isActive: true,
    })
    .returning({ id: lessonLocations.id });
  otherFamilyPoolId = otherPoolRows[0]!.id;
  const swimmerRows = await adminDb()
    .insert(swimmers)
    .values({
      firstName: "Override",
      lastName: "Swimmer",
      birthDate: "2015-01-01",
      sex: "female",
      isPublic: false,
      householdId: owner.householdId,
    })
    .returning({ id: swimmers.id });
  swimmerId = swimmerRows[0]!.id;
});

afterEach(async () => {
  await adminDb().delete(poolClosures).where(eq(poolClosures.locationId, poolId));
  await wipeLessons();
});

afterAll(async () => {
  if (swimmerId) await adminDb().delete(swimmers).where(eq(swimmers.id, swimmerId));
  if (poolId) await adminDb().delete(lessonLocations).where(eq(lessonLocations.id, poolId));
  if (otherFamilyPoolId) {
    await adminDb().delete(lessonLocations).where(eq(lessonLocations.id, otherFamilyPoolId));
  }
  if (otherOwner) await otherOwner.cleanup();
  if (coach) await coach.cleanup();
  if (owner) await owner.cleanup();
  await closeAdminDb();
});

describe("PATCH /lessons/:id coach custom time (integration)", () => {
  it("asks for the warnings, then moves the lesson and records them", async () => {
    const lessonId = await bookLesson(laTime(LESSON_DATE, "05:00"));
    const startsAt = laTime(NEW_DATE, "05:00");

    const asked = await moveLesson(coach, lessonId, { startsAt, overrideWindow: true });
    expect(asked.status).toBe(409);
    expect(asked.body.error).toBe("warnings_not_acknowledged");
    expect(asked.body.warnings.outsideHours).toBe(true);
    expect(await readStartsAt(lessonId)).toBe(laTime(LESSON_DATE, "05:00"));
    expect(await readMoveAudits()).toHaveLength(0);

    const moved = await moveLesson(coach, lessonId, {
      startsAt,
      overrideWindow: true,
      acknowledgedWarnings: asked.body.warnings,
    });
    expect(moved.status).toBe(200);
    expect(await readStartsAt(lessonId)).toBe(startsAt);

    const audits = await readMoveAudits();
    expect(audits).toHaveLength(1);
    expect(audits[0]?.actorId).toBe(coach.userId);
    expect(audits[0]?.payload).toMatchObject({
      lessonId,
      startsAt,
      previousStartsAt: laTime(LESSON_DATE, "05:00"),
      override: asked.body.warnings,
    });

    const emails = await adminDb()
      .select({ event: lessonEmailOutbox.event })
      .from(lessonEmailOutbox)
      .where(eq(lessonEmailOutbox.lessonId, lessonId));
    expect(emails.map((email) => email.event)).toContain("lesson_rescheduled");
  });

  it("can move a lesson to a time that overlaps its own old time", async () => {
    const lessonId = await bookLesson(laTime(LESSON_DATE, "05:00"));
    const startsAt = laTime(LESSON_DATE, "05:10");
    const res = await moveLesson(coach, lessonId, {
      startsAt,
      overrideWindow: true,
      acknowledgedWarnings: ALL_ACKNOWLEDGED,
    });
    expect(res.status).toBe(200);
    expect(await readStartsAt(lessonId)).toBe(startsAt);
  });

  it("refuses to overlap another lesson even with everything accepted", async () => {
    const lessonId = await bookLesson(laTime(LESSON_DATE, "05:00"));
    await bookLesson(laTime(LESSON_DATE, "06:00"));
    const res = await moveLesson(coach, lessonId, {
      startsAt: laTime(LESSON_DATE, "05:45"),
      overrideWindow: true,
      acknowledgedWarnings: ALL_ACKNOWLEDGED,
    });
    expect(res.status).toBe(422);
    expect(res.body.error).toBe("slot_unavailable");
    expect(await readStartsAt(lessonId)).toBe(laTime(LESSON_DATE, "05:00"));
  });

  it("refuses a day the pool is closed", async () => {
    const lessonId = await bookLesson(laTime(LESSON_DATE, "05:00"));
    await adminDb()
      .insert(poolClosures)
      .values({ locationId: poolId, startDate: NEW_DATE, endDate: NEW_DATE });
    const res = await moveLesson(coach, lessonId, {
      startsAt: laTime(NEW_DATE, "05:00"),
      overrideWindow: true,
      acknowledgedWarnings: ALL_ACKNOWLEDGED,
    });
    expect(res.status).toBe(422);
    expect(res.body.error).toBe("pool_closed");
  });

  it("changes nothing and logs nothing when the balance can't cover it", async () => {
    const lessonId = await bookLesson(laTime(LESSON_DATE, "05:00"), "balance");
    const res = await moveLesson(coach, lessonId, {
      startsAt: laTime(NEW_DATE, "05:00"),
      durationMinutes: 60,
      overrideWindow: true,
      acknowledgedWarnings: ALL_ACKNOWLEDGED,
    });
    expect(res.status).toBe(422);
    expect(res.body.error).toBe("insufficient_balance");
    expect(await readStartsAt(lessonId)).toBe(laTime(LESSON_DATE, "05:00"));
    expect(await readMoveAudits()).toHaveLength(0);
  });

  it("ignores the override from a parent", async () => {
    const lessonId = await bookLesson(laTime(LESSON_DATE, "05:00"));
    const res = await moveLesson(owner, lessonId, {
      startsAt: laTime(NEW_DATE, "05:00"),
      overrideWindow: true,
      acknowledgedWarnings: ALL_ACKNOWLEDGED,
    });
    expect(res.status).toBe(422);
    expect(await readStartsAt(lessonId)).toBe(laTime(LESSON_DATE, "05:00"));
    expect(await readMoveAudits()).toHaveLength(0);
  });

  it("never moves a lesson to another family's home pool, for a parent or the coach", async () => {
    const lessonId = await bookLesson(laTime(LESSON_DATE, "05:00"));
    for (const user of [owner, coach]) {
      const res = await moveLesson(user, lessonId, {
        startsAt: laTime(NEW_DATE, "05:00"),
        locationId: otherFamilyPoolId,
        overrideWindow: true,
        acknowledgedWarnings: ALL_ACKNOWLEDGED,
      });
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "Location not found" });
    }
    const rows = await adminDb()
      .select({ locationId: lessons.locationId })
      .from(lessons)
      .where(eq(lessons.id, lessonId));
    expect(rows[0]?.locationId).toBe(poolId);
  });
});
