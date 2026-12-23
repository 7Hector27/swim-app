// Integration tests for the new home-pool delete flow
// (docs/plans/pool-delete.md).
//
// Parent DELETE /households/me/home-pools/:poolId:
//   1. No referencing lessons → 204, row + drive-time rows gone.
//   2. Past-only lessons → 204, stub row (address scrubbed, deleted_at
//      set, is_active=false, name preserved), drive-time rows gone,
//      matching parent_pool_added bells marked read.
//   3. Upcoming lessons → 409 home_pool_delete_blocked, row untouched.
//   4. Parent tries another household's pool id → 404.
//
// Coach POST /coach/households/:id/home-pools/:poolId/delete:
//   5. No lessons → 204, row gone, 'removed' email enqueued, bell swept.
//   6. Past-only → 204, stub, coach_home_pool_deleted audit.
//   7. Upcoming → 409 home_pool_delete_blocked, row untouched, no email.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  type TestUser,
} from "./helpers";
import {
  coachNotifications,
  households,
  householdAuditLog,
  lessonEmailOutbox,
  lessonLocations,
  lessonSwimmers,
  lessons,
  poolDriveTimes,
  profiles,
  swimmers,
} from "../../db/schema";

const app = createApp(pino({ level: "silent" }));

let coach: TestUser;
let familyA: TestUser;
let familyB: TestUser;
let swimmerA: string;
let sharedPoolId: string;

async function makeCoach(userId: string): Promise<void> {
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, userId));
}

async function insertHomePool(opts: {
  householdId: string;
  name: string;
  address?: string;
  city?: string;
}): Promise<string> {
  const rows = await adminDb()
    .insert(lessonLocations)
    .values({
      name: opts.name,
      address: opts.address ?? "100 Example Way",
      city: opts.city ?? "Irvine",
      state: "CA",
      zip: "92618",
      householdId: opts.householdId,
      isActive: true,
      priority: 999,
      isDefaultHomePool: false,
    })
    .returning({ id: lessonLocations.id });
  return rows[0]!.id;
}

async function insertDriveTime(from: string, to: string, minutes: number): Promise<void> {
  await adminDb()
    .insert(poolDriveTimes)
    .values({
      fromLocationId: from,
      toLocationId: to,
      minutes,
      source: "google",
    })
    .onConflictDoNothing();
}

async function insertLessonAt(
  poolId: string,
  householdId: string,
  startsAtMs: number,
  status: "completed" | "approved",
): Promise<string> {
  const lessonRows = await adminDb()
    .insert(lessons)
    .values({
      householdId,
      locationId: poolId,
      startsAt: new Date(startsAtMs),
      durationMinutes: 30,
      type: "private",
      status,
      requestedBy: familyA.userId,
      swimmerCount: 1,
    })
    .returning({ id: lessons.id });
  await adminDb()
    .insert(lessonSwimmers)
    .values({ lessonId: lessonRows[0]!.id, swimmerId: swimmerA });
  return lessonRows[0]!.id;
}

async function insertPendingPoolBell(
  profileId: string,
  poolId: string,
  householdId: string,
): Promise<string> {
  const rows = await adminDb()
    .insert(coachNotifications)
    .values({
      profileId,
      category: "parent_pool_added",
      urgency: "standard",
      payload: {
        kind: "parent_pool_added",
        listTitle: "Home pool needs approval",
        householdId,
        poolId,
        poolName: "Test pool",
        status: "pending",
        driveMinutes: null,
      },
      clickUrl: `/coach/families/${householdId}`,
      tag: `parent-pool-added:${poolId}:${Date.now()}`,
    })
    .returning({ id: coachNotifications.id });
  return rows[0]!.id;
}

beforeAll(async () => {
  coach = await createTestUser("pool-delete-coach");
  familyA = await createTestUser("pool-delete-family-a");
  familyB = await createTestUser("pool-delete-family-b");
  await makeCoach(coach.userId);

  const sharedRows = await adminDb()
    .select({ id: lessonLocations.id })
    .from(lessonLocations)
    .where(and(isNull(lessonLocations.householdId), eq(lessonLocations.isActive, true)))
    .limit(1);
  sharedPoolId = sharedRows[0]!.id;

  const swimmerRows = await adminDb()
    .insert(swimmers)
    .values({
      firstName: "Delete",
      lastName: "Swimmer",
      birthDate: "2015-01-01",
      sex: "female",
      isPublic: false,
      householdId: familyA.householdId,
    })
    .returning({ id: swimmers.id });
  swimmerA = swimmerRows[0]!.id;
});

