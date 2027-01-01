// Parent edit + delete for /households/me/home-pools/:poolId (ADR 044).
//
// Covers the rules the parent /account/pools page relies on:
//   - Rename-only PATCH is always allowed, no Google call.
//   - Address change → always pending + coach bell, however close the new
//     address is; Google unreachable → pending + flag.
//   - Address change blocked by upcoming lessons returns 409
//     home_pool_address_change_blocked with a lessons payload.
//   - PATCH + DELETE for a pool that belongs to a different household
//     return 404 (never 403 — other households learn nothing about
//     another family's pool ids).
//   - DELETE with upcoming lessons returns 409 home_pool_delete_blocked
//     (docs/plans/pool-delete.md).
//   - Successful DELETE on a pool with no referencing lessons hard-
//     deletes the row and its drive-time rows; past-only lessons leave
//     a scrubbed stub. Details live in homePoolDelete.integration.test.
//     This suite pins the audit row and the error-code contract.
//
// The APP_ENV=test fake drive-time service is installed by default;
// tests toggle its matrix failure via __setFakeDriveTimeMatrixFailure.

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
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
  availabilityConfig,
  coachNotifications,
  householdAuditLog,
  lessonEmailOutbox,
  lessonLocations,
  lessonSwimmers,
  lessons,
  profiles,
  swimmers,
} from "../../db/schema";
import { lockHomePoolsForBooking } from "../../lib/homePoolLessons";
import {
  __resetFakeDriveTimeService,
  __setFakeDriveTimeMatrixFailure,
  __setDriveTimeServiceForTests,
} from "../../services/driveTimes";

const app = createApp(pino({ level: "silent" }));

let coach: TestUser;
let familyA: TestUser;
let familyB: TestUser;

async function makeCoach(userId: string): Promise<void> {
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, userId));
}

async function seedPool(user: TestUser, name: string): Promise<string> {
  const res = await request(app)
    .post("/households/me/home-pools")
    .set("Authorization", `Bearer ${user.accessToken}`)
    .send({
      name,
      address: "1 Seed Ave",
      city: "Irvine",
      state: "CA",
      zip: "92618",
    });
  expect(res.status).toBe(201);
  // The seed POST enqueues its own parent_pool_added bell — wipe it so
  // later assertions in the same test can match on bells the PATCH
  // under test actually fires.
  await adminDb()
    .delete(coachNotifications)
    .where(eq(coachNotifications.category, "parent_pool_added"));
  return res.body.pool.id as string;
}

async function seedSwimmer(user: TestUser): Promise<string> {
  const rows = await adminDb()
    .insert(swimmers)
    .values({
      firstName: "PoolEdit",
      lastName: "Kid",
      birthDate: "2016-01-01",
      sex: "female",
      isPublic: false,
      householdId: user.householdId,
    })
    .returning({ id: swimmers.id });
  return rows[0]!.id;
}

async function seedUpcomingLesson(
  user: TestUser,
  swimmerId: string,
  poolId: string,
): Promise<string> {
  // Far-future start so the handler's `lessons.startsAt >= now()` check
  // always picks this up regardless of wall clock skew during the run.
  const future = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  const [lesson] = await adminDb()
    .insert(lessons)
    .values({
      householdId: user.householdId,
      locationId: poolId,
      startsAt: future,
      durationMinutes: 30,
      type: "private",
      status: "approved",
      requestedBy: user.userId,
      approvedAt: new Date(),
      approvedBy: null,
    })
    .returning({ id: lessons.id });
  await adminDb().insert(lessonSwimmers).values({
    lessonId: lesson!.id,
    swimmerId,
  });
  return lesson!.id;
}

async function cleanupLessonsForHousehold(user: TestUser): Promise<void> {
  const rows = await adminDb()
    .select({ id: lessons.id })
    .from(lessons)
    .where(eq(lessons.householdId, user.householdId));
  const ids = rows.map((row) => row.id);
  if (ids.length > 0) {
    await adminDb().delete(lessonSwimmers).where(inArray(lessonSwimmers.lessonId, ids));
    await adminDb().delete(lessons).where(inArray(lessons.id, ids));
  }
  await adminDb().delete(swimmers).where(eq(swimmers.householdId, user.householdId));
}

