// Coach-page endpoint smoke test. Hits every endpoint the coach reschedule
// page, coach lesson detail page, and coach family detail page rely on
// with a real coach session and asserts each one answers 200. Also
// verifies that the same coach token gets a 403 from the parent-only
// GET /locations — the role boundary the coach reschedule fix depends on.

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq } from "drizzle-orm";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  pickActiveSharedLocationIds,
  type TestUser,
} from "./helpers";
import {
  lessonLocations,
  lessonSwimmers,
  lessons,
  profiles,
  swimmers,
} from "../../db/schema";

// Lesson writes schedule side-effects (Google calendar push, outbox
// drain). Stub them so the test doesn't try to reach the network on the
// setup-only lesson we insert for the detail + reschedule endpoints.
vi.mock("../../services/googleCalendarSync", () => ({
  syncLessonToGoogle: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../services/emails/sender", () => ({
  sendLessonEmailOutboxRow: vi.fn().mockResolvedValue(undefined),
}));

const logger = pino({ level: "silent" });
const app = createApp(logger);

let coach: TestUser;
let owner: TestUser;
let swimmerId: string;
let lessonId: string;
let sharedPoolId: string;

async function promoteToCoach(userId: string): Promise<void> {
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, userId));
}

beforeAll(async () => {
  coach = await createTestUser("coach-page-coach");
  await promoteToCoach(coach.userId);

  owner = await createTestUser("coach-page-owner");

  // Seed one swimmer + one lesson for the owner at a shared pool so the
  // coach detail + reschedule endpoints have something to return.
  const sharedIds = await pickActiveSharedLocationIds(1);
  if (sharedIds.length === 0) {
    throw new Error("Seed data is missing an active shared pool.");
  }
  sharedPoolId = sharedIds[0]!;

  const [createdSwimmer] = await adminDb()
    .insert(swimmers)
    .values({
      householdId: owner.householdId,
      firstName: "Alex",
      lastName: "Smith",
      birthDate: "2015-01-01",
      sex: "female",
      isPublic: false,
    })
    .returning({ id: swimmers.id });
  swimmerId = createdSwimmer!.id;

  // Lesson in the future so the reschedule page's "pending or approved"
  // gate passes and the detail page returns a non-anonymized row.
  const futureIso = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
  const [createdLesson] = await adminDb()
    .insert(lessons)
    .values({
      householdId: owner.householdId,
      locationId: sharedPoolId,
      startsAt: new Date(futureIso),
      durationMinutes: 30,
      type: "private",
      status: "approved",
      approvedAt: new Date(),
    })
    .returning({ id: lessons.id });
  lessonId = createdLesson!.id;

  await adminDb().insert(lessonSwimmers).values({
    lessonId,
    swimmerId,
  });
}, 60_000);

afterAll(async () => {
  // Order matters: dependent rows first, then the seed users.
  await adminDb().delete(lessonSwimmers).where(eq(lessonSwimmers.lessonId, lessonId));
  await adminDb().delete(lessons).where(eq(lessons.id, lessonId));
  await adminDb()
    .delete(lessonLocations)
    .where(
      and(
        eq(lessonLocations.householdId, owner.householdId),
      ),
    );
  await owner.cleanup();
  await coach.cleanup();
  await closeAdminDb();
}, 30_000);

describe("coach-page endpoints — every GET the coach pages hit answers 200", () => {
  async function get(path: string): Promise<{ status: number; body: unknown }> {
    const res = await request(app).get(path).set("Authorization", `Bearer ${coach.accessToken}`);
    return { status: res.status, body: res.body as unknown };
  }

  it("coach reschedule page — every GET the page fires answers 200", async () => {
    const lesson = await get(`/coach/lessons/${lessonId}`);
    expect(lesson.status).toBe(200);
    // Mirror the production flow: derive the household id from the lesson
    // response rather than reusing the seeded owner's id directly. The
    // page reads `lessonResult.lesson.householdId` and forwards it to the
    // home-pools fetch, so the test covers that join.
    const lessonHouseholdId = (lesson.body as { householdId: string | null }).householdId;
    expect(lessonHouseholdId).toBe(owner.householdId);

    const sharedPools = await get("/coach/locations");
    expect(sharedPools.status).toBe(200);

    const oneOff = await get("/coach/pool-closures");
    expect(oneOff.status).toBe(200);

    const yearly = await get("/coach/pool-closures-yearly");
    expect(yearly.status).toBe(200);

    const homePools = await get(`/coach/households/${lessonHouseholdId}/home-pools`);
    expect(homePools.status).toBe(200);
  });

  it("coach lesson detail page — every GET the page fires answers 200", async () => {
    const lesson = await get(`/coach/lessons/${lessonId}`);
    expect(lesson.status).toBe(200);

    const notes = await get(`/coach/lessons/${lessonId}/notes`);
    expect(notes.status).toBe(200);

    const categories = await get("/coach/categories");
    expect(categories.status).toBe(200);
  });

  it("coach family detail page — every GET the page fires answers 200", async () => {
    const summary = await get(`/coach/households/${owner.householdId}/summary`);
    expect(summary.status).toBe(200);

    const balance = await get(`/coach/households/${owner.householdId}/balance`);
    expect(balance.status).toBe(200);

    const history = await get(`/coach/households/${owner.householdId}/balance/history`);
    expect(history.status).toBe(200);

    const swimmers = await get(`/coach/households/${owner.householdId}/swimmers`);
    expect(swimmers.status).toBe(200);

    const needsManual = await get(`/coach/households/${owner.householdId}/needs-manual-refund`);
    expect(needsManual.status).toBe(200);

    const homePools = await get(`/coach/households/${owner.householdId}/home-pools`);
    expect(homePools.status).toBe(200);

    const billing = await get(`/coach/households/${owner.householdId}/billing`);
    expect(billing.status).toBe(200);
  });

  it("GET /locations is parent-only — coach token gets 403", async () => {
    const res = await get("/locations");
    expect(res.status).toBe(403);
  });
});