afterAll(async () => {
  // Any lesson_locations referencing seeded households (including the
  // scrubbed stubs this suite creates) and their outbox / bell rows.
  const householdIds = [familyA.householdId, familyB.householdId];

  const householdPools = await adminDb()
    .select({ id: lessonLocations.id })
    .from(lessonLocations)
    .where(inArray(lessonLocations.householdId, householdIds));
  const poolIds = householdPools.map((row) => row.id);

  const lessonRows = await adminDb()
    .select({ id: lessons.id })
    .from(lessons)
    .where(inArray(lessons.householdId, householdIds));
  const lessonIds = lessonRows.map((row) => row.id);

  if (lessonIds.length > 0) {
    await adminDb().delete(lessonSwimmers).where(inArray(lessonSwimmers.lessonId, lessonIds));
    await adminDb().delete(lessonEmailOutbox).where(inArray(lessonEmailOutbox.lessonId, lessonIds));
    await adminDb().delete(lessons).where(inArray(lessons.id, lessonIds));
  }
  if (poolIds.length > 0) {
    await adminDb().delete(poolDriveTimes).where(inArray(poolDriveTimes.fromLocationId, poolIds));
    await adminDb().delete(poolDriveTimes).where(inArray(poolDriveTimes.toLocationId, poolIds));
    await adminDb().delete(lessonLocations).where(inArray(lessonLocations.id, poolIds));
  }
  await adminDb()
    .delete(lessonEmailOutbox)
    .where(inArray(lessonEmailOutbox.householdId, householdIds));
  await adminDb()
    .delete(coachNotifications)
    .where(
      and(
        eq(coachNotifications.category, "parent_pool_added"),
        inArray(sql`${coachNotifications.payload}->>'householdId'`, householdIds),
      ),
    );
  await adminDb().delete(swimmers).where(eq(swimmers.id, swimmerA));

  await familyA.cleanup();
  await familyB.cleanup();
  await coach.cleanup();
  await closeAdminDb();
});

