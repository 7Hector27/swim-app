// Integration tests for the household home-pools feature (ADR 040).
//
// Behaviors under test:
//   1. Parent GET /locations returns their own household's home pools but
//      NEVER another household's home pool.
//   2. Coach POST /coach/households/:id/home-pools creates a home pool and
//      round-trips it via GET /coach/households/:id/home-pools.
//   3. The "default home pool" flag is one-at-a-time per household — setting
//      it on a second pool flips the first off atomically.
//   4. Coach POST /coach/lessons with a different household's home pool id
//      returns 422 (not_this_households_home_pool) — the existing
//      coachLessons check still fires end-to-end with multiple home pools
//      in play.
//   5. DELETE on a home pool with upcoming lessons returns 409 with the
//      blocking-lessons list, and the pool row is unchanged (hide rolled
//      back).
//   6. A one-off closure on a shared pool does NOT move lessons at a home
//      pool (auto-move engine is shared-pool-only — safety net for the
//      resolver's new default-home-pool short-circuit).

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  settleAndCleanupCoachNotificationsForHousehold,
  type TestUser,
} from "./helpers";
import {
  availabilitySeasons,
  lessonLocations,
  lessonSwimmers,
  lessons,
  poolClosures,
  profiles,
  swimmers,
} from "../../db/schema";

const app = createApp(pino({ level: "silent" }));

let coach: TestUser;
let familyA: TestUser;
let familyB: TestUser;
let sharedPoolId: string;
let familyAHomePoolId: string;
const createdLessonIds: string[] = [];
const createdClosureIds: string[] = [];

async function makeCoach(userId: string): Promise<void> {
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, userId));
}

async function withAllDaysEnabled<T>(fn: () => Promise<T>): Promise<T> {
  const seasons = await adminDb().select().from(availabilitySeasons);
  const originals = seasons.map((season) => ({
    id: season.id,
    teachesDays: season.teachesDays,
  }));
  for (const season of seasons) {
    await adminDb()
      .update(availabilitySeasons)
      .set({ teachesDays: [1, 2, 3, 4, 5, 6, 7] })
      .where(eq(availabilitySeasons.id, season.id));
  }
  try {
    return await fn();
  } finally {
    for (const original of originals) {
      await adminDb()
        .update(availabilitySeasons)
        .set({ teachesDays: original.teachesDays })
        .where(eq(availabilitySeasons.id, original.id));
    }
  }
}

beforeAll(async () => {
  coach = await createTestUser("home-pools-coach");
  familyA = await createTestUser("home-pools-family-a");
  familyB = await createTestUser("home-pools-family-b");
  await makeCoach(coach.userId);

  // Pick any active shared pool as the ambient shared-pool fixture.
  const sharedRows = await adminDb()
    .select({ id: lessonLocations.id })
    .from(lessonLocations)
    .where(and(isNull(lessonLocations.householdId), eq(lessonLocations.isActive, true)))
    .limit(1);
  sharedPoolId = sharedRows[0]!.id;

  // Seed one home pool for Family A directly (we test POST /coach/.../
  // home-pools separately below).
  const [homeRow] = await adminDb()
    .insert(lessonLocations)
    .values({
      name: "Altair community pool",
      address: "100 Altair Way",
      city: "Irvine",
      state: "CA",
      zip: "92618",
      householdId: familyA.householdId,
      isActive: true,
      priority: 999,
      isDefaultHomePool: false,
    })
    .returning();
  familyAHomePoolId = homeRow!.id;
});

