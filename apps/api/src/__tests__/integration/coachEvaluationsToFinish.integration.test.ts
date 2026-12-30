// Integration tests for the coach "Evaluations to finish" surface:
// GET /coach/evaluations-to-finish, plus skip and undo-skip actions.
// Requires a running Supabase stack with migrations applied.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import request from "supertest";
import pino from "pino";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  hardDeleteSwimmer,
} from "./helpers";
import type { TestUser } from "./helpers";
import {
  evaluationSessions,
  lessonLocations,
  lessonSwimmers,
  lessons,
  profiles,
  skillRatings,
  skills,
  swimmers,
} from "../../db/schema";

const app = createApp(pino({ level: "silent" }));

// Floor used by the route to hide pre-migration history. Tests stamp
// lesson starts on or after this instant.
const EVAL_FLOOR_ISO = "2026-12-28T00:00:00.000Z";

let coach: TestUser;
let parent: TestUser;
let coachId: string;
let parentId: string;
let parentHouseholdId: string;
let swimmerAId: string;
let swimmerBId: string;
let locationId: string;
const createdLessonIds: string[] = [];
const createdSessionIds: string[] = [];

async function makeCoach(profileId: string): Promise<void> {
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, profileId));
}

async function pickSharedLocation(): Promise<string> {
  const rows = await adminDb()
    .select({ id: lessonLocations.id })
    .from(lessonLocations)
    .where(eq(lessonLocations.isActive, true))
    .limit(1);
  const found = rows[0]?.id;
  if (!found) throw new Error("No active lesson_locations row for the test");
  return found;
}

interface SeedLessonOpts {
  startsAt: Date;
  durationMinutes?: 30 | 45 | 60;
  status?: "approved" | "completed" | "canceled" | "no_show" | "declined";
  swimmers: string[];
}

async function seedLesson(opts: SeedLessonOpts): Promise<string> {
  const row = await adminDb()
    .insert(lessons)
    .values({
      householdId: parentHouseholdId,
      locationId,
      startsAt: opts.startsAt,
      durationMinutes: opts.durationMinutes ?? 30,
      type: opts.swimmers.length > 1 ? "family" : "private",
      status: opts.status ?? "approved",
      requestedBy: parentId,
    })
    .returning({ id: lessons.id });
  const lessonId = row[0]!.id;
  for (const swimmerId of opts.swimmers) {
    await adminDb().insert(lessonSwimmers).values({ lessonId, swimmerId });
  }
  createdLessonIds.push(lessonId);
  return lessonId;
}

async function cleanLessonsAndSessions(): Promise<void> {
  if (createdSessionIds.length > 0) {
    // Ratings cascade-delete when their session goes, so drop them
    // first by sessionId. skill_ratings_session_id has ON DELETE
    // restrict, so this ordering matters.
    await adminDb()
      .delete(skillRatings)
      .where(inArray(skillRatings.sessionId, createdSessionIds));
    await adminDb()
      .delete(evaluationSessions)
      .where(inArray(evaluationSessions.id, createdSessionIds));
    createdSessionIds.length = 0;
  }
  if (createdLessonIds.length > 0) {
    await adminDb()
      .delete(lessonSwimmers)
      .where(inArray(lessonSwimmers.lessonId, createdLessonIds));
    await adminDb().delete(lessons).where(inArray(lessons.id, createdLessonIds));
    createdLessonIds.length = 0;
  }
}

beforeAll(async () => {
  coach = await createTestUser("evals-coach");
  parent = await createTestUser("evals-parent");
  coachId = coach.userId;
  parentId = parent.userId;
  parentHouseholdId = parent.householdId;
  await makeCoach(coachId);
  locationId = await pickSharedLocation();

  const swimmerRows = await adminDb()
    .insert(swimmers)
    .values([
      {
        firstName: "Lila",
        lastName: "EvalKid",
        birthDate: "2016-05-01",
        sex: "female",
        isPublic: false,
        householdId: parentHouseholdId,
      },
      {
        firstName: "Theo",
        lastName: "EvalKid",
        birthDate: "2014-05-01",
        sex: "male",
        isPublic: false,
        householdId: parentHouseholdId,
      },
    ])
    .returning({ id: swimmers.id });
  swimmerAId = swimmerRows[0]!.id;
  swimmerBId = swimmerRows[1]!.id;
});