describe("DELETE /households/me/home-pools/:poolId", () => {
  it("hard-deletes the row and its drive-time rows when no lessons reference the pool", async () => {
    const poolId = await insertHomePool({
      householdId: familyA.householdId,
      name: "No-lesson pool",
    });
    await insertDriveTime(poolId, sharedPoolId, 15);
    await insertDriveTime(sharedPoolId, poolId, 16);

    const res = await request(app)
      .delete(`/households/me/home-pools/${poolId}`)
      .set("Authorization", `Bearer ${familyA.accessToken}`);
    expect(res.status).toBe(204);

    const remaining = await adminDb()
      .select({ id: lessonLocations.id })
      .from(lessonLocations)
      .where(eq(lessonLocations.id, poolId));
    expect(remaining).toHaveLength(0);

    const driveRows = await adminDb()
      .select({ fromId: poolDriveTimes.fromLocationId })
      .from(poolDriveTimes)
      .where(
        sql`${poolDriveTimes.fromLocationId} = ${poolId} OR ${poolDriveTimes.toLocationId} = ${poolId}`,
      );
    expect(driveRows).toHaveLength(0);
  });

  it("converts to a scrubbed stub and clears the matching coach bell when only past lessons remain", async () => {
    const poolId = await insertHomePool({
      householdId: familyA.householdId,
      name: "Past-lesson pool",
      address: "42 Back Lot",
      city: "Irvine",
    });
    // Seed the pool as rejected so the stub assertion proves
    // approvalStatus + approvalReason are reset, not just the
    // address block.
    await adminDb()
      .update(lessonLocations)
      .set({ approvalStatus: "rejected", approvalReason: "too far" })
      .where(eq(lessonLocations.id, poolId));
    await insertDriveTime(poolId, sharedPoolId, 22);
    const pastLessonMs = Date.now() - 1000 * 60 * 60 * 24 * 30;
    await insertLessonAt(poolId, familyA.householdId, pastLessonMs, "completed");

    const bellId = await insertPendingPoolBell(
      coach.userId,
      poolId,
      familyA.householdId,
    );

    const res = await request(app)
      .delete(`/households/me/home-pools/${poolId}`)
      .set("Authorization", `Bearer ${familyA.accessToken}`);
    expect(res.status).toBe(204);

    const rows = await adminDb()
      .select()
      .from(lessonLocations)
      .where(eq(lessonLocations.id, poolId));
    expect(rows).toHaveLength(1);
    const stub = rows[0]!;
    expect(stub.name).toBe("Past-lesson pool");
    expect(stub.address).toBe("");
    expect(stub.city).toBe("");
    expect(stub.state).toBe("");
    expect(stub.zip).toBe("");
    expect(stub.isActive).toBe(false);
    expect(stub.isDefaultHomePool).toBe(false);
    expect(stub.deletedAt).not.toBeNull();
    // The rejected-at-delete-time setup above should land on an
    // approved-reason-null stub after the scrub.
    expect(stub.approvalStatus).toBe("approved");
    expect(stub.approvalReason).toBeNull();
    expect(stub.driveTimeFailedAt).toBeNull();
    expect(stub.driveTimeFailedReason).toBeNull();

    const driveRows = await adminDb()
      .select({ fromId: poolDriveTimes.fromLocationId })
      .from(poolDriveTimes)
      .where(
        sql`${poolDriveTimes.fromLocationId} = ${poolId} OR ${poolDriveTimes.toLocationId} = ${poolId}`,
      );
    expect(driveRows).toHaveLength(0);

    const bellRows = await adminDb()
      .select({ readAt: coachNotifications.readAt })
      .from(coachNotifications)
      .where(eq(coachNotifications.id, bellId));
    expect(bellRows[0]!.readAt).not.toBeNull();
  });

  it("returns 409 home_pool_delete_blocked when an upcoming lesson still references the pool", async () => {
    const poolId = await insertHomePool({
      householdId: familyA.householdId,
      name: "Blocked pool",
    });
    const futureLessonMs = Date.now() + 1000 * 60 * 60 * 24 * 7;
    await insertLessonAt(poolId, familyA.householdId, futureLessonMs, "approved");

    const res = await request(app)
      .delete(`/households/me/home-pools/${poolId}`)
      .set("Authorization", `Bearer ${familyA.accessToken}`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("home_pool_delete_blocked");
    expect(Array.isArray(res.body.lessons)).toBe(true);
    expect(res.body.lessons.length).toBeGreaterThan(0);

    const rows = await adminDb()
      .select({ id: lessonLocations.id, isActive: lessonLocations.isActive })
      .from(lessonLocations)
      .where(eq(lessonLocations.id, poolId));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.isActive).toBe(true);
  });

  it("returns 404 when the caller is not the pool's household", async () => {
    const poolId = await insertHomePool({
      householdId: familyA.householdId,
      name: "Not yours",
    });

    const res = await request(app)
      .delete(`/households/me/home-pools/${poolId}`)
      .set("Authorization", `Bearer ${familyB.accessToken}`);
    expect(res.status).toBe(404);

    const rows = await adminDb()
      .select({ id: lessonLocations.id })
      .from(lessonLocations)
      .where(eq(lessonLocations.id, poolId));
    expect(rows).toHaveLength(1);
  });
});

