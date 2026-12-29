// Integration tests for the coach schedule's focus/lastFocus additions.
// Both /coach/schedule and /coach/schedule/week attach each swimmer's most
// recent non-null coaching_priority (plus that session's date) to the
// CoachLessonSwimmer entries they return. The week response also carries
// per-day teachingWindows for the client's open-block computation.
//
// Requires the dedicated test Supabase stack (ADR 035). These tests are
// hand-run via `pnpm test:integration`; do not point them at the manual
// stack's DB.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import request from "supertest";
import pino from "pino";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  pickActiveSharedLocationIds,
  type TestUser,
} from "./helpers";
import {
  evaluationSessions,
  lessonSwimmers,
  lessons,
  profiles,
  swimmers,
} from "../../db/schema";

const app = createApp(pino({ level: "silent" }));

// Mid-afternoon on a Wednesday in LA — pulls both weekday season rules
// and keeps the UTC hour inside the LA calendar day regardless of DST.
const WEDNESDAY_START_UTC = "2026-12-30T22:00:00.000Z";
const SCHEDULE_DATE = "2026-12-30";
const WEEK_MONDAY = "2026-12-28";

let coach: TestUser;
let parent: TestUser;
let coachId: string;
let swimmerAId: string;
let swimmerBId: string;
let sharedPoolId: string;
let lessonId: string;
const createdSessionIds: string[] = [];

async function promoteToCoach(userId: string): Promise<void> {
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, userId));
}

beforeAll(async () => {
  coach = await createTestUser("sched-focus-coach");
  await promoteToCoach(coach.userId);
  coachId = coach.userId;

  parent = await createTestUser("sched-focus-parent");

  const sharedIds = await pickActiveSharedLocationIds(1);
  if (sharedIds.length === 0) {
    throw new Error("Seed data is missing an active shared pool.");
  }
  sharedPoolId = sharedIds[0]!;

  // Two swimmers on the same household — the family lesson exercises
  // the per-swimmer lastFocus payload.
  const createdSwimmers = await adminDb()
    .insert(swimmers)
    .values([
      {
        householdId: parent.householdId,
        firstName: "Lily",
        lastName: "Focus",
        birthDate: "2015-01-01",
        sex: "female",
        isPublic: false,
      },
      {
        householdId: parent.householdId,
        firstName: "Timmy",
        lastName: "Focus",
        birthDate: "2016-01-01",
        sex: "male",
        isPublic: false,
      },
    ])
    .returning({ id: swimmers.id });
  swimmerAId = createdSwimmers[0]!.id;
  swimmerBId = createdSwimmers[1]!.id;

  const [createdLesson] = await adminDb()
    .insert(lessons)
    .values({
      householdId: parent.householdId,
      locationId: sharedPoolId,
      startsAt: new Date(WEDNESDAY_START_UTC),
      durationMinutes: 60,
      type: "family",
      status: "approved",
      approvedAt: new Date(),
    })
    .returning({ id: lessons.id });
  lessonId = createdLesson!.id;

  await adminDb()
    .insert(lessonSwimmers)
    .values([
      { lessonId, swimmerId: swimmerAId },
      { lessonId, swimmerId: swimmerBId },
    ]);

  // Two prior evaluation sessions for Lily and one for Timmy, each
  // carrying a non-null coaching_priority. fetchLatestFocus orders by
  // created_at DESC with id DESC as tiebreak, so each row needs a
  // distinct created_at for the newer-row-wins assertion to be stable.
  // Rows inserted inside a single INSERT share the transaction's
  // snapshot time and tie on created_at, leaving the id-DESC tiebreak
  // to decide — random for UUIDv4. Split into separate INSERTs and set
  // created_at explicitly, oldest to newest, so the newest priority is
  // always the one the schedule picks.
  const lilyOlderCreatedAt = new Date("2026-12-20T16:00:00.000Z");
  const lilyNewerCreatedAt = new Date("2026-12-26T16:00:00.000Z");
  const timmyCreatedAt = new Date("2026-12-26T16:05:00.000Z");
  const [lilyOlder] = await adminDb()
    .insert(evaluationSessions)
    .values({
      swimmerId: swimmerAId,
      coachId,
      screenSlug: "fundamentals",
      sessionDate: "2026-12-20",
      context: "practice",
      coachingPriority: "Kick wider",
      createdAt: lilyOlderCreatedAt,
    })
    .returning({ id: evaluationSessions.id });
  const [lilyNewer] = await adminDb()
    .insert(evaluationSessions)
    .values({
      swimmerId: swimmerAId,
      coachId,
      screenSlug: "freestyle",
      sessionDate: "2026-12-27",
      context: "practice",
      coachingPriority: "Kick from the hips, not the knees",
      createdAt: lilyNewerCreatedAt,
    })
    .returning({ id: evaluationSessions.id });
  const [timmy] = await adminDb()
    .insert(evaluationSessions)
    .values({
      swimmerId: swimmerBId,
      coachId,
      screenSlug: "freestyle",
      sessionDate: "2026-12-26",
      context: "practice",
      coachingPriority: "Streamline off the wall, hold 3 seconds",
      createdAt: timmyCreatedAt,
    })
    .returning({ id: evaluationSessions.id });
  for (const session of [lilyOlder, lilyNewer, timmy]) {
    createdSessionIds.push(session!.id);
  }
}, 60_000);

