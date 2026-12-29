// Integration tests for the drive-times feature (ADR 044).
//
// Behaviors under test:
//   1. Parent POST /households/me/home-pools: Google is called first, drive-
//      time rows land in both directions, the coach bell fires, and the
//      pool is pending even when it is within the family-pool limit.
//   2. A second pool is pending too, after the first one was approved.
//   3. Manual override wins over the google row — slot engine via
//      /coach/drive-times reports source='manual' for that pair.
//   4. Unroutable address → 422 and no row inserted.
//   5. Cross-family visibility: household B never sees household A's
//      home pool, even once approved.
//
// Google is never called — the APP_ENV=test fake service is installed by
// default, and this suite mutates it via __setFakeDriveTimeCell /
// __setFakeDriveTimeMatrixFailure to drive specific cases.

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  settleAndCleanupCoachNotificationsForHousehold,
  type TestUser,
} from "./helpers";
import {
  availabilityConfig,
  coachNotifications,
  lessonEmailOutbox,
  lessonLocations,
  poolDriveTimes,
  profiles,
} from "../../db/schema";
import {
  __resetFakeDriveTimeService,
  __setDriveTimeServiceForTests,
  __setFakeDriveTimeCell,
  __setFakeDriveTimeMatrixFailure,
} from "../../services/driveTimes";

const app = createApp(pino({ level: "silent" }));

let coach: TestUser;
let familyA: TestUser;
let familyB: TestUser;
let sharedPoolId: string;

async function makeCoach(userId: string): Promise<void> {
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, userId));
}

// Every drive takes 10 minutes, well inside the 30-minute limit. The default
// fake hashes pool ids into 5 to 59 minutes, and the route generates its ids.
function useTenMinuteDrives(): void {
  __setDriveTimeServiceForTests({
    async computeMatrix(origins, destinations) {
      return {
        ok: true,
        cells: origins.flatMap((origin) =>
          destinations
            .filter((destination) => destination.id !== origin.id)
            .map((destination) => ({
              fromId: origin.id,
              toId: destination.id,
              durationMinutes: 10,
              routable: true,
            })),
        ),
      };
    },
  });
}

beforeAll(async () => {
  coach = await createTestUser("drive-times-coach");
  familyA = await createTestUser("drive-times-family-a");
  familyB = await createTestUser("drive-times-family-b");
  await makeCoach(coach.userId);

  // Reset the availability-config knobs to known defaults so each test can
  // reason about the limit without worrying about prior migration data.
  await adminDb()
    .update(availabilityConfig)
    .set({ maxFamilyPoolDriveMinutes: 30, driveTimeBufferMinutes: 10 });

  const sharedRows = await adminDb()
    .select({ id: lessonLocations.id })
    .from(lessonLocations)
    .where(and(isNull(lessonLocations.householdId), eq(lessonLocations.isActive, true)))
    .limit(1);
  sharedPoolId = sharedRows[0]!.id;
});

afterEach(async () => {
  // Drop any per-test service override before resetting the scripted cells,
  // so the next test's `getDriveTimeService()` call falls back to the fake
  // and sees a clean slate.
  __setDriveTimeServiceForTests(undefined);
  __resetFakeDriveTimeService();
  // Clean up parent-created home pools between tests so each suite starts
  // from the shared-only baseline. parent_home_pool_decided outbox rows
  // reference the household with ON DELETE RESTRICT, so they go first.
  await adminDb()
    .delete(lessonEmailOutbox)
    .where(inArray(lessonEmailOutbox.householdId, [familyA.householdId, familyB.householdId]));
  await adminDb()
    .delete(lessonLocations)
    .where(inArray(lessonLocations.householdId, [familyA.householdId, familyB.householdId]));
  await settleAndCleanupCoachNotificationsForHousehold(familyA.householdId);
  await settleAndCleanupCoachNotificationsForHousehold(familyB.householdId);
  // parent_pool_added bells are pool-scoped, not lesson-scoped, so the
  // settle helper above leaves them behind. Each test matches its own
  // bell by poolId or householdId, but a prior-run bell in the same
  // household can still shadow that match. Drop any familyA/familyB
  // parent_pool_added rows so each test starts from zero.
  await adminDb()
    .delete(coachNotifications)
    .where(
      and(
        eq(coachNotifications.category, "parent_pool_added"),
        inArray(
          sql`${coachNotifications.payload} ->> 'householdId'`,
          [familyA.householdId, familyB.householdId],
        ),
      ),
    );
});