beforeAll(async () => {
  coach = await createTestUser("parent-pool-edit-coach");
  familyA = await createTestUser("parent-pool-edit-a");
  familyB = await createTestUser("parent-pool-edit-b");
  await makeCoach(coach.userId);
  await adminDb()
    .update(availabilityConfig)
    .set({ maxFamilyPoolDriveMinutes: 30, driveTimeBufferMinutes: 10 });
});

afterEach(async () => {
  __setDriveTimeServiceForTests(undefined);
  __resetFakeDriveTimeService();
  await cleanupLessonsForHousehold(familyA);
  await cleanupLessonsForHousehold(familyB);
  await adminDb()
    .delete(lessonLocations)
    .where(inArray(lessonLocations.householdId, [familyA.householdId, familyB.householdId]));
  await settleAndCleanupCoachNotificationsForHousehold(familyA.householdId);
  await settleAndCleanupCoachNotificationsForHousehold(familyB.householdId);
  // parent_pool_added bells don't carry a lesson_id, so the cleanup
  // above misses them — delete by category to keep tests isolated.
  await adminDb()
    .delete(coachNotifications)
    .where(eq(coachNotifications.category, "parent_pool_added"));
  // Rejecting a pool queues an email to the family.
  await adminDb()
    .delete(lessonEmailOutbox)
    .where(inArray(lessonEmailOutbox.householdId, [familyA.householdId, familyB.householdId]));
  await adminDb()
    .delete(householdAuditLog)
    .where(
      and(
        inArray(householdAuditLog.householdId, [familyA.householdId, familyB.householdId]),
        inArray(householdAuditLog.action, [
          "parent_home_pool_requested",
          "parent_home_pool_updated",
          "parent_home_pool_hidden",
          "parent_home_pool_deleted",
          "parent_home_pool_rejected",
        ]),
      ),
    );
});