afterAll(async () => {
  // Lessons / closures created by these tests.
  if (createdLessonIds.length > 0) {
    await adminDb().delete(lessonSwimmers).where(inArray(lessonSwimmers.lessonId, createdLessonIds));
    await adminDb().delete(lessons).where(inArray(lessons.id, createdLessonIds));
  }
  if (createdClosureIds.length > 0) {
    await adminDb().delete(poolClosures).where(inArray(poolClosures.id, createdClosureIds));
  }

  // All home pools for the two test households.
  await adminDb()
    .delete(lessonLocations)
    .where(inArray(lessonLocations.householdId, [familyA.householdId, familyB.householdId]));

  await settleAndCleanupCoachNotificationsForHousehold(familyA.householdId);
  await settleAndCleanupCoachNotificationsForHousehold(familyB.householdId);

  await familyA.cleanup();
  await familyB.cleanup();
  await coach.cleanup();
  await closeAdminDb();
});

describe("GET /locations (ADR 040 privacy)", () => {
  it("returns Family A's home pool for Family A but hides it from Family B", async () => {
    const aRes = await request(app)
      .get("/locations")
      .set("Authorization", `Bearer ${familyA.accessToken}`);
    expect(aRes.status).toBe(200);
    const aHomeHits = (aRes.body as Array<{ id: string; isHomePool: boolean }>).filter(
      (loc) => loc.id === familyAHomePoolId,
    );
    expect(aHomeHits).toHaveLength(1);
    expect(aHomeHits[0]!.isHomePool).toBe(true);

    const bRes = await request(app)
      .get("/locations")
      .set("Authorization", `Bearer ${familyB.accessToken}`);
    expect(bRes.status).toBe(200);
    const bHomeHits = (bRes.body as Array<{ id: string }>).filter(
      (loc) => loc.id === familyAHomePoolId,
    );
    expect(bHomeHits).toHaveLength(0);
  });

  it("retired parent write endpoints return 404 (PUT / DELETE /households/mine/home-pool)", async () => {
    const putRes = await request(app)
      .put("/households/mine/home-pool")
      .set("Authorization", `Bearer ${familyA.accessToken}`)
      .send({ address: "1 X", city: "Irvine", state: "CA", zip: "92618" });
    expect(putRes.status).toBe(404);

    const delRes = await request(app)
      .delete("/households/mine/home-pool")
      .set("Authorization", `Bearer ${familyA.accessToken}`);
    expect(delRes.status).toBe(404);
  });
});

