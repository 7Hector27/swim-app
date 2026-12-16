// Integration tests for the two new fields on GET /coach/swimmers/:id
// introduced by commits cc0edcb + 7bf1f45: lastEvaluatedAt and nextLesson.
//
// The route computes both inline against the real DB. Cases pinned:
//   - nextLesson is null when the swimmer has no future pending/approved
//     lesson (declined, canceled, expired, no_show, completed don't
//     count; past lessons don't count either).
//   - nextLesson picks the SOONEST future pending/approved lesson, not
//     just any match. A later approved lesson exists but the earlier
//     pending one wins.
//   - lastEvaluatedAt is max(session_date) across the swimmer's
//     evaluation_sessions rows and null when there are none.

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { eq, inArray, sql } from "drizzle-orm";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  settleAndCleanupCoachNotificationsForHousehold,
  type TestUser,
} from "./helpers";
import {
  evaluationSessions,
  lessonEmailOutbox,
  lessonLocations,
  lessonSwimmers,
  lessons,
  profiles,
  skillCategories,
  swimmers,
} from "../../db/schema";

const app = createApp(pino({ level: "silent" }));

let coach: TestUser;
let parent: TestUser;
let swimmerId: string;
let locationId: string;
let categoryId: string | null = null;

async function makeCoach(userId: string): Promise<void> {
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, userId));
}

async function insertLesson(args: {
  startsAt: Date;
  status: "pending" | "approved" | "declined" | "canceled" | "expired" | "no_show" | "completed";
}): Promise<string> {
  const rows = await adminDb()
    .insert(lessons)
    .values({
      householdId: parent.householdId,
      locationId,
      startsAt: args.startsAt,
      durationMinutes: 30,
      type: "private",
      status: args.status,
      requestedBy: parent.userId,
      swimmerCount: 1,
    })
    .returning({ id: lessons.id });
  const id = rows[0]!.id;
  await adminDb().insert(lessonSwimmers).values({ lessonId: id, swimmerId });
  return id;
}

async function insertEvaluationSession(sessionDate: string): Promise<string> {
  // evaluation_sessions requires a categoryId. The seed catalog carries
  // the swim categories; grab one at startup. Screen slug is a known
  // allowed value so the CHECK constraint accepts it.
  const rows = await adminDb()
    .insert(evaluationSessions)
    .values({
      swimmerId,
      coachId: coach.userId,
      categoryId,
      screenSlug: "freestyle",
      sessionDate,
      context: "practice",
    })
    .returning({ id: evaluationSessions.id });
  return rows[0]!.id;
}

beforeAll(async () => {
  coach = await createTestUser("swimmer-tiles-coach");
  await makeCoach(coach.userId);
  parent = await createTestUser("swimmer-tiles-parent");

  const locs = await adminDb()
    .select({ id: lessonLocations.id })
    .from(lessonLocations)
    .where(eq(lessonLocations.isActive, true))
    .limit(1);
  locationId = locs[0]!.id;

  const cats = await adminDb()
    .select({ id: skillCategories.id })
    .from(skillCategories)
    .limit(1);
  categoryId = cats[0]?.id ?? null;

  const swimmerRows = await adminDb()
    .insert(swimmers)
    .values({
      firstName: "Tiles",
      lastName: "Swimmer",
      birthDate: "2015-01-01",
      sex: "female",
      isPublic: false,
      householdId: parent.householdId,
    })
    .returning({ id: swimmers.id });
  swimmerId = swimmerRows[0]!.id;
});