afterAll(async () => {
  await cleanupLessonsForHousehold(familyA);
  await cleanupLessonsForHousehold(familyB);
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

describe("Parent PATCH /households/me/home-pools/:poolId — rename only", () => {
  it("renames without touching address, approval, or drive-time rows", async () => {
    const poolId = await seedPool(familyA, "Original name");
    const before = await adminDb()
      .select()
      .from(lessonLocations)
      .where(eq(lessonLocations.id, poolId));
    const originalApproval = before[0]!.approvalStatus;

    const res = await request(app)
      .patch(`/households/me/home-pools/${poolId}`)
      .set("Authorization", `Bearer ${familyA.accessToken}`)
      .send({ name: "Renamed pool" });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("Renamed pool");
    expect(res.body.approvalStatus).toBe(originalApproval);

    const after = await adminDb()
      .select()
      .from(lessonLocations)
      .where(eq(lessonLocations.id, poolId));
    expect(after[0]!.address).toBe(before[0]!.address);
    expect(after[0]!.approvalStatus).toBe(originalApproval);
  });
});

describe("Parent PATCH /households/me/home-pools/:poolId — address change", () => {
  it.each(["approved", "pending", "rejected"] as const)(
    "sends an %s pool back to the coach even when the new address is nearby",
    async (before) => {
      const poolId = await seedPool(familyA, "Moving pool");
      await adminDb()
        .update(lessonLocations)
        .set({ approvalStatus: before })
        .where(eq(lessonLocations.id, poolId));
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
      const res = await request(app)
        .patch(`/households/me/home-pools/${poolId}`)
        .set("Authorization", `Bearer ${familyA.accessToken}`)
        .send({ address: "99 New St", city: "Irvine", state: "CA", zip: "92618" });
      expect(res.status).toBe(200);
      expect(res.body.address).toBe("99 New St");
      expect(res.body.approvalStatus).toBe("pending");
      expect(res.body.driveTimeFailedAt).toBeNull();

      const rows = await adminDb()
        .select()
        .from(lessonLocations)
        .where(eq(lessonLocations.id, poolId));
      expect(rows[0]!.approvalReason).toBeNull();
      expect(rows[0]!.driveTimeFailedAt).toBeNull();

      const bells = await adminDb()
        .select({ payload: coachNotifications.payload })
        .from(coachNotifications)
        .where(eq(coachNotifications.category, "parent_pool_added"));
      expect(bells.map((bell) => (bell.payload as { poolId: string }).poolId)).toContain(poolId);
    },
  );

  it("blocks the change when a lesson is booked during the drive-time check", async () => {
    const poolId = await seedPool(familyA, "Booked meanwhile");
    const swimmerId = await seedSwimmer(familyA);
    let hasBooked = false;
    __setDriveTimeServiceForTests({
      async computeMatrix(origins, destinations) {
        if (!hasBooked) {
          hasBooked = true;
          await seedUpcomingLesson(familyA, swimmerId, poolId);
        }
        return {
          ok: true,
          cells: origins.flatMap((origin) =>
            destinations.map((destination) => ({
              fromId: origin.id,
              toId: destination.id,
              durationMinutes: 10,
              routable: true,
            })),
          ),
        };
      },
    });

    const res = await request(app)
      .patch(`/households/me/home-pools/${poolId}`)
      .set("Authorization", `Bearer ${familyA.accessToken}`)
      .send({ address: "99 New St" });
    expect(hasBooked).toBe(true);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("home_pool_address_change_blocked");
    expect(res.body.lessons).toHaveLength(1);

    const rows = await adminDb()
      .select({ address: lessonLocations.address })
      .from(lessonLocations)
      .where(eq(lessonLocations.id, poolId));
    expect(rows[0]!.address).toBe("1 Seed Ave");
  });

  it("goes pending with the drive-time failure flag when Google is unreachable", async () => {
    const poolId = await seedPool(familyA, "Moves far");
    __setFakeDriveTimeMatrixFailure({
      ok: false,
      failure: { reason: "timeout", detail: "test" },
    });

    try {
      const res = await request(app)
        .patch(`/households/me/home-pools/${poolId}`)
        .set("Authorization", `Bearer ${familyA.accessToken}`)
        .send({ address: "100 Unreachable Rd", city: "Irvine", state: "CA", zip: "92618" });
      expect(res.status).toBe(200);
      expect(res.body.approvalStatus).toBe("pending");
      expect(res.body.driveTimeFailedAt).not.toBeNull();

      const rows = await adminDb()
        .select()
        .from(lessonLocations)
        .where(eq(lessonLocations.id, poolId));
      expect(rows[0]!.driveTimeFailedReason).not.toBeNull();

      // Coach bell fires with status='pending' so Jason reviews it even
      // though the parent's action looked successful.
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
    } finally {
      __setFakeDriveTimeMatrixFailure(null);
    }
  });

  it("returns 409 home_pool_address_change_blocked when upcoming lessons still reference the pool", async () => {
    const poolId = await seedPool(familyA, "Has lessons");
    const swimmerId = await seedSwimmer(familyA);
    await seedUpcomingLesson(familyA, swimmerId, poolId);

    const res = await request(app)
      .patch(`/households/me/home-pools/${poolId}`)
      .set("Authorization", `Bearer ${familyA.accessToken}`)
      .send({ address: "77 Other St", city: "Irvine", state: "CA", zip: "92618" });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("home_pool_address_change_blocked");
    expect(Array.isArray(res.body.lessons)).toBe(true);
    expect(res.body.lessons.length).toBeGreaterThan(0);
    expect(res.body.lessons[0].swimmerFirstNames).toContain("PoolEdit");

    // The pool was NOT modified.
    const rows = await adminDb()
      .select()
      .from(lessonLocations)
      .where(eq(lessonLocations.id, poolId));
    expect(rows[0]!.address).toBe("1 Seed Ave");
  });

  it("still allows a rename when upcoming lessons exist (only address changes are blocked)", async () => {
    const poolId = await seedPool(familyA, "Has lessons rename");
    const swimmerId = await seedSwimmer(familyA);
    await seedUpcomingLesson(familyA, swimmerId, poolId);

    const res = await request(app)
      .patch(`/households/me/home-pools/${poolId}`)
      .set("Authorization", `Bearer ${familyA.accessToken}`)
      .send({ name: "Renamed anyway" });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("Renamed anyway");
  });

  it("returns 404 when editing another household's pool", async () => {
    const poolId = await seedPool(familyA, "A's pool");

    const res = await request(app)
      .patch(`/households/me/home-pools/${poolId}`)
      .set("Authorization", `Bearer ${familyB.accessToken}`)
      .send({ name: "B's attempt" });
    expect(res.status).toBe(404);
  });

  it("writes a parent_home_pool_updated audit row listing which fields changed, never the address values", async () => {
    const poolId = await seedPool(familyA, "Audited edit");
    await request(app)
      .patch(`/households/me/home-pools/${poolId}`)
      .set("Authorization", `Bearer ${familyA.accessToken}`)
      .send({ address: "5 Audit Ln", city: "Irvine", state: "CA", zip: "92618" });

    const audits = await adminDb()
      .select()
      .from(householdAuditLog)
      .where(
        and(
          eq(householdAuditLog.householdId, familyA.householdId),
          eq(householdAuditLog.action, "parent_home_pool_updated"),
        ),
      );
    const match = audits.find((row) => {
      const payload = row.payload as { poolId: string; fieldsChanged?: string[] };
      return payload.poolId === poolId && (payload.fieldsChanged ?? []).includes("address");
    });
    expect(match).toBeDefined();
    const payload = match!.payload as Record<string, unknown>;
    // Address values must never land in the audit payload (ADR 044
    // privacy rule: the audit log carries metadata, not PII).
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain("5 Audit Ln");
    expect(serialized).not.toContain("Irvine");
    expect(serialized).not.toContain("92618");
  });

  it("writes a name-only audit row with fieldsChanged=['name'] and no address values", async () => {
    const poolId = await seedPool(familyA, "Original audit name");
    await request(app)
      .patch(`/households/me/home-pools/${poolId}`)
      .set("Authorization", `Bearer ${familyA.accessToken}`)
      .send({ name: "Renamed", address: "1 Seed Ave", city: "Irvine", state: "CA", zip: "92618" });

    const audits = await adminDb()
      .select()
      .from(householdAuditLog)
      .where(
        and(
          eq(householdAuditLog.householdId, familyA.householdId),
          eq(householdAuditLog.action, "parent_home_pool_updated"),
        ),
      );
    const match = audits.find((row) => {
      const payload = row.payload as { poolId: string };
      return payload.poolId === poolId;
    });
    expect(match).toBeDefined();
    const payload = match!.payload as { fieldsChanged: string[] };
    expect(payload.fieldsChanged).toEqual(["name"]);
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain("1 Seed Ave");
    expect(serialized).not.toContain("Irvine");
  });
});

describe("Deleting a pool while a lesson is being booked there", () => {
  it("lets the booking finish and blocks the delete", async () => {
    const poolId = await seedPool(familyA, "Busy pool");
    const swimmerId = await seedSwimmer(familyA);
    let deleteRequest: Promise<request.Response> | undefined;

    // Stands in for a booking that has started but not committed yet.
    await adminDb().transaction(async (tx) => {
      await lockHomePoolsForBooking(tx, familyA.householdId);
      deleteRequest = request(app)
        .delete(`/households/me/home-pools/${poolId}`)
        .set("Authorization", `Bearer ${familyA.accessToken}`)
        .then((response) => response);
      const settledEarly = await Promise.race([
        deleteRequest.then(() => true),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1000)),
      ]);
      expect(settledEarly).toBe(false);
      const [lesson] = await tx
        .insert(lessons)
        .values({
          householdId: familyA.householdId,
          locationId: poolId,
          startsAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
          durationMinutes: 30,
          type: "private",
          status: "pending",
          requestedBy: familyA.userId,
        })
        .returning({ id: lessons.id });
      await tx.insert(lessonSwimmers).values({ lessonId: lesson!.id, swimmerId });
    });

    const res = await deleteRequest!;
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("home_pool_delete_blocked");
    expect(res.body.lessons).toHaveLength(1);
    const rows = await adminDb()
      .select({ isActive: lessonLocations.isActive })
      .from(lessonLocations)
      .where(eq(lessonLocations.id, poolId));
    expect(rows[0]!.isActive).toBe(true);
  });
});