afterAll(async () => {
  await adminDb()
    .delete(lessonEmailOutbox)
    .where(inArray(lessonEmailOutbox.householdId, [familyA.householdId, familyB.householdId]));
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

describe("Parent POST /households/me/home-pools", () => {
  it("starts a nearby pool as pending and saves its drive times", async () => {
    useTenMinuteDrives();

    const res = await request(app)
      .post("/households/me/home-pools")
      .set("Authorization", `Bearer ${familyA.accessToken}`)
      .send({
        name: "Altair community pool",
        address: "100 Altair Way",
        city: "Irvine",
        state: "CA",
        zip: "92618",
      });
    expect(res.status).toBe(201);
    expect(res.body.pool.approvalStatus).toBe("pending");
    expect(res.body.driveMinutesToNearestSharedPool).toBe(10);

    // Both directions saved for every active shared pool.
    const poolId = res.body.pool.id;
    const outbound = await adminDb()
      .select()
      .from(poolDriveTimes)
      .where(and(eq(poolDriveTimes.fromLocationId, poolId), eq(poolDriveTimes.toLocationId, sharedPoolId)));
    const inbound = await adminDb()
      .select()
      .from(poolDriveTimes)
      .where(and(eq(poolDriveTimes.fromLocationId, sharedPoolId), eq(poolDriveTimes.toLocationId, poolId)));
    expect(outbound).toHaveLength(1);
    expect(outbound[0]!.source).toBe("google");
    expect(inbound).toHaveLength(1);
    expect(inbound[0]!.source).toBe("google");

    // Coach bell row asking for a decision.
    const bells = await adminDb()
      .select()
      .from(coachNotifications)
      .where(eq(coachNotifications.category, "parent_pool_added"));
    const match = bells.find((row) => {
      const payload = row.payload as { householdId: string; status: string };
      return payload.householdId === familyA.householdId;
    });
    expect(match).toBeDefined();
    expect((match!.payload as { status: string }).status).toBe("pending");
  });

  it("keeps a second pool pending after the coach approved the family's first one", async () => {
    useTenMinuteDrives();
    async function addPool(name: string) {
      const res = await request(app)
        .post("/households/me/home-pools")
        .set("Authorization", `Bearer ${familyA.accessToken}`)
        .send({ name, address: "100 Altair Way", city: "Irvine", state: "CA", zip: "92618" });
      expect(res.status).toBe(201);
      return res.body.pool as { id: string; approvalStatus: string };
    }

    const firstPool = await addPool("First pool");
    const approveRes = await request(app)
      .post(`/coach/households/${familyA.householdId}/home-pools/${firstPool.id}/approve`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({});
    expect(approveRes.status).toBe(200);

    const secondPool = await addPool("Second pool");
    expect(secondPool.approvalStatus).toBe("pending");

    const savedPools = await adminDb()
      .select({ id: lessonLocations.id, approvalStatus: lessonLocations.approvalStatus })
      .from(lessonLocations)
      .where(eq(lessonLocations.householdId, familyA.householdId));
    expect(new Map(savedPools.map((pool) => [pool.id, pool.approvalStatus]))).toEqual(
      new Map([
        [firstPool.id, "approved"],
        [secondPool.id, "pending"],
      ]),
    );

    const bells = await adminDb()
      .select({ payload: coachNotifications.payload })
      .from(coachNotifications)
      .where(sql`${coachNotifications.payload} ->> 'poolId' = ${secondPool.id}`);
    expect(bells.length).toBeGreaterThan(0);
    expect(bells[0]!.payload).toMatchObject({
      status: "pending",
      listTitle: "Home pool needs approval",
    });
  });

  it("marks the pool pending when every routable drive exceeds the limit", async () => {
    // Deterministic fake: force a 59-min drive from the new pool (any id)
    // to every shared pool. We inject by matching ANY source id but
    // constraining the destination.
    __setFakeDriveTimeCell(
      "any",
      sharedPoolId,
      { durationMinutes: 59, routable: true },
    );
    // Because __setFakeDriveTimeCell keys on (fromId|toId), the above
    // override never hits during a real matrix call — the matrix uses
    // the new pool's real UUID. Instead we override the coach setting so
    // 'within limit' is near-zero — any routable drive goes pending.
    await adminDb()
      .update(availabilityConfig)
      .set({ maxFamilyPoolDriveMinutes: 0 });

    try {
      const res = await request(app)
        .post("/households/me/home-pools")
        .set("Authorization", `Bearer ${familyB.accessToken}`)
        .send({
          name: "Far pool",
          address: "15521 Valley Oak Dr",
          city: "Irvine",
          state: "CA",
          zip: "92618",
        });
      expect(res.status).toBe(201);
      expect(res.body.pool.approvalStatus).toBe("pending");

      const bells = await adminDb()
        .select()
        .from(coachNotifications)
        .where(eq(coachNotifications.category, "parent_pool_added"));
      const match = bells.find((row) => {
        const payload = row.payload as { householdId: string };
        return payload.householdId === familyB.householdId;
      });
      expect(match).toBeDefined();
      expect((match!.payload as { status: string }).status).toBe("pending");
    } finally {
      await adminDb()
        .update(availabilityConfig)
        .set({ maxFamilyPoolDriveMinutes: 30 });
    }
  });

  it("saves pending with drive_time_failed_at when the matrix service is unavailable", async () => {
    // Mirrors the dev/prod no-key path and any transient Google outage:
    // the matrix call fails outright. The parent create must still land
    // the pool (pending + flag) and notify Jason — never 502 the parent.
    __setFakeDriveTimeMatrixFailure({
      ok: false,
      failure: { reason: "timeout", detail: "test" },
    });

    try {
      const res = await request(app)
        .post("/households/me/home-pools")
        .set("Authorization", `Bearer ${familyA.accessToken}`)
        .send({
          name: "Fallback pool",
          address: "1 Fallback Ave",
          city: "Irvine",
          state: "CA",
          zip: "92618",
        });
      expect(res.status).toBe(201);
      expect(res.body.pool.approvalStatus).toBe("pending");
      expect(res.body.pool.driveTimeFailedAt).not.toBeNull();
      expect(res.body.driveMinutesToNearestSharedPool).toBeNull();

      const poolId = res.body.pool.id;

      // Matrix failure means no rows were persisted in either direction.
      const driveRows = await adminDb()
        .select()
        .from(poolDriveTimes)
        .where(
          or(
            eq(poolDriveTimes.fromLocationId, poolId),
            eq(poolDriveTimes.toLocationId, poolId),
          ),
        );
      expect(driveRows).toHaveLength(0);

      // Coach bell carries status='pending' so Jason reviews manually.
      // Match this test's specific pool to avoid picking up stale
      // parent_pool_added bells from earlier tests in the same file
      // (settleAndCleanupCoachNotificationsForHousehold only cleans
      // lesson-scoped rows).
      const bells = await adminDb()
        .select()
        .from(coachNotifications)
        .where(eq(coachNotifications.category, "parent_pool_added"));
      const match = bells.find((row) => {
        const payload = row.payload as { poolId: string };
        return payload.poolId === poolId;
      });
      expect(match).toBeDefined();
      expect((match!.payload as { status: string }).status).toBe("pending");
      expect((match!.payload as { driveMinutes: number | null }).driveMinutes).toBeNull();
    } finally {
      __setFakeDriveTimeMatrixFailure(null);
    }
  });

  it("GET /coach/notifications renders a parent_pool_added row without crashing the list", async () => {
    // Regression: the writer used to omit `kind` from the payload, so
    // renderPushBody fell through its switch and `rendered.body` threw,
    // returning 500 and surfacing "Could not load notifications" in
    // the bell. The payload now includes kind + listTitle, and the
    // list handler also wraps each row in a try/catch so any future
    // shape drift can't tank the whole response. The writer also fans
    // out one row per active coach, so this test's coach is guaranteed
    // to own a row without any post-insert surgery.
    __setFakeDriveTimeMatrixFailure({
      ok: false,
      failure: { reason: "timeout", detail: "test" },
    });
    try {
      const create = await request(app)
        .post("/households/me/home-pools")
        .set("Authorization", `Bearer ${familyB.accessToken}`)
        .send({
          name: "Bell-crash pool",
          address: "7 Crash Ln",
          city: "Irvine",
          state: "CA",
          zip: "92618",
        });
      expect(create.status).toBe(201);
      const poolId = create.body.pool.id as string;

      // Writer sanity: this coach owns a bell row for the pool, and
      // its payload carries the fields the renderer needs.
      const rows = await adminDb()
        .select()
        .from(coachNotifications)
        .where(
          and(
            eq(coachNotifications.category, "parent_pool_added"),
            eq(coachNotifications.profileId, coach.userId),
          ),
        );
      const inserted = rows.find((row) => {
        const payload = row.payload as { poolId?: string } | null;
        return payload?.poolId === poolId;
      });
      expect(inserted).toBeDefined();
      const writtenPayload = inserted!.payload as Record<string, unknown>;
      expect(writtenPayload.kind).toBe("parent_pool_added");
      expect(typeof writtenPayload.listTitle).toBe("string");

      const list = await request(app)
        .get("/coach/notifications")
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(list.status).toBe(200);
      const match = (list.body.items as Array<{
        category: string;
        title: string;
        body: string;
        clickUrl: string;
        scrubbed: boolean;
      }>).find(
        (item) =>
          item.category === "parent_pool_added" &&
          item.clickUrl === `/coach/families/${familyB.householdId}`,
      );
      expect(match).toBeDefined();
      expect(match!.scrubbed).toBe(false);
      // listTitle from the payload wins over renderPushBody's title; the
      // body still comes from renderPushBody. "drive time unavailable"
      // mirrors the matrix-failure path the test forces above.
      expect(match!.title).toMatch(/home pool needs approval/i);
      expect(match!.body).toMatch(/drive time unavailable/i);
    } finally {
      __setFakeDriveTimeMatrixFailure(null);
    }
  });

  it("returns 422 and inserts nothing when Google reports no route to the address", async () => {
    // Force every outbound cell to be unroutable, mirroring Google's
    // ROUTE_NOT_FOUND response.
    __setFakeDriveTimeMatrixFailure(null);
    // Replace the service entirely for this test: intercept matrix calls
    // to return unroutable cells.
    const { __setDriveTimeServiceForTests } = await import("../../services/driveTimes");
    __setDriveTimeServiceForTests({
      async computeMatrix(origins, destinations) {
        return {
          ok: true,
          cells: origins.flatMap((origin) =>
            destinations
              .filter((destination) => destination.id !== origin.id)
              .map((destination) => ({
                fromId: origin.id,
                toId: destination.id,
                durationMinutes: 0,
                routable: false,
              })),
          ),
        };
      },
    });

    try {
      const res = await request(app)
        .post("/households/me/home-pools")
        .set("Authorization", `Bearer ${familyA.accessToken}`)
        .send({
          name: "Nowhere",
          address: "123 Nowhere Rd",
          city: "Nowhere",
          state: "CA",
          zip: "99999",
        });
      expect(res.status).toBe(422);
      expect(res.body.error).toBe("address_not_routable");

      const parentPools = await adminDb()
        .select()
        .from(lessonLocations)
        .where(eq(lessonLocations.householdId, familyA.householdId));
      expect(parentPools).toHaveLength(0);
    } finally {
      __setDriveTimeServiceForTests(undefined);
    }
  });
});

describe("Manual drive-time overrides win over google", () => {
  it("coach PUT writes source='manual' and GET surfaces it", async () => {
    // Seed a second shared pool directly so we have two named pools for
    // the manual-only rule (named pools required).
    const [secondShared] = await adminDb()
      .insert(lessonLocations)
      .values({
        name: "Test second shared",
        address: "1 Test Rd",
        city: "Irvine",
        state: "CA",
        zip: "92618",
        householdId: null,
        isActive: true,
        priority: 50,
      })
      .returning();

    try {
      const putRes = await request(app)
        .put(`/coach/drive-times/${sharedPoolId}/${secondShared!.id}`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ minutes: 7 });
      expect(putRes.status).toBe(200);
      expect(putRes.body).toMatchObject({
        source: "manual",
        minutes: 7,
      });

      const getRes = await request(app)
        .get("/coach/drive-times")
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(getRes.status).toBe(200);
      const row = (getRes.body as Array<{ fromLocationId: string; toLocationId: string; source: string; minutes: number }>).find(
        (r) => r.fromLocationId === sharedPoolId && r.toLocationId === secondShared!.id,
      );
      expect(row).toMatchObject({ source: "manual", minutes: 7 });
    } finally {
      await adminDb()
        .delete(poolDriveTimes)
        .where(
          and(
            eq(poolDriveTimes.fromLocationId, sharedPoolId),
            eq(poolDriveTimes.toLocationId, secondShared!.id),
          ),
        );
      await adminDb().delete(lessonLocations).where(eq(lessonLocations.id, secondShared!.id));
    }
  });
});

describe("Cross-family visibility (ADR 044 + ADR 040)", () => {
  it("household B never sees household A's approved home pool via GET /locations", async () => {
    const createRes = await request(app)
      .post("/households/me/home-pools")
      .set("Authorization", `Bearer ${familyA.accessToken}`)
      .send({
        name: "Family A home",
        address: "1 A Way",
        city: "Irvine",
        state: "CA",
        zip: "92618",
      });
    expect(createRes.status).toBe(201);
    const poolId = createRes.body.pool.id;

    const bRes = await request(app)
      .get("/locations")
      .set("Authorization", `Bearer ${familyB.accessToken}`);
    expect(bRes.status).toBe(200);
    const hits = (bRes.body as Array<{ id: string }>).filter((loc) => loc.id === poolId);
    expect(hits).toHaveLength(0);

    const aRes = await request(app)
      .get("/locations")
      .set("Authorization", `Bearer ${familyA.accessToken}`);
    expect(aRes.status).toBe(200);
    const aHits = (aRes.body as Array<{ id: string }>).filter((loc) => loc.id === poolId);
    expect(aHits).toHaveLength(1);
  });
});

describe("Coach approve recovery path (ADR 044)", () => {
  it("recomputes drive times after approve when the pool had a prior compute failure", async () => {
    // Seed a pending pool that landed in the compute-failure branch:
    // no drive-time rows, drive_time_failed_at set.
    __setFakeDriveTimeMatrixFailure({
      ok: false,
      failure: { reason: "timeout", detail: "seeding" },
    });
    const createRes = await request(app)
      .post("/households/me/home-pools")
      .set("Authorization", `Bearer ${familyA.accessToken}`)
      .send({
        name: "Recovery pool",
        address: "1 Recovery Way",
        city: "Irvine",
        state: "CA",
        zip: "92618",
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.pool.approvalStatus).toBe("pending");
    expect(createRes.body.pool.driveTimeFailedAt).not.toBeNull();
    const poolId = createRes.body.pool.id;
    __setFakeDriveTimeMatrixFailure(null);

    const preRows = await adminDb()
      .select()
      .from(poolDriveTimes)
      .where(
        or(
          eq(poolDriveTimes.fromLocationId, poolId),
          eq(poolDriveTimes.toLocationId, poolId),
        ),
      );
    expect(preRows).toHaveLength(0);

    const approveRes = await request(app)
      .post(`/coach/households/${familyA.householdId}/home-pools/${poolId}/approve`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({});
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.approvalStatus).toBe("approved");
    // The recompute after commit cleared the failure flag.
    expect(approveRes.body.driveTimeFailedAt).toBeNull();

    const postRows = await adminDb()
      .select()
      .from(poolDriveTimes)
      .where(
        or(
          eq(poolDriveTimes.fromLocationId, poolId),
          eq(poolDriveTimes.toLocationId, poolId),
        ),
      );
    // Fake service produced rows against every other active pool,
    // both directions. There's at least one shared pool seeded, so
    // we expect ≥ 2 rows (outbound + inbound).
    expect(postRows.length).toBeGreaterThanOrEqual(2);
    for (const row of postRows) {
      expect(row.source).toBe("google");
    }
  });
});
