// Integration tests for the extra fields the coach lesson-detail page
// hydrates: per-swimmer lastLesson/lastEval/totalCount/firstLessonAt,
// family owner contact + balance, and booking.
//
// Also doubles as the role-boundary check — a parent token against the
// coach endpoint must get 403.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pino from "pino";
import request from "supertest";
import { eq } from "drizzle-orm";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  pickActiveSharedLocationIds,
  seedHouseholdBalanceForTest,
  settleAndCleanupCoachNotificationsForHousehold,
  type TestUser,
} from "./helpers";
import {
  evaluationSessions,
  householdAuditLog,
  lessonEmailOutbox,
  lessonSwimmers,
  lessons,
  profiles,
  skillRatings,
  skills,
  swimmers,
} from "../../db/schema";

const logger = pino({ level: "silent" });
const app = createApp(logger);

let coach: TestUser;
let owner: TestUser;
let swimmerId: string;
let currentLessonId: string;
let priorLessonId: string;
let locationId: string;
let sessionId: string;

const PRIOR_STARTS_AT = new Date("2026-10-05T17:00:00.000Z");
const PRIOR_END_AT = new Date(PRIOR_STARTS_AT.getTime() + 30 * 60 * 1000);
const CURRENT_STARTS_AT = new Date("2026-12-29T20:00:00.000Z");

beforeAll(async () => {
  coach = await createTestUser("coach-lesson-detail-coach");
  await adminDb()
    .update(profiles)
    .set({ role: "coach" })
    .where(eq(profiles.id, coach.userId));

  owner = await createTestUser("coach-lesson-detail-owner");
  // Patch the owner profile so the assertion keys off real DB state.
  await adminDb()
    .update(profiles)
    .set({
      fullName: "Hector Carbajal",
      phone: "(949) 555-0142",
    })
    .where(eq(profiles.id, owner.userId));

  // Seed a $610 credit balance so approximatePrivateHours math is non-trivial.
  // Default pricing (1-kid private, $120/hr) → $610 / $60 per half-hour = 5 half-hours = 2.5 hrs.
  await seedHouseholdBalanceForTest({
    householdId: owner.householdId,
    actorId: owner.userId,
    amountCents: 61_000,
  });

  locationId = (await pickActiveSharedLocationIds(1))[0]!;

  const swimmerRows = await adminDb()
    .insert(swimmers)
    .values({
      firstName: "Timmy",
      lastName: "Carbajal",
      birthDate: "2020-06-01",
      sex: "male",
      isPublic: false,
      householdId: owner.householdId,
    })
    .returning({ id: swimmers.id });
  swimmerId = swimmerRows[0]!.id;

  // Prior completed lesson — populates lastLesson + feeds totalCount + firstLessonAt.
  const priorRows = await adminDb()
    .insert(lessons)
    .values({
      householdId: owner.householdId,
      locationId,
      startsAt: PRIOR_STARTS_AT,
      durationMinutes: 30,
      type: "private",
      status: "completed",
      requestedBy: owner.userId,
      approvedAt: new Date(PRIOR_STARTS_AT.getTime() - 24 * 60 * 60 * 1000),
      approvedBy: owner.userId,
      completedAt: PRIOR_END_AT,
    })
    .returning({ id: lessons.id });
  priorLessonId = priorRows[0]!.id;
  await adminDb().insert(lessonSwimmers).values({ lessonId: priorLessonId, swimmerId });

  // Current (future) approved lesson — the one the coach is viewing.
  const currentRows = await adminDb()
    .insert(lessons)
    .values({
      householdId: owner.householdId,
      locationId,
      startsAt: CURRENT_STARTS_AT,
      durationMinutes: 30,
      type: "private",
      status: "approved",
      requestedBy: owner.userId,
      approvedAt: new Date(CURRENT_STARTS_AT.getTime() - 24 * 60 * 60 * 1000),
      approvedBy: owner.userId,
    })
    .returning({ id: lessons.id });
  currentLessonId = currentRows[0]!.id;
  await adminDb().insert(lessonSwimmers).values({
    lessonId: currentLessonId,
    swimmerId,
  });

  // Seed one evaluation session + one grade-3 rating so lastEval.overallLevel
  // rounds to 3.
  const sessionRows = await adminDb()
    .insert(evaluationSessions)
    .values({
      swimmerId,
      coachId: coach.userId,
      screenSlug: "freestyle",
      sessionDate: "2026-12-26",
      context: "drill",
      coachingPriority: "Streamline off the wall, hold 3 seconds",
    })
    .returning({ id: evaluationSessions.id });
  sessionId = sessionRows[0]!.id;

  const skillRows = await adminDb().select({ id: skills.id }).from(skills).limit(1);
  const skillId = skillRows[0]!.id;
  await adminDb().insert(skillRatings).values({
    sessionId,
    swimmerId,
    skillId,
    coachId: coach.userId,
    grade: 3,
    ratedAt: new Date(),
  });
});

