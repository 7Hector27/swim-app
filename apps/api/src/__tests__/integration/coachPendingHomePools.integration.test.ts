// Integration tests for the coach pending home-pools surfaces
// (ADR 044 + docs/plans/pool-requests.md).
//
// Behaviors under test:
//   1. A pending home pool with a drive-time matrix row to the default
//      shared pool shows up with driveMinutes + defaultSharedPoolName.
//   2. A pending pool whose driveTimeFailedAt is set reports
//      driveMinutes + defaultSharedPoolName as null regardless of
//      whether a matrix row exists.
//   3. A pool with approvalStatus != 'pending' or isActive=false does
//      not appear in the list.
//   4. Approving a pending pool marks the matching parent_pool_added
//      bell row as read in the same transaction.
//   5. Rejecting a pending pool marks the matching parent_pool_added
//      bell row as read in the same transaction.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray, sql } from "drizzle-orm";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  pickActiveSharedLocationIds,
  type TestUser,
} from "./helpers";
import {
  coachNotifications,
  lessonEmailOutbox,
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

  // The app measures from the first shared pool open today, which isn't Egret
  // in winter.
  const [openPoolId] = await pickActiveSharedLocationIds(1);
  sharedPoolId = openPoolId!;
  const sharedRows = await adminDb()
    .select({ name: lessonLocations.name })
    .from(lessonLocations)
    .where(eq(lessonLocations.id, sharedPoolId));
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
  // Any parent_pool_added bells this suite may have seeded land in the
  // coach's notification list. Clean by the pool ids we tracked so
  // other suites' bells aren't touched.
  if (createdPoolIds.length > 0) {
    await adminDb()
      .delete(coachNotifications)
      .where(
        and(
          eq(coachNotifications.category, "parent_pool_added"),
          inArray(
            sql`${coachNotifications.payload}->>'poolId'`,
            createdPoolIds,
          ),
        ),
      );
  }
  // The approve + reject handlers enqueue a parent_home_pool_decided
  // email row referencing the test households; drop those first so
  // the TestUser cleanup can delete the household without tripping
  // the email-outbox FK.
  await adminDb()
    .delete(lessonEmailOutbox)
    .where(
      inArray(lessonEmailOutbox.householdId, [
        familyA.householdId,
        familyB.householdId,
      ]),
    );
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

  it("approving a pending pool marks the matching parent_pool_added bell read", async () => {
    const poolId = await insertHomePool({
      householdId: familyA.householdId,
      name: "Pool pending approval",
      approvalStatus: "pending",
    });
    // Seed a parent_pool_added bell that the handler should sweep.
    await adminDb().insert(coachNotifications).values({
      profileId: coach.userId,
      category: "parent_pool_added",
      urgency: "standard",
      payload: {
        householdId: familyA.householdId,
        poolId,
        poolName: "Pool pending approval",
        status: "pending",
        driveMinutes: null,
      },
      clickUrl: `/coach/families/${familyA.householdId}`,
      tag: `parent-pool-added:${poolId}:approve-test`,
    });

    const res = await request(app)
      .post(`/coach/households/${familyA.householdId}/home-pools/${poolId}/approve`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ reason: "Gate code is on the fridge" });
    expect(res.status).toBe(200);

    // The approval note is the coach's own record, so the family's email never has it.
    const emails = await adminDb()
      .select({ payload: lessonEmailOutbox.payload })
      .from(lessonEmailOutbox)
      .where(eq(lessonEmailOutbox.householdId, familyA.householdId));
    expect(emails.length).toBeGreaterThan(0);
    expect(JSON.stringify(emails)).not.toContain("Gate code");

    const bells = await adminDb()
      .select({ readAt: coachNotifications.readAt })
      .from(coachNotifications)
      .where(
        and(
          eq(coachNotifications.category, "parent_pool_added"),
          sql`${coachNotifications.payload}->>'poolId' = ${poolId}`,
        ),
      );
    expect(bells).toHaveLength(1);
    expect(bells[0]!.readAt).not.toBeNull();
  });

  it("rejecting a pending pool marks the matching parent_pool_added bell read", async () => {
    const poolId = await insertHomePool({
      householdId: familyB.householdId,
      name: "Pool pending rejection",
      approvalStatus: "pending",
    });
    await adminDb().insert(coachNotifications).values({
      profileId: coach.userId,
      category: "parent_pool_added",
      urgency: "standard",
      payload: {
        householdId: familyB.householdId,
        poolId,
        poolName: "Pool pending rejection",
        status: "pending",
        driveMinutes: null,
      },
      clickUrl: `/coach/families/${familyB.householdId}`,
      tag: `parent-pool-added:${poolId}:reject-test`,
    });

    const res = await request(app)
      .post(`/coach/households/${familyB.householdId}/home-pools/${poolId}/reject`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ reason: "Too far" });
    expect(res.status).toBe(200);

    const bells = await adminDb()
      .select({ readAt: coachNotifications.readAt })
      .from(coachNotifications)
      .where(
        and(
          eq(coachNotifications.category, "parent_pool_added"),
          sql`${coachNotifications.payload}->>'poolId' = ${poolId}`,
        ),
      );
    expect(bells).toHaveLength(1);
    expect(bells[0]!.readAt).not.toBeNull();
  });

  it("rejecting without a reason stores null and still flips status to rejected", async () => {
    const poolId = await insertHomePool({
      householdId: familyB.householdId,
      name: "Pool rejected without reason",
      approvalStatus: "pending",
    });

    const res = await request(app)
      .post(`/coach/households/${familyB.householdId}/home-pools/${poolId}/reject`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      approvalStatus: "rejected",
      approvalReason: null,
    });

    const rows = await adminDb()
      .select({
        approvalStatus: lessonLocations.approvalStatus,
        approvalReason: lessonLocations.approvalReason,
      })
      .from(lessonLocations)
      .where(eq(lessonLocations.id, poolId));
    expect(rows[0]).toMatchObject({
      approvalStatus: "rejected",
      approvalReason: null,
    });
  });

  it("GET /coach/households/:id/home-pools annotates each pool with the drive time from the default shared pool", async () => {
    const approvedId = await insertHomePool({
      householdId: familyA.householdId,
      name: "Family A approved pool",
      approvalStatus: "approved",
    });
    const pendingId = await insertHomePool({
      householdId: familyA.householdId,
      name: "Family A pending pool",
      approvalStatus: "pending",
    });
    const noDriveId = await insertHomePool({
      householdId: familyA.householdId,
      name: "Family A no-drive pool",
      approvalStatus: "approved",
      driveTimeFailedAt: new Date(),
    });
    await insertDriveTime(approvedId, sharedPoolId, 17);
    await insertDriveTime(pendingId, sharedPoolId, 41);
    // noDriveId: pool-level failure masks any matrix row.
    await insertDriveTime(noDriveId, sharedPoolId, 55);

    const res = await request(app)
      .get(`/coach/households/${familyA.householdId}/home-pools`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(200);

    const rows = res.body as Array<{
      id: string;
      approvalStatus: string;
      driveMinutes: number | null;
      defaultSharedPoolName: string | null;
    }>;
    const approved = rows.find((row) => row.id === approvedId);
    const pending = rows.find((row) => row.id === pendingId);
    const noDrive = rows.find((row) => row.id === noDriveId);

    expect(approved).toMatchObject({
      driveMinutes: 17,
      defaultSharedPoolName: sharedPoolName,
    });
    expect(pending).toMatchObject({
      driveMinutes: 41,
      defaultSharedPoolName: sharedPoolName,
    });
    expect(noDrive).toMatchObject({
      driveMinutes: null,
      defaultSharedPoolName: null,
    });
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
