// Integration tests for the parent-facing closures surface
// (GET /pool-closures, GET /pool-closures-yearly).
//
// Three behaviors under test:
//   1. Parent GET /pool-closures returns one-off closures at shared pools
//      with the coach-authored note stripped to null.
//   2. Parent GET /pool-closures-yearly returns yearly closures at shared
//      pools (same note-stripping).
//   3. Both endpoints reject non-parent callers (coach role returns 403).

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { eq, inArray, isNull } from "drizzle-orm";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  type TestUser,
} from "./helpers";
import {
  lessonLocations,
  poolClosures,
  poolClosuresYearly,
  profiles,
} from "../../db/schema";

const app = createApp(pino({ level: "silent" }));

let parent: TestUser;
let coach: TestUser;
let sharedPoolId: string;
const createdOneOffIds: string[] = [];
const createdYearlyIds: string[] = [];
// Yearly rows wiped in beforeAll so the fixture inserts its own clean row
// without the Egret winter seed (migration 0110) bleeding into assertions.
// Captured so afterAll can put them back — otherwise later integration
// files that need Egret closed would see it open on today's date.
let wipedYearlyRows: Array<{
  locationId: string;
  startMonth: number;
  startDay: number;
  endMonth: number;
  endDay: number;
  note: string | null;
}> = [];

async function makeCoach(userId: string): Promise<void> {
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, userId));
}

beforeAll(async () => {
  parent = await createTestUser("parent-closures-parent");
  coach = await createTestUser("parent-closures-coach");
  await makeCoach(coach.userId);

  // Pick any shared pool for the fixture. The 0012 seed has three; the
  // test is schema-shape focused so one pool is enough.
  const sharedPools = await adminDb()
    .select({ id: lessonLocations.id })
    .from(lessonLocations)
    .where(isNull(lessonLocations.householdId));
  sharedPoolId = sharedPools[0]!.id;

  // Wipe any yearly rows the seed migration dropped so the test counts
  // only what it writes itself. The coach winter rule at Egret would
  // otherwise bleed into these assertions. Capture them first so afterAll
  // can put them back.
  wipedYearlyRows = await adminDb()
    .select({
      locationId: poolClosuresYearly.locationId,
      startMonth: poolClosuresYearly.startMonth,
      startDay: poolClosuresYearly.startDay,
      endMonth: poolClosuresYearly.endMonth,
      endDay: poolClosuresYearly.endDay,
      note: poolClosuresYearly.note,
    })
    .from(poolClosuresYearly)
    .where(eq(poolClosuresYearly.locationId, sharedPoolId));
  await adminDb()
    .delete(poolClosuresYearly)
    .where(eq(poolClosuresYearly.locationId, sharedPoolId));

  // Seed a one-off closure with a coach note that the parent must NOT see.
  const oneOffRows = await adminDb()
    .insert(poolClosures)
    .values({
      locationId: sharedPoolId,
      startDate: "2099-07-01",
      endDate: "2099-07-14",
      note: "Internal note parents should not see",
    })
    .returning({ id: poolClosures.id });
  createdOneOffIds.push(oneOffRows[0]!.id);

  // Seed a yearly closure with the same internal-note setup.
  const yearlyRows = await adminDb()
    .insert(poolClosuresYearly)
    .values({
      locationId: sharedPoolId,
      startMonth: 11,
      startDay: 1,
      endMonth: 2,
      endDay: 28,
      note: "Winter closure internal note",
    })
    .returning({ id: poolClosuresYearly.id });
  createdYearlyIds.push(yearlyRows[0]!.id);
});

afterAll(async () => {
  if (createdOneOffIds.length > 0) {
    await adminDb()
      .delete(poolClosures)
      .where(inArray(poolClosures.id, createdOneOffIds));
  }
  if (createdYearlyIds.length > 0) {
    await adminDb()
      .delete(poolClosuresYearly)
      .where(inArray(poolClosuresYearly.id, createdYearlyIds));
  }
  if (wipedYearlyRows.length > 0) {
    await adminDb().insert(poolClosuresYearly).values(wipedYearlyRows);
  }
  await parent.cleanup();
  await coach.cleanup();
  await closeAdminDb();
});

describe("GET /pool-closures (parent)", () => {
  it("returns one-off closures at shared pools with the note stripped", async () => {
    const res = await request(app)
      .get("/pool-closures")
      .set("Authorization", `Bearer ${parent.accessToken}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    const seeded = (res.body as Array<{ id: string; note: unknown }>).find(
      (row) => row.id === createdOneOffIds[0],
    );
    expect(seeded).toBeDefined();
    expect(seeded!.note).toBeNull();
  });

  it("rejects coach callers", async () => {
    const res = await request(app)
      .get("/pool-closures")
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(403);
  });
});

describe("GET /pool-closures-yearly (parent)", () => {
  it("returns yearly closures at shared pools with the note stripped", async () => {
    const res = await request(app)
      .get("/pool-closures-yearly")
      .set("Authorization", `Bearer ${parent.accessToken}`);
    expect(res.status).toBe(200);
    const seeded = (
      res.body as Array<{
        id: string;
        startMonth: number;
        startDay: number;
        endMonth: number;
        endDay: number;
        note: unknown;
      }>
    ).find((row) => row.id === createdYearlyIds[0]);
    expect(seeded).toBeDefined();
    expect(seeded!.note).toBeNull();
    expect(seeded!.startMonth).toBe(11);
    expect(seeded!.startDay).toBe(1);
    expect(seeded!.endMonth).toBe(2);
    expect(seeded!.endDay).toBe(28);
  });

  it("rejects coach callers", async () => {
    const res = await request(app)
      .get("/pool-closures-yearly")
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(403);
  });
});
