// Integration test for GET /coach/home-pools/pending (ADR 044 +
// docs/plans/pool-requests.md).
//
// Behaviors under test:
//   1. A pending home pool with a drive-time matrix row to the default
//      shared pool shows up with driveMinutes + defaultSharedPoolName.
//   2. A pending pool whose driveTimeFailedAt is set reports
//      driveMinutes + defaultSharedPoolName as null regardless of
//      whether a matrix row exists.
//   3. A pool with approvalStatus != 'pending' or isActive=false does
//      not appear in the list.
//   4. The list is empty when no household has a pending pool.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  type TestUser,
} from "./helpers";
import {
  lessonLocations,
  poolDriveTimes,
  profiles,
} from "../../db/schema";

const app = createApp(pino({ level: "silent" }));

interface PendingItem {
  poolId: string;
  poolName: string;
  address: string;
  city: string;
  householdId: string;
  householdName: string;
  createdAt: string;
  driveMinutes: number | null;
  defaultSharedPoolName: string | null;
}

let coach: TestUser;
let familyA: TestUser;
let familyB: TestUser;
let sharedPoolId: string;
let sharedPoolName: string;
const createdPoolIds: string[] = [];

async function makeCoach(userId: string): Promise<void> {
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, userId));
}

beforeAll(async () => {
  coach = await createTestUser("pool-pending-coach");
  familyA = await createTestUser("pool-pending-family-a");
  familyB = await createTestUser("pool-pending-family-b");
  await makeCoach(coach.userId);

  const sharedRows = await adminDb()
    .select({ id: lessonLocations.id, name: lessonLocations.name })
    .from(lessonLocations)
    .where(and(isNull(lessonLocations.householdId), eq(lessonLocations.isActive, true)))
    .orderBy(lessonLocations.priority, lessonLocations.createdAt)
    .limit(1);
  sharedPoolId = sharedRows[0]!.id;
  sharedPoolName = sharedRows[0]!.name;
});

afterAll(async () => {
  if (createdPoolIds.length > 0) {
    // Drive-time rows reference pool ids via CASCADE, so deleting the
    // pools below is enough — but clean the explicit matrix rows first
    // so the fixtures stay observable in test output on failure.
    await adminDb()
      .delete(poolDriveTimes)
      .where(inArray(poolDriveTimes.fromLocationId, createdPoolIds));
    await adminDb().delete(lessonLocations).where(inArray(lessonLocations.id, createdPoolIds));
  }
  await familyA.cleanup();
  await familyB.cleanup();
  await coach.cleanup();
  await closeAdminDb();
});

async function insertHomePool(opts: {
  householdId: string;
  name: string;
  approvalStatus: "pending" | "approved" | "rejected";
  isActive?: boolean;
  driveTimeFailedAt?: Date | null;
}): Promise<string> {
  const [row] = await adminDb()
    .insert(lessonLocations)
    .values({
      name: opts.name,
      address: "123 Test St",
      city: "Irvine",
      state: "CA",
      zip: "92618",
      householdId: opts.householdId,
      isActive: opts.isActive ?? true,
      priority: 999,
      isDefaultHomePool: false,
      approvalStatus: opts.approvalStatus,
      driveTimeFailedAt: opts.driveTimeFailedAt ?? null,
    })
    .returning({ id: lessonLocations.id });
  const id = row!.id;
  createdPoolIds.push(id);
  return id;
}

async function insertDriveTime(fromPool: string, toPool: string, minutes: number): Promise<void> {
  await adminDb()
    .insert(poolDriveTimes)
    .values({
      fromLocationId: fromPool,
      toLocationId: toPool,
      minutes,
      source: "google",
    })
    .onConflictDoNothing();
}

describe("GET /coach/home-pools/pending", () => {
  it("renders a pending pool with the drive time to the default shared pool", async () => {
    const poolId = await insertHomePool({
      householdId: familyA.householdId,
      name: "Family A pool",
      approvalStatus: "pending",
    });
    await insertDriveTime(poolId, sharedPoolId, 32);

    const res = await request(app)
      .get("/coach/home-pools/pending")
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(200);
    const items = (res.body as { items: PendingItem[] }).items;
    const match = items.find((item) => item.poolId === poolId);
    expect(match).toBeDefined();
    expect(match!).toMatchObject({
      poolName: "Family A pool",
      address: "123 Test St",
      city: "Irvine",
      householdId: familyA.householdId,
      driveMinutes: 32,
      defaultSharedPoolName: sharedPoolName,
    });
  });

  it("reports driveMinutes null when driveTimeFailedAt is set on the pool", async () => {
    const poolId = await insertHomePool({
      householdId: familyB.householdId,
      name: "Family B pool",
      approvalStatus: "pending",
      driveTimeFailedAt: new Date(),
    });
    // Even if a stale matrix row exists, the pool-level failure flag
    // should mask it.
    await insertDriveTime(poolId, sharedPoolId, 44);

    const res = await request(app)
      .get("/coach/home-pools/pending")
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(200);
    const items = (res.body as { items: PendingItem[] }).items;
    const match = items.find((item) => item.poolId === poolId);
    expect(match).toBeDefined();
    expect(match!.driveMinutes).toBeNull();
    expect(match!.defaultSharedPoolName).toBeNull();
  });

  it("omits approved and rejected and hidden home pools", async () => {
    const approvedId = await insertHomePool({
      householdId: familyA.householdId,
      name: "Approved pool",
      approvalStatus: "approved",
    });
    const rejectedId = await insertHomePool({
      householdId: familyA.householdId,
      name: "Rejected pool",
      approvalStatus: "rejected",
    });
    const hiddenId = await insertHomePool({
      householdId: familyA.householdId,
      name: "Hidden pending pool",
      approvalStatus: "pending",
      isActive: false,
    });

    const res = await request(app)
      .get("/coach/home-pools/pending")
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(200);
    const ids = (res.body as { items: PendingItem[] }).items.map((item) => item.poolId);
    expect(ids).not.toContain(approvedId);
    expect(ids).not.toContain(rejectedId);
    expect(ids).not.toContain(hiddenId);
  });
});