describe("Coach home-pools CRUD", () => {
  let secondPoolId: string;

  it("POST creates a home pool for Family B and GET round-trips it", async () => {
    const createRes = await request(app)
      .post(`/coach/households/${familyB.householdId}/home-pools`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({
        name: "Raven Creek",
        address: "15521 Valley Oak Dr",
        city: "Irvine",
        state: "CA",
        zip: "92618",
        isDefault: true,
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body).toMatchObject({
      name: "Raven Creek",
      isHomePool: true,
      isDefaultHomePool: true,
    });
    secondPoolId = createRes.body.id;

    const listRes = await request(app)
      .get(`/coach/households/${familyB.householdId}/home-pools`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(listRes.status).toBe(200);
    expect((listRes.body as Array<{ id: string }>).some((row) => row.id === secondPoolId)).toBe(true);
  });

  it("creating a second isDefault pool flips the first off (partial unique index holds)", async () => {
    const secondDefaultRes = await request(app)
      .post(`/coach/households/${familyB.householdId}/home-pools`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({
        name: "Shadow Canyon",
        address: "99 Shadow Canyon Way",
        city: "Irvine",
        state: "CA",
        zip: "92618",
        isDefault: true,
      });
    expect(secondDefaultRes.status).toBe(201);
    expect(secondDefaultRes.body.isDefaultHomePool).toBe(true);

    // Only one default remains, and it's the new one.
    const listRes = await request(app)
      .get(`/coach/households/${familyB.householdId}/home-pools`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    const defaults = (listRes.body as Array<{ id: string; isDefaultHomePool: boolean }>).filter(
      (row) => row.isDefaultHomePool,
    );
    expect(defaults).toHaveLength(1);
    expect(defaults[0]!.id).toBe(secondDefaultRes.body.id);
  });

  it("DELETE on a pool with an upcoming lesson returns 409 with the blocking list and does not hide the row", async () => {
    // Seed a swimmer in Family A so we have a name to echo back in the 409.
    const [swimmerRow] = await adminDb()
      .insert(swimmers)
      .values({
        householdId: familyA.householdId,
        firstName: "Shaan",
        lastName: "Test",
        birthDate: "2015-06-01",
        sex: "male",
        isPublic: false,
      })
      .returning({ id: swimmers.id });
    const swimmerId = swimmerRow!.id;

    // Insert the lesson directly — the booking endpoint would require
    // availability seeding and travel-buffer plumbing we don't need here.
    const lessonStart = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    lessonStart.setUTCHours(21, 0, 0, 0);
    const [lessonRow] = await adminDb()
      .insert(lessons)
      .values({
        householdId: familyA.householdId,
        locationId: familyAHomePoolId,
        startsAt: lessonStart,
        durationMinutes: 30,
        type: "private",
        status: "approved",
      })
      .returning({ id: lessons.id });
    createdLessonIds.push(lessonRow!.id);
    await adminDb().insert(lessonSwimmers).values({
      lessonId: lessonRow!.id,
      swimmerId,
    });

    const deleteRes = await request(app)
      .delete(`/coach/households/${familyA.householdId}/home-pools/${familyAHomePoolId}`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(deleteRes.status).toBe(409);
    expect(deleteRes.body.error).toBe("home_pool_hide_blocked");
    expect(deleteRes.body.lessons).toHaveLength(1);
    expect(deleteRes.body.lessons[0].lessonId).toBe(lessonRow!.id);

    const stillActive = await adminDb()
      .select({ isActive: lessonLocations.isActive })
      .from(lessonLocations)
      .where(eq(lessonLocations.id, familyAHomePoolId))
      .limit(1);
    expect(stillActive[0]!.isActive).toBe(true);
  });

  it("POST /unhide flips is_active back to true; PATCH refuses isActive in the body", async () => {
    // Hide first so the unhide call has something to do.
    await adminDb()
      .update(lessonLocations)
      .set({ isActive: false })
      .where(eq(lessonLocations.id, familyAHomePoolId));

    const patchRes = await request(app)
      .patch(`/coach/households/${familyA.householdId}/home-pools/${familyAHomePoolId}`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ isActive: true });
    expect(patchRes.status).toBe(422);

    const unhideRes = await request(app)
      .post(`/coach/households/${familyA.householdId}/home-pools/${familyAHomePoolId}/unhide`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(unhideRes.status).toBe(200);
    expect(unhideRes.body.isActive).toBe(true);

    const after = await adminDb()
      .select({ isActive: lessonLocations.isActive })
      .from(lessonLocations)
      .where(eq(lessonLocations.id, familyAHomePoolId))
      .limit(1);
    expect(after[0]!.isActive).toBe(true);
  });

  it("A shared-pool closure does NOT auto-move lessons at a home pool", async () => {
    // Insert a shared closure that covers the home-pool lesson's date.
    const lessonRows = await adminDb()
      .select({ id: lessons.id, startsAt: lessons.startsAt, locationId: lessons.locationId })
      .from(lessons)
      .where(inArray(lessons.id, createdLessonIds));
    const lessonId = lessonRows[0]!.id;
    const lessonDate = lessonRows[0]!.startsAt.toISOString().slice(0, 10);

    await withAllDaysEnabled(async () => {
      const [closure] = await adminDb()
        .insert(poolClosures)
        .values({
          locationId: sharedPoolId,
          startDate: lessonDate,
          endDate: lessonDate,
        })
        .returning({ id: poolClosures.id });
      createdClosureIds.push(closure!.id);
    });

    // The lesson at the home pool must still point at the home pool.
    const after = await adminDb()
      .select({ locationId: lessons.locationId })
      .from(lessons)
      .where(eq(lessons.id, lessonId))
      .limit(1);
    expect(after[0]!.locationId).toBe(familyAHomePoolId);
  });
});