describe("Asking for an unapproved pool as the default", () => {
  const NEW_POOL = {
    name: "New pool",
    address: "2 Seed Ave",
    city: "Irvine",
    state: "CA",
    zip: "92618",
    isDefault: true,
  };

  async function defaultPoolIds(): Promise<string[]> {
    const rows = await adminDb()
      .select({ id: lessonLocations.id })
      .from(lessonLocations)
      .where(
        and(
          eq(lessonLocations.householdId, familyA.householdId),
          eq(lessonLocations.isDefaultHomePool, true),
        ),
      );
    return rows.map((row) => row.id);
  }

  async function seedDefault(approvalStatus: "approved" | "pending"): Promise<string> {
    const poolId = await seedPool(familyA, "Current default");
    await adminDb()
      .update(lessonLocations)
      .set({ approvalStatus, isDefaultHomePool: true })
      .where(eq(lessonLocations.id, poolId));
    return poolId;
  }

  function addNewPool() {
    return request(app)
      .post("/households/me/home-pools")
      .set("Authorization", `Bearer ${familyA.accessToken}`)
      .send(NEW_POOL);
  }

  function editPool(poolId: string, body: object) {
    return request(app)
      .patch(`/households/me/home-pools/${poolId}`)
      .set("Authorization", `Bearer ${familyA.accessToken}`)
      .send(body);
  }

  it("keeps the approved default when a new pool is added as default", async () => {
    const currentId = await seedDefault("approved");
    const res = await addNewPool();
    expect(res.status).toBe(201);
    expect(res.body.pool.isDefaultHomePool).toBe(false);
    expect(await defaultPoolIds()).toEqual([currentId]);
  });

  it.each([
    ["a default-only edit", { isDefault: true }],
    ["an address edit", { isDefault: true, address: "3 Seed Ave" }],
  ])("keeps the approved default on %s of a pending pool", async (_label, body) => {
    const currentId = await seedDefault("approved");
    const pendingId = await seedPool(familyA, "Pending pool");
    const res = await editPool(pendingId, body);
    expect(res.status).toBe(200);
    expect(res.body.isDefaultHomePool).toBe(false);
    expect(await defaultPoolIds()).toEqual([currentId]);

    const auditRows = await adminDb()
      .select({ payload: householdAuditLog.payload })
      .from(householdAuditLog)
      .where(
        and(
          eq(householdAuditLog.householdId, familyA.householdId),
          eq(householdAuditLog.action, "parent_home_pool_updated"),
        ),
      );
    const { fieldsChanged } = auditRows[0]!.payload as { fieldsChanged: string[] };
    expect(fieldsChanged).not.toContain("isDefault");
  });

  it("lets the family switch once the new pool is approved", async () => {
    await seedDefault("approved");
    const newPoolId = (await addNewPool()).body.pool.id as string;
    await adminDb()
      .update(lessonLocations)
      .set({ approvalStatus: "approved" })
      .where(eq(lessonLocations.id, newPoolId));
    const res = await editPool(newPoolId, { isDefault: true });
    expect(res.status).toBe(200);
    expect(await defaultPoolIds()).toEqual([newPoolId]);
  });

  it("keeps the approved default when the coach rejects the new pool", async () => {
    const currentId = await seedDefault("approved");
    const newPoolId = (await addNewPool()).body.pool.id as string;
    const res = await request(app)
      .post(`/coach/households/${familyA.householdId}/home-pools/${newPoolId}/reject`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.approvalStatus).toBe("rejected");
    expect(await defaultPoolIds()).toEqual([currentId]);
  });

  function coachEditPool(poolId: string, body: object) {
    return request(app)
      .patch(`/coach/households/${familyA.householdId}/home-pools/${poolId}`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send(body);
  }

  it.each(["pending", "rejected"] as const)(
    "keeps the approved default when the coach edits a %s pool",
    async (approvalStatus) => {
      const currentId = await seedDefault("approved");
      const otherId = await seedPool(familyA, "Other pool");
      await adminDb()
        .update(lessonLocations)
        .set({ approvalStatus })
        .where(eq(lessonLocations.id, otherId));

      const defaultOnly = await coachEditPool(otherId, { isDefault: true });
      expect(defaultOnly.status).toBe(200);
      const withName = await coachEditPool(otherId, { isDefault: true, name: "Renamed" });
      expect(withName.status).toBe(200);
      expect(withName.body).toMatchObject({ name: "Renamed", isDefaultHomePool: false });
      expect(await defaultPoolIds()).toEqual([currentId]);
    },
  );

  it("lets the coach switch the default to another approved pool", async () => {
    await seedDefault("approved");
    const otherId = await seedPool(familyA, "Other pool");
    await adminDb()
      .update(lessonLocations)
      .set({ approvalStatus: "approved" })
      .where(eq(lessonLocations.id, otherId));
    const res = await coachEditPool(otherId, { isDefault: true });
    expect(res.status).toBe(200);
    expect(await defaultPoolIds()).toEqual([otherId]);
  });

  it("replaces a default that isn't approved either", async () => {
    await seedDefault("pending");
    const res = await addNewPool();
    expect(res.status).toBe(201);
    expect(res.body.pool.isDefaultHomePool).toBe(true);
    expect(await defaultPoolIds()).toEqual([res.body.pool.id]);
  });
});

describe("Parent DELETE /households/me/home-pools/:poolId", () => {
  it("hard-deletes a pool with no lessons and writes a parent_home_pool_deleted audit row", async () => {
    const poolId = await seedPool(familyA, "Delete me");

    const res = await request(app)
      .delete(`/households/me/home-pools/${poolId}`)
      .set("Authorization", `Bearer ${familyA.accessToken}`);
    expect(res.status).toBe(204);

    const rows = await adminDb()
      .select()
      .from(lessonLocations)
      .where(eq(lessonLocations.id, poolId));
    expect(rows).toHaveLength(0);

    const audits = await adminDb()
      .select()
      .from(householdAuditLog)
      .where(
        and(
          eq(householdAuditLog.householdId, familyA.householdId),
          eq(householdAuditLog.action, "parent_home_pool_deleted"),
        ),
      );
    const match = audits.find((row) => {
      const payload = row.payload as { poolId: string };
      return payload.poolId === poolId;
    });
    expect(match).toBeDefined();
    expect((match!.payload as { mode: string }).mode).toBe("hard");
  });

  it("returns 409 home_pool_delete_blocked with lesson details when upcoming lessons exist", async () => {
    const poolId = await seedPool(familyA, "Blocked delete");
    const swimmerId = await seedSwimmer(familyA);
    await seedUpcomingLesson(familyA, swimmerId, poolId);

    const res = await request(app)
      .delete(`/households/me/home-pools/${poolId}`)
      .set("Authorization", `Bearer ${familyA.accessToken}`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("home_pool_delete_blocked");
    expect(Array.isArray(res.body.lessons)).toBe(true);
    expect(res.body.lessons[0].swimmerFirstNames).toContain("PoolEdit");

    const rows = await adminDb()
      .select()
      .from(lessonLocations)
      .where(eq(lessonLocations.id, poolId));
    expect(rows[0]!.isActive).toBe(true);
  });

  it("returns 404 when deleting another household's pool", async () => {
    const poolId = await seedPool(familyA, "A's delete pool");

    const res = await request(app)
      .delete(`/households/me/home-pools/${poolId}`)
      .set("Authorization", `Bearer ${familyB.accessToken}`);
    expect(res.status).toBe(404);

    // Pool remains active for family A.
    const rows = await adminDb()
      .select()
      .from(lessonLocations)
      .where(eq(lessonLocations.id, poolId));
    expect(rows[0]!.isActive).toBe(true);
  });
});

describe("GET /coach/pool-roster", () => {
  it("includes approved home pools (not pending/rejected) and the shared pools", async () => {
    const approvedPoolId = await seedPool(familyA, "Will approve");
    await adminDb()
      .update(lessonLocations)
      .set({ approvalStatus: "approved" })
      .where(eq(lessonLocations.id, approvedPoolId));

    const pendingPoolId = await seedPool(familyB, "Stays pending");
    await adminDb()
      .update(lessonLocations)
      .set({ approvalStatus: "pending" })
      .where(eq(lessonLocations.id, pendingPoolId));

    const res = await request(app)
      .get("/coach/pool-roster")
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(200);
    const ids = (res.body as Array<{ id: string }>).map((row) => row.id);
    expect(ids).toContain(approvedPoolId);
    expect(ids).not.toContain(pendingPoolId);

    const sharedRows = await adminDb()
      .select({ id: lessonLocations.id })
      .from(lessonLocations)
      .where(and(isNull(lessonLocations.householdId), eq(lessonLocations.isActive, true)));
    for (const shared of sharedRows) {
      expect(ids).toContain(shared.id);
    }
  });
});