afterAll(async () => {
  if (createdSessionIds.length > 0) {
    await adminDb()
      .delete(evaluationSessions)
      .where(inArray(evaluationSessions.id, createdSessionIds));
  }
  await adminDb().delete(lessonSwimmers).where(eq(lessonSwimmers.lessonId, lessonId));
  await adminDb().delete(lessons).where(eq(lessons.id, lessonId));
  await adminDb()
    .delete(swimmers)
    .where(inArray(swimmers.id, [swimmerAId, swimmerBId]));
  await parent.cleanup();
  await coach.cleanup();
  await closeAdminDb();
}, 30_000);

describe("GET /coach/schedule — lastFocus", () => {
  it("attaches the newest non-null coaching_priority to each swimmer", async () => {
    const response = await request(app)
      .get(`/coach/schedule?date=${SCHEDULE_DATE}`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(response.status).toBe(200);
    const items = response.body as Array<{
      type: string;
      lesson?: { id: string; swimmers: Array<{ swimmerId: string; firstName: string; lastFocus: null | { coachingPriority: string; sessionDate: string } }> };
    }>;
    const lessonItem = items.find((item) => item.type === "lesson" && item.lesson?.id === lessonId);
    expect(lessonItem).toBeDefined();

    const lily = lessonItem!.lesson!.swimmers.find((swimmer) => swimmer.swimmerId === swimmerAId);
    const timmy = lessonItem!.lesson!.swimmers.find((swimmer) => swimmer.swimmerId === swimmerBId);
    expect(lily?.lastFocus).toEqual({
      coachingPriority: "Kick from the hips, not the knees",
      sessionDate: "2026-12-27",
    });
    expect(timmy?.lastFocus).toEqual({
      coachingPriority: "Streamline off the wall, hold 3 seconds",
      sessionDate: "2026-12-26",
    });
  });

  it("is coach-only — a parent token gets 403", async () => {
    const response = await request(app)
      .get(`/coach/schedule?date=${SCHEDULE_DATE}`)
      .set("Authorization", `Bearer ${parent.accessToken}`);
    expect(response.status).toBe(403);
  });
});

describe("GET /coach/schedule/week — lastFocus + teachingWindows", () => {
  it("attaches lastFocus to each swimmer on the family lesson", async () => {
    const response = await request(app)
      .get(`/coach/schedule/week?startDate=${WEEK_MONDAY}`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(response.status).toBe(200);
    const body = response.body as {
      days: Array<{
        date: string;
        items: Array<{
          lesson: {
            id: string;
            swimmers: Array<{ swimmerId: string; lastFocus: null | { coachingPriority: string; sessionDate: string } }>;
          };
        }>;
        teachingWindows: Array<{ start: string; end: string }>;
      }>;
    };
    const wedDay = body.days.find((day) => day.date === SCHEDULE_DATE);
    const lessonItem = wedDay?.items.find((item) => item.lesson.id === lessonId);
    expect(lessonItem).toBeDefined();
    const swimmersList = lessonItem!.lesson.swimmers;
    const lily = swimmersList.find((swimmer) => swimmer.swimmerId === swimmerAId);
    expect(lily?.lastFocus?.coachingPriority).toBe("Kick from the hips, not the knees");
  });

  it("includes teachingWindows per day (either a window or an empty array)", async () => {
    const response = await request(app)
      .get(`/coach/schedule/week?startDate=${WEEK_MONDAY}`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(response.status).toBe(200);
    const days = (response.body as { days: Array<{ date: string; teachingWindows: unknown }> }).days;
    expect(days).toHaveLength(7);
    for (const day of days) {
      expect(Array.isArray(day.teachingWindows)).toBe(true);
    }
  });

  it("is coach-only — a parent token gets 403", async () => {
    const response = await request(app)
      .get(`/coach/schedule/week?startDate=${WEEK_MONDAY}`)
      .set("Authorization", `Bearer ${parent.accessToken}`);
    expect(response.status).toBe(403);
  });
});