afterEach(async () => {
  await settleAndCleanupCoachNotificationsForHousehold(parent.householdId);
  const lessonRows = await adminDb()
    .select({ id: lessons.id })
    .from(lessons)
    .where(eq(lessons.householdId, parent.householdId));
  const ids = lessonRows.map((row) => row.id);
  if (ids.length > 0) {
    await adminDb().delete(lessonEmailOutbox).where(inArray(lessonEmailOutbox.lessonId, ids));
    await adminDb().delete(lessonSwimmers).where(inArray(lessonSwimmers.lessonId, ids));
    await adminDb().delete(lessons).where(inArray(lessons.id, ids));
  }
  // evaluation_sessions are append-only in production but tests need a
  // clean slate. Bypass with session_replication_role=replica.
  await adminDb().transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL session_replication_role = replica`);
    await tx.execute(
      sql`DELETE FROM evaluation_sessions WHERE swimmer_id = ${swimmerId}::uuid`,
    );
  });
});

afterAll(async () => {
  await adminDb().delete(swimmers).where(eq(swimmers.id, swimmerId));
  await parent.cleanup();
  await coach.cleanup();
  await closeAdminDb();
});

async function fetchSwimmer(): Promise<{
  lastEvaluatedAt: string | null;
  nextLesson: null | {
    id: string;
    startsAt: string;
    status: "pending" | "approved";
    poolName: string | null;
  };
}> {
  const res = await request(app)
    .get(`/coach/swimmers/${swimmerId}`)
    .set("Authorization", `Bearer ${coach.accessToken}`);
  expect(res.status).toBe(200);
  return res.body;
}

describe("GET /coach/swimmers/:id — nextLesson", () => {
  it("returns null when no pending/approved lesson sits in the future", async () => {
    // Noise rows that must all be ignored:
    //  - a past approved lesson (starts_at < now)
    //  - a future declined / canceled / expired / no_show / completed
    const past = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const futureStartMs = Date.now() + 7 * 24 * 60 * 60 * 1000;
    const future = (offsetMinutes: number) =>
      new Date(futureStartMs + offsetMinutes * 60 * 1000);

    await insertLesson({ startsAt: past, status: "approved" });
    await insertLesson({ startsAt: future(0), status: "declined" });
    await insertLesson({ startsAt: future(30), status: "canceled" });
    await insertLesson({ startsAt: future(60), status: "expired" });
    await insertLesson({ startsAt: future(90), status: "no_show" });
    await insertLesson({ startsAt: future(120), status: "completed" });

    const body = await fetchSwimmer();
    expect(body.nextLesson).toBeNull();
  });

  it("picks the soonest future pending/approved lesson when several exist", async () => {
    // Order the inserts out of chronological order so a bug that
    // returned whichever row came back first (DB insertion order) would
    // be caught. The soonest future pending/approved wins.
    const base = Date.now() + 2 * 24 * 60 * 60 * 1000;
    const far = new Date(base + 7 * 24 * 60 * 60 * 1000);
    const middle = new Date(base + 3 * 24 * 60 * 60 * 1000);
    const near = new Date(base);

    await insertLesson({ startsAt: far, status: "approved" });
    const nearId = await insertLesson({ startsAt: near, status: "pending" });
    await insertLesson({ startsAt: middle, status: "approved" });

    const body = await fetchSwimmer();
    expect(body.nextLesson).not.toBeNull();
    expect(body.nextLesson!.id).toBe(nearId);
    expect(body.nextLesson!.status).toBe("pending");
    expect(new Date(body.nextLesson!.startsAt).getTime()).toBe(near.getTime());
  });
});

describe("GET /coach/swimmers/:id — lastEvaluatedAt", () => {
  it("returns null when the swimmer has no evaluation sessions", async () => {
    const body = await fetchSwimmer();
    expect(body.lastEvaluatedAt).toBeNull();
  });

  it("returns the max session_date across the swimmer's evaluation sessions", async () => {
    // Insert out of order. max() picks 2026-07-10 regardless.
    await insertEvaluationSession("2026-05-01");
    await insertEvaluationSession("2026-07-10");
    await insertEvaluationSession("2026-06-02");

    const body = await fetchSwimmer();
    expect(body.lastEvaluatedAt).toBe("2026-07-10");
  });
});