describe("POST /coach/households/:id/home-pools/:poolId/delete", () => {
  it("hard-deletes the pool, enqueues a removed-pool email, and sweeps the parent_pool_added bell when no lessons reference the pool", async () => {
    const poolId = await insertHomePool({
      householdId: familyA.householdId,
      name: "Coach-nuked pool",
    });
    await insertDriveTime(poolId, sharedPoolId, 18);
    const bellId = await insertPendingPoolBell(
      coach.userId,
      poolId,
      familyA.householdId,
    );

    const res = await request(app)
      .post(`/coach/households/${familyA.householdId}/home-pools/${poolId}/delete`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(204);

    const remaining = await adminDb()
      .select({ id: lessonLocations.id })
      .from(lessonLocations)
      .where(eq(lessonLocations.id, poolId));
    expect(remaining).toHaveLength(0);

    const emails = await adminDb()
      .select({ event: lessonEmailOutbox.event, payload: lessonEmailOutbox.payload })
      .from(lessonEmailOutbox)
      .where(
        and(
          eq(lessonEmailOutbox.event, "parent_home_pool_decided"),
          eq(lessonEmailOutbox.householdId, familyA.householdId),
        ),
      );
    const removedEmail = emails.find(
      (row) => (row.payload as { decision: string }).decision === "removed",
    );
    expect(removedEmail).toBeDefined();

    const bellRows = await adminDb()
      .select({ readAt: coachNotifications.readAt })
      .from(coachNotifications)
      .where(eq(coachNotifications.id, bellId));
    expect(bellRows[0]!.readAt).not.toBeNull();
  });

  it("converts to a scrubbed stub when only past lessons reference the pool", async () => {
    const poolId = await insertHomePool({
      householdId: familyA.householdId,
      name: "Coach-past pool",
    });
    const pastLessonMs = Date.now() - 1000 * 60 * 60 * 24 * 30;
    await insertLessonAt(poolId, familyA.householdId, pastLessonMs, "completed");

    const res = await request(app)
      .post(`/coach/households/${familyA.householdId}/home-pools/${poolId}/delete`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(204);

    const rows = await adminDb()
      .select()
      .from(lessonLocations)
      .where(eq(lessonLocations.id, poolId));
    expect(rows).toHaveLength(1);
    const stub = rows[0]!;
    expect(stub.name).toBe("Coach-past pool");
    expect(stub.address).toBe("");
    expect(stub.city).toBe("");
    expect(stub.state).toBe("");
    expect(stub.zip).toBe("");
    expect(stub.isActive).toBe(false);
    expect(stub.isDefaultHomePool).toBe(false);
    expect(stub.deletedAt).not.toBeNull();
    expect(stub.approvalStatus).toBe("approved");
    expect(stub.approvalReason).toBeNull();
    expect(stub.driveTimeFailedAt).toBeNull();
    expect(stub.driveTimeFailedReason).toBeNull();

    const audits = await adminDb()
      .select({ action: householdAuditLog.action, payload: householdAuditLog.payload })
      .from(householdAuditLog)
      .where(
        and(
          eq(householdAuditLog.householdId, familyA.householdId),
          eq(householdAuditLog.action, "coach_home_pool_deleted"),
        ),
      );
    const match = audits.find(
      (row) => (row.payload as { poolId: string }).poolId === poolId,
    );
    expect(match).toBeDefined();
    expect((match!.payload as { mode: string }).mode).toBe("stub");
  });

  it("returns 409 home_pool_delete_blocked when an upcoming lesson still references the pool", async () => {
    const poolId = await insertHomePool({
      householdId: familyA.householdId,
      name: "Coach-blocked pool",
    });
    const futureLessonMs = Date.now() + 1000 * 60 * 60 * 24 * 14;
    await insertLessonAt(poolId, familyA.householdId, futureLessonMs, "approved");

    const beforeEmails = await adminDb()
      .select({ id: lessonEmailOutbox.id })
      .from(lessonEmailOutbox)
      .where(
        and(
          eq(lessonEmailOutbox.event, "parent_home_pool_decided"),
          eq(lessonEmailOutbox.householdId, familyA.householdId),
        ),
      );

    const res = await request(app)
      .post(`/coach/households/${familyA.householdId}/home-pools/${poolId}/delete`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("home_pool_delete_blocked");
    expect(Array.isArray(res.body.lessons)).toBe(true);
    expect(res.body.lessons.length).toBeGreaterThan(0);

    const rows = await adminDb()
      .select({ id: lessonLocations.id, isActive: lessonLocations.isActive })
      .from(lessonLocations)
      .where(eq(lessonLocations.id, poolId));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.isActive).toBe(true);

    const afterEmails = await adminDb()
      .select({ id: lessonEmailOutbox.id })
      .from(lessonEmailOutbox)
      .where(
        and(
          eq(lessonEmailOutbox.event, "parent_home_pool_decided"),
          eq(lessonEmailOutbox.householdId, familyA.householdId),
        ),
      );
    expect(afterEmails.length).toBe(beforeEmails.length);
  });
});

void households;