afterAll(async () => {
  await cleanLessonsAndSessions();
  // Clean every rating + session this coach wrote even if a test
  // forgot to track it. Ratings first because of the FK onDelete=restrict.
  await adminDb().delete(skillRatings).where(eq(skillRatings.coachId, coachId));
  await adminDb()
    .delete(evaluationSessions)
    .where(eq(evaluationSessions.coachId, coachId));
  await hardDeleteSwimmer(swimmerAId);
  await hardDeleteSwimmer(swimmerBId);
  await coach.cleanup();
  await parent.cleanup();
  await closeAdminDb();
});

beforeEach(async () => {
  await cleanLessonsAndSessions();
});

// Helper that clamps to "recent but after migration floor".
function recentStart(hoursAgo: number): Date {
  const candidate = new Date(Date.now() - hoursAgo * 60 * 60 * 1000);
  const floor = new Date(EVAL_FLOOR_ISO);
  return candidate.getTime() < floor.getTime() ? new Date(floor.getTime() + 60 * 60 * 1000) : candidate;
}

describe("GET /coach/evaluations-to-finish", () => {
  it("returns a row for a recent approved lesson with no evaluation", async () => {
    const lessonId = await seedLesson({
      startsAt: recentStart(3),
      swimmers: [swimmerAId],
      status: "approved",
    });

    const response = await request(app)
      .get("/coach/evaluations-to-finish")
      .set("Authorization", `Bearer ${coach.accessToken}`);

    expect(response.status).toBe(200);
    const items = response.body.items as Array<{ lessonId: string; swimmerId: string }>;
    const match = items.find((item) => item.lessonId === lessonId);
    expect(match).toBeDefined();
    expect(match!.swimmerId).toBe(swimmerAId);
  });

  it("omits lessons whose evaluation already exists for that swimmer", async () => {
    const lessonId = await seedLesson({
      startsAt: recentStart(2),
      swimmers: [swimmerAId],
      status: "approved",
    });

    const sessionRow = await adminDb()
      .insert(evaluationSessions)
      .values({
        swimmerId: swimmerAId,
        coachId,
        screenSlug: "fundamentals",
        sessionDate: "2026-12-28",
        context: "practice",
        coachingPriority: "Focus on streamline",
        lessonId,
      })
      .returning({ id: evaluationSessions.id });
    createdSessionIds.push(sessionRow[0]!.id);

    const response = await request(app)
      .get("/coach/evaluations-to-finish")
      .set("Authorization", `Bearer ${coach.accessToken}`);

    expect(response.status).toBe(200);
    const items = response.body.items as Array<{ lessonId: string }>;
    expect(items.find((item) => item.lessonId === lessonId)).toBeUndefined();
  });

  it("omits canceled and no_show lessons", async () => {
    const canceledId = await seedLesson({
      startsAt: recentStart(4),
      swimmers: [swimmerAId],
      status: "canceled",
    });
    const noShowId = await seedLesson({
      startsAt: recentStart(5),
      swimmers: [swimmerAId],
      status: "no_show",
    });

    const response = await request(app)
      .get("/coach/evaluations-to-finish")
      .set("Authorization", `Bearer ${coach.accessToken}`);

    expect(response.status).toBe(200);
    const ids = (response.body.items as Array<{ lessonId: string }>).map((item) => item.lessonId);
    expect(ids).not.toContain(canceledId);
    expect(ids).not.toContain(noShowId);
  });

  it("surfaces both swimmers for a two-swimmer lesson, and omits the one that has an evaluation", async () => {
    const lessonId = await seedLesson({
      startsAt: recentStart(2),
      swimmers: [swimmerAId, swimmerBId],
      status: "approved",
    });

    // Both pending → two rows.
    let response = await request(app)
      .get("/coach/evaluations-to-finish")
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(response.status).toBe(200);
    let rowsForLesson = (response.body.items as Array<{ lessonId: string; swimmerId: string }>)
      .filter((item) => item.lessonId === lessonId);
    expect(rowsForLesson.map((item) => item.swimmerId).sort()).toEqual(
      [swimmerAId, swimmerBId].sort(),
    );

    // Evaluate swimmer A → only B remains on the list.
    const sessionRow = await adminDb()
      .insert(evaluationSessions)
      .values({
        swimmerId: swimmerAId,
        coachId,
        screenSlug: "fundamentals",
        sessionDate: "2026-12-28",
        context: "practice",
        coachingPriority: "Keep working",
        lessonId,
      })
      .returning({ id: evaluationSessions.id });
    createdSessionIds.push(sessionRow[0]!.id);

    response = await request(app)
      .get("/coach/evaluations-to-finish")
      .set("Authorization", `Bearer ${coach.accessToken}`);
    rowsForLesson = (response.body.items as Array<{ lessonId: string; swimmerId: string }>)
      .filter((item) => item.lessonId === lessonId);
    expect(rowsForLesson).toHaveLength(1);
    expect(rowsForLesson[0]!.swimmerId).toBe(swimmerBId);
  });

  it("narrows to one swimmer, and rejects an id that isn't a uuid", async () => {
    const lessonId = await seedLesson({
      startsAt: recentStart(2),
      swimmers: [swimmerAId, swimmerBId],
      status: "approved",
    });

    const response = await request(app)
      .get(`/coach/evaluations-to-finish?swimmerId=${swimmerAId}`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(response.status).toBe(200);
    const items = response.body.items as Array<{ lessonId: string; swimmerId: string }>;
    expect(items.map((item) => [item.lessonId, item.swimmerId])).toEqual([[lessonId, swimmerAId]]);

    const invalid = await request(app)
      .get("/coach/evaluations-to-finish?swimmerId=nope")
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(invalid.status).toBe(422);
  });

  it("skip removes the row; undo-skip brings it back", async () => {
    const lessonId = await seedLesson({
      startsAt: recentStart(2),
      swimmers: [swimmerAId],
      status: "approved",
    });

    const skip = await request(app)
      .post(`/coach/lessons/${lessonId}/swimmers/${swimmerAId}/skip-eval`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(skip.status).toBe(204);

    let response = await request(app)
      .get("/coach/evaluations-to-finish")
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(response.status).toBe(200);
    expect(
      (response.body.items as Array<{ lessonId: string }>).find((item) => item.lessonId === lessonId),
    ).toBeUndefined();

    const undo = await request(app)
      .post(`/coach/lessons/${lessonId}/swimmers/${swimmerAId}/undo-skip-eval`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(undo.status).toBe(204);

    response = await request(app)
      .get("/coach/evaluations-to-finish")
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(response.status).toBe(200);
    expect(
      (response.body.items as Array<{ lessonId: string }>).find((item) => item.lessonId === lessonId),
    ).toBeDefined();
  });

  it("skip returns 404 for a non-existent (lesson, swimmer) pair", async () => {
    const fakeLesson = "11111111-0000-4000-8000-000000000001";
    const fakeSwimmer = "11111111-0000-4000-8000-000000000002";
    const response = await request(app)
      .post(`/coach/lessons/${fakeLesson}/swimmers/${fakeSwimmer}/skip-eval`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(response.status).toBe(404);
  });
});

describe("POST /swimmers/:id/sessions — lessonId validation", () => {
  it("accepts a valid lessonId and stores it on the session", async () => {
    const lessonId = await seedLesson({
      startsAt: recentStart(2),
      swimmers: [swimmerAId],
      status: "approved",
    });

    const response = await request(app)
      .post(`/coach/swimmers/${swimmerAId}/sessions`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({
        screenSlug: "freestyle",
        sessionDate: "2026-12-28",
        context: "practice",
        coachingPriority: "Stay streamlined",
        breathingPattern: "every_3",
        ratings: [
          {
            skillId: await pickCatalogSkillId(),
            grade: 3,
            notLegal: false,
            noConcept: false,
            side: null,
            capacityValue: null,
            capacityUnit: null,
            measurementValue: null,
            measurementUnit: null,
            golfScoreCategory: null,
            timeSeconds: null,
            strokeCountValue: null,
            note: null,
            faultTags: [],
            ratedAt: new Date().toISOString(),
          },
        ],
        lessonId,
      });

    expect(response.status).toBe(201);
    const sessionId = response.body.sessionId as string;
    createdSessionIds.push(sessionId);

    const savedRows = await adminDb()
      .select({ lessonId: evaluationSessions.lessonId })
      .from(evaluationSessions)
      .where(eq(evaluationSessions.id, sessionId));
    expect(savedRows[0]?.lessonId).toBe(lessonId);
  });

  it("rejects a canceled lesson with a clear 400", async () => {
    const lessonId = await seedLesson({
      startsAt: recentStart(2),
      swimmers: [swimmerAId],
      status: "canceled",
    });

    const response = await request(app)
      .post(`/coach/swimmers/${swimmerAId}/sessions`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({
        screenSlug: "freestyle",
        sessionDate: "2026-12-28",
        context: "practice",
        coachingPriority: "Stay streamlined",
        breathingPattern: "every_3",
        ratings: [
          {
            skillId: await pickCatalogSkillId(),
            grade: 3,
            notLegal: false,
            noConcept: false,
            side: null,
            capacityValue: null,
            capacityUnit: null,
            measurementValue: null,
            measurementUnit: null,
            golfScoreCategory: null,
            timeSeconds: null,
            strokeCountValue: null,
            note: null,
            faultTags: [],
            ratedAt: new Date().toISOString(),
          },
        ],
        lessonId,
      });

    expect(response.status).toBe(400);
    expect(String(response.body.error)).toMatch(/canceled/i);
  });

  it("rejects a lesson that doesn't include this swimmer", async () => {
    const lessonId = await seedLesson({
      startsAt: recentStart(2),
      swimmers: [swimmerBId],
      status: "approved",
    });

    const response = await request(app)
      .post(`/coach/swimmers/${swimmerAId}/sessions`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({
        screenSlug: "freestyle",
        sessionDate: "2026-12-28",
        context: "practice",
        coachingPriority: "Stay streamlined",
        breathingPattern: "every_3",
        ratings: [
          {
            skillId: await pickCatalogSkillId(),
            grade: 3,
            notLegal: false,
            noConcept: false,
            side: null,
            capacityValue: null,
            capacityUnit: null,
            measurementValue: null,
            measurementUnit: null,
            golfScoreCategory: null,
            timeSeconds: null,
            strokeCountValue: null,
            note: null,
            faultTags: [],
            ratedAt: new Date().toISOString(),
          },
        ],
        lessonId,
      });

    expect(response.status).toBe(400);
    expect(String(response.body.error)).toMatch(/not on this lesson/i);
  });

  it("rejects a lesson that hasn't started yet", async () => {
    const future = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const lessonId = await seedLesson({
      startsAt: future,
      swimmers: [swimmerAId],
      status: "approved",
    });

    const response = await request(app)
      .post(`/coach/swimmers/${swimmerAId}/sessions`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({
        screenSlug: "freestyle",
        sessionDate: "2026-12-28",
        context: "practice",
        coachingPriority: "Stay streamlined",
        breathingPattern: "every_3",
        ratings: [
          {
            skillId: await pickCatalogSkillId(),
            grade: 3,
            notLegal: false,
            noConcept: false,
            side: null,
            capacityValue: null,
            capacityUnit: null,
            measurementValue: null,
            measurementUnit: null,
            golfScoreCategory: null,
            timeSeconds: null,
            strokeCountValue: null,
            note: null,
            faultTags: [],
            ratedAt: new Date().toISOString(),
          },
        ],
        lessonId,
      });

    expect(response.status).toBe(400);
    expect(String(response.body.error)).toMatch(/not started/i);
  });
});

describe("role boundary", () => {
  it("returns 403 for a parent on GET /coach/evaluations-to-finish", async () => {
    const response = await request(app)
      .get("/coach/evaluations-to-finish")
      .set("Authorization", `Bearer ${parent.accessToken}`);
    expect(response.status).toBe(403);
  });

  it("returns 403 for a parent on skip-eval", async () => {
    const lessonId = await seedLesson({
      startsAt: recentStart(2),
      swimmers: [swimmerAId],
      status: "approved",
    });
    const response = await request(app)
      .post(`/coach/lessons/${lessonId}/swimmers/${swimmerAId}/skip-eval`)
      .set("Authorization", `Bearer ${parent.accessToken}`);
    expect(response.status).toBe(403);
  });

  it("returns 403 for a parent on undo-skip-eval", async () => {
    const lessonId = await seedLesson({
      startsAt: recentStart(2),
      swimmers: [swimmerAId],
      status: "approved",
    });
    const response = await request(app)
      .post(`/coach/lessons/${lessonId}/swimmers/${swimmerAId}/undo-skip-eval`)
      .set("Authorization", `Bearer ${parent.accessToken}`);
    expect(response.status).toBe(403);
  });
});

// ── helpers ─────────────────────────────────────────────────────────────────

async function pickCatalogSkillId(): Promise<string> {
  // Any fundamentals-screen skill will do. Share the free-kick lookup
  // from evaluations.integration.test.ts so these tests pin a
  // deterministic catalog row.
  const rows = await adminDb()
    .select({ id: skills.id })
    .from(skills)
    .where(eq(skills.slug, "free-kick"))
    .limit(1);
  const found = rows[0]?.id;
  if (!found) throw new Error("free-kick catalog skill missing — pnpm db:sync-catalog");
  return found;
}