afterAll(async () => {
  // Append-only constraints: delete ratings → sessions, then clear the
  // lessons + lesson_swimmers + outbox + notifications. Finally run the
  // test-user cleanup which drops the household and profile.
  try {
    await adminDb().delete(skillRatings).where(eq(skillRatings.swimmerId, swimmerId));
    await adminDb().delete(evaluationSessions).where(eq(evaluationSessions.id, sessionId));
  } catch {
    /* best-effort */
  }
  await settleAndCleanupCoachNotificationsForHousehold(owner.householdId).catch(
    () => undefined,
  );
  await adminDb()
    .delete(lessonEmailOutbox)
    .where(eq(lessonEmailOutbox.lessonId, currentLessonId))
    .catch(() => undefined);
  await adminDb()
    .delete(lessonEmailOutbox)
    .where(eq(lessonEmailOutbox.lessonId, priorLessonId))
    .catch(() => undefined);
  await adminDb().delete(lessonSwimmers).where(eq(lessonSwimmers.swimmerId, swimmerId));
  await adminDb().delete(lessons).where(eq(lessons.id, currentLessonId));
  await adminDb().delete(lessons).where(eq(lessons.id, priorLessonId));
  await adminDb().delete(swimmers).where(eq(swimmers.id, swimmerId));
  // Audit rows written by the balance seed reference the owner's household;
  // owner.cleanup() purges them.
  await adminDb()
    .delete(householdAuditLog)
    .where(eq(householdAuditLog.householdId, owner.householdId))
    .catch(() => undefined);
  if (coach) await coach.cleanup();
  if (owner) await owner.cleanup();
  await closeAdminDb();
});

describe("GET /coach/lessons/:id — detail-page fields", () => {
  it("hydrates per-swimmer stats, family owner contact + balance, and booking", async () => {
    const res = await request(app)
      .get(`/coach/lessons/${currentLessonId}`)
      .set("Authorization", `Bearer ${coach.accessToken}`);

    expect(res.status).toBe(200);

    const swimmer = res.body.swimmers[0];
    expect(swimmer.swimmerId).toBe(swimmerId);
    expect(swimmer.firstName).toBe("Timmy");
    expect(typeof swimmer.age).toBe("number");

    // lastLesson — the prior completed lesson, with the pool name.
    expect(swimmer.lastLesson).not.toBeNull();
    expect(new Date(swimmer.lastLesson.startsAt).toISOString()).toBe(
      PRIOR_STARTS_AT.toISOString(),
    );
    expect(typeof swimmer.lastLesson.poolName).toBe("string");
    expect(swimmer.lastLesson.poolName.length).toBeGreaterThan(0);

    // lastEval — overall level rounds to the seeded grade of 3.
    expect(swimmer.lastEval).toEqual({
      sessionDate: "2026-12-26",
      overallLevel: 3,
    });

    // Lifetime totals — the prior + current both count (both approved/completed).
    // Count is relative to the swimmer, not to "before this lesson".
    expect(swimmer.totalCount).toBeGreaterThanOrEqual(1);
    expect(swimmer.firstLessonAt).toBe("2026-10-05");

    // lastFocus pulled from the seeded session's coachingPriority.
    expect(swimmer.lastFocus).toEqual({
      coachingPriority: "Streamline off the wall, hold 3 seconds",
      sessionDate: "2026-12-26",
    });

    // Family card data.
    expect(res.body.family).not.toBeNull();
    expect(res.body.family.householdId).toBe(owner.householdId);
    expect(res.body.family.ownerFullName).toBe("Hector Carbajal");
    expect(res.body.family.ownerEmail).toBe(owner.email);
    expect(res.body.family.ownerPhone).toBe("(949) 555-0142");
    expect(res.body.family.balanceCents).toBe(61_000);
    expect(typeof res.body.family.approximatePrivateHours).toBe("number");
    expect(res.body.family.approximatePrivateHours).toBeGreaterThan(0);

    // Booking card data.
    expect(res.body.booking).not.toBeNull();
    expect(res.body.booking.bookedByName).toBe("Hector Carbajal");
    expect(typeof res.body.booking.bookedOnDate).toBe("string");
    expect(res.body.booking.bookedOnDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // chargedCents mirrors chargeAmountCents; both sides read the same ledger.
    expect(res.body.booking.chargedCents).toBe(res.body.chargeAmountCents);
  });

  it("returns 403 to a parent (non-coach) token", async () => {
    const res = await request(app)
      .get(`/coach/lessons/${currentLessonId}`)
      .set("Authorization", `Bearer ${owner.accessToken}`);
    // requireCoach enforces role === 'coach' before the lesson-detail
    // handler runs; parents (role='parent') get 403 regardless of
    // whether the lesson belongs to their household.
    expect(res.status).toBe(403);
  });
});
