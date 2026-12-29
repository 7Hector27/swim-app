// Privacy regression guard: parent-facing lesson endpoints must never leak
// coaching focus. `lastFocus` + `coachingPriority` sit on CoachLessonSwimmer
// and are populated only by the coach schedule. If someone widens the parent
// `LessonSwimmer` shape or hands a `CoachLessonSwimmer` back out of a parent
// route, the family would see internal coach notes — these assertions catch
// that before it ships.
//
// Requires the dedicated test Supabase stack (ADR 035); run via
// `pnpm test:integration`.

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

let coach: TestUser;
let parent: TestUser;
let swimmerId: string;
let locationId: string;
let lessonId: string;
const createdSessionIds: string[] = [];

beforeAll(async () => {
  coach = await createTestUser("parent-focus-priv-coach");
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, coach.userId));

  parent = await createTestUser("parent-focus-priv-parent");

  const sharedIds = await pickActiveSharedLocationIds(1);
  if (sharedIds.length === 0) {
    throw new Error("Seed data is missing an active shared pool.");
  }
  locationId = sharedIds[0]!;

  const [createdSwimmer] = await adminDb()
    .insert(swimmers)
    .values({
      householdId: parent.householdId,
      firstName: "Nora",
      lastName: "Privacy",
      birthDate: "2015-01-01",
      sex: "female",
      isPublic: false,
    })
    .returning({ id: swimmers.id });
  swimmerId = createdSwimmer!.id;

  // A future, approved lesson so GET /lessons/ (upcoming filter) returns it.
  const inFiveDays = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
  const [createdLesson] = await adminDb()
    .insert(lessons)
    .values({
      householdId: parent.householdId,
      locationId,
      startsAt: inFiveDays,
      durationMinutes: 60,
      type: "private",
      status: "approved",
      approvedAt: new Date(),
    })
    .returning({ id: lessons.id });
  lessonId = createdLesson!.id;

  await adminDb()
    .insert(lessonSwimmers)
    .values({ lessonId, swimmerId });

  // Seed a coaching_priority for this swimmer — the exact value used by
  // fetchLatestFocus on the coach schedule. If a parent response ever
  // carried lastFocus, this string would appear verbatim in the body.
  const insertedSessions = await adminDb()
    .insert(evaluationSessions)
    .values({
      swimmerId,
      coachId: coach.userId,
      screenSlug: "freestyle",
      sessionDate: "2026-12-20",
      context: "practice",
      coachingPriority: "Hold streamline off every wall",
    })
    .returning({ id: evaluationSessions.id });
  for (const session of insertedSessions) {
    createdSessionIds.push(session.id);
  }
}, 60_000);

afterAll(async () => {
  if (createdSessionIds.length > 0) {
    await adminDb()
      .delete(evaluationSessions)
      .where(inArray(evaluationSessions.id, createdSessionIds));
  }
  if (lessonId) {
    await adminDb().delete(lessonSwimmers).where(eq(lessonSwimmers.lessonId, lessonId));
    await adminDb().delete(lessons).where(eq(lessons.id, lessonId));
  }
  if (swimmerId) {
    await adminDb().delete(swimmers).where(eq(swimmers.id, swimmerId));
  }
  await parent.cleanup();
  await coach.cleanup();
  await closeAdminDb();
}, 30_000);

describe("parent lesson endpoints never leak coaching focus", () => {
  it("GET /lessons/ (upcoming list) omits lastFocus and coachingPriority on every swimmer entry", async () => {
    const res = await request(app)
      .get("/lessons/")
      .set("Authorization", `Bearer ${parent.accessToken}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.items)).toBe(true);
    const found = (res.body.items as Array<{ id: string }>).find(
      (lesson) => lesson.id === lessonId,
    );
    expect(found, "seeded lesson should appear in the parent's upcoming list").toBeDefined();
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("lastFocus");
    expect(serialized).not.toContain("coachingPriority");
    expect(serialized).not.toContain("Hold streamline off every wall");
  });

  it("GET /lessons/:id (detail) omits lastFocus and coachingPriority on every swimmer entry", async () => {
    const res = await request(app)
      .get(`/lessons/${lessonId}`)
      .set("Authorization", `Bearer ${parent.accessToken}`);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(lessonId);
    expect(Array.isArray(res.body.swimmers)).toBe(true);
    for (const swimmer of res.body.swimmers as Array<Record<string, unknown>>) {
      expect(swimmer).not.toHaveProperty("lastFocus");
      expect(swimmer).not.toHaveProperty("coachingPriority");
    }
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("lastFocus");
    expect(serialized).not.toContain("coachingPriority");
    expect(serialized).not.toContain("Hold streamline off every wall");
  });
});
