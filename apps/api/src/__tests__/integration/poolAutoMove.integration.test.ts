// Integration test for the pool-auto-move engine (see
// apps/api/src/services/poolAutoMove.ts).
//
// Three behaviors under test:
//   1. A new one-off closure auto-moves affected lessons to the next
//      shared pool in priority order. The DB row shows the new
//      location_id, calendar_sync_status reset to 'not_synced', an
//      outbox row with event='lesson_rescheduled' + movedForClosure,
//      a coach_audit_log entry with action='lesson_auto_moved', and
//      the household's balance is unchanged (price stays put).
//   2. When no shared pool can host the lesson (every alternative is
//      hidden), the engine returns the lesson in `needsAttention` and
//      the DB row is not touched.
//   3. POST /coach/lessons/:id/auto-move runs the same engine on
//      demand for the "Move to next open pool" button on the Pools
//      page's Needs-attention list.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  seedHouseholdBalanceForTest,
  settleAndCleanupCoachNotificationsForHousehold,
  type TestUser,
} from "./helpers";
import {
  availabilitySeasons,
  coachAuditLog,
  householdBalanceLedger,
  lessonEmailOutbox,
  lessonLocations,
  lessonSwimmers,
  lessons,
  poolClosures,
  poolClosuresYearly,
  profiles,
  swimmers,
} from "../../db/schema";

const app = createApp(pino({ level: "silent" }));

let coach: TestUser;
let parent: TestUser;
let swimmerId: string;
let egretId: string;
let swallowsId: string;
let commonsId: string;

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

// Walks /lessons/available-range for a given pool and returns the
// first available slot's ISO startsAt. Scoped per-pool so a test can
// match a slot that's open at every candidate.
async function findSlotAtPool(poolId: string, durationMinutes: 30 | 45 | 60): Promise<string> {
  for (let weekOffset = 0; weekOffset < 10; weekOffset += 1) {
    const weekDate = new Date(Date.now() + weekOffset * 7 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const res = await request(app)
      .get("/lessons/available-range")
      .set("Authorization", `Bearer ${parent.accessToken}`)
      .query({
        view: "week",
        date: weekDate,
        durationMinutes: String(durationMinutes),
        locationId: poolId,
      });
    if (res.status !== 200) continue;
    const body = res.body as { days: Array<{ slots: Array<{ startsAt: string; state: string }> }> };
    for (const day of body.days) {
      for (const slot of day.slots) {
        if (slot.state === "available") return slot.startsAt;
      }
    }
  }
  throw new Error(`No available slot within 10 weeks at pool ${poolId}`);
}

async function wipeFixtures(): Promise<void> {
  await settleAndCleanupCoachNotificationsForHousehold(parent.householdId);
  const lessonRows = await adminDb()
    .select({ id: lessons.id })
    .from(lessons)
    .where(eq(lessons.householdId, parent.householdId));
  const ids = lessonRows.map((row) => row.id);
  if (ids.length > 0) {
    await adminDb().delete(lessonEmailOutbox).where(inArray(lessonEmailOutbox.lessonId, ids));
    await adminDb().delete(lessonSwimmers).where(inArray(lessonSwimmers.lessonId, ids));
    await adminDb().delete(lessons).where(inArray(lessons.id, ids));
  }
  await adminDb()
    .delete(poolClosures)
    .where(
      inArray(poolClosures.locationId, [egretId, swallowsId, commonsId].filter(Boolean)),
    );
  // Clear every yearly closure too — the seed migration 0110 writes
  // Egret's Nov 1 → Feb 28 rule, which would block "book at Egret" in
  // winter and make the auto-move scenarios non-deterministic across
  // the calendar year. Each test re-creates any yearly rule it needs.
  await adminDb()
    .delete(poolClosuresYearly)
    .where(
      inArray(poolClosuresYearly.locationId, [egretId, swallowsId, commonsId].filter(Boolean)),
    );
  // Make sure every shared pool starts the test active.
  await adminDb()
    .update(lessonLocations)
    .set({ isActive: true })
    .where(isNull(lessonLocations.householdId));
}

beforeAll(async () => {
  coach = await createTestUser("pool-auto-move-coach");
  await makeCoach(coach.userId);
  parent = await createTestUser("pool-auto-move-parent");

  const poolRows = await adminDb()
    .select({ id: lessonLocations.id, name: lessonLocations.name })
    .from(lessonLocations)
    .where(isNull(lessonLocations.householdId));
  const byName = new Map(poolRows.map((row) => [row.name, row.id] as const));
  egretId = byName.get("Egret Park") ?? "";
  swallowsId = byName.get("Swallows Park") ?? "";
  commonsId = byName.get("The Commons Park") ?? "";
  if (!egretId || !swallowsId || !commonsId) {
    throw new Error("auto-move integration test expects the three seeded shared pools");
  }

  const swimmerRows = await adminDb()
    .insert(swimmers)
    .values({
      firstName: "AutoMove",
      lastName: "TestSwimmer",
      birthDate: "2016-01-01",
      sex: "female",
      isPublic: false,
      householdId: parent.householdId,
    })
    .returning({ id: swimmers.id });
  swimmerId = swimmerRows[0]!.id;

  await seedHouseholdBalanceForTest({
    householdId: parent.householdId,
    actorId: parent.userId,
    amountCents: 1_000_000,
  });
});

afterAll(async () => {
  await wipeFixtures();
  await adminDb()
    .update(lessonLocations)
    .set({ isActive: true })
    .where(isNull(lessonLocations.householdId));
  await adminDb().delete(coachAuditLog).where(eq(coachAuditLog.coachId, coach.userId));
  await adminDb().delete(swimmers).where(eq(swimmers.id, swimmerId));
  await parent.cleanup();
  await coach.cleanup();
  await closeAdminDb();
});

beforeEach(async () => {
  await wipeFixtures();
});

// Snapshot the household's ledger sum so we can assert price-and-
// balance-unchanged after a move.
async function balanceSum(): Promise<number> {
  const rows = await adminDb()
    .select({ amountCents: householdBalanceLedger.amountCents })
    .from(householdBalanceLedger)
    .where(eq(householdBalanceLedger.householdId, parent.householdId));
  return rows.reduce((sum, row) => sum + row.amountCents, 0);
}

describe("pool auto-move — one-off closure path", () => {
  it("moves a booked Egret lesson to the next-priority shared pool and stages the side effects", async () => {
    await withAllDaysEnabled(async () => {
      // Egret is priority 1 per the 0012/0109 seed. Book a lesson at
      // Egret, then close Egret on that exact LA date. The engine
      // should land the lesson at Swallows (priority 2).
      const egretSlot = await findSlotAtPool(egretId, 30);
      const bookRes = await request(app)
        .post("/lessons")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send({
          startsAt: egretSlot,
          durationMinutes: 30,
          locationId: egretId,
          swimmerIds: [swimmerId],
        });
      expect(bookRes.status).toBe(201);
      const lessonId = bookRes.body.id as string;

      // LA calendar date for the booked slot.
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Los_Angeles",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(new Date(egretSlot));
      const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
      const laDate = `${get("year")}-${get("month")}-${get("day")}`;

      // Mark Google-sync "synced" so the engine's reset is observable.
      await adminDb()
        .update(lessons)
        .set({ calendarSyncStatus: "synced" })
        .where(eq(lessons.id, lessonId));

      const balanceBefore = await balanceSum();

      // Close Egret for the day — triggers the auto-move engine.
      const closureRes = await request(app)
        .post("/coach/pool-closures")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ locationId: egretId, startDate: laDate, endDate: laDate });
      expect(closureRes.status).toBe(201);
      const autoMove = closureRes.body.autoMove as {
        moved: Array<{ lessonId: string; toLocationId: string; toLocationName: string }>;
        needsAttention: Array<unknown>;
      };
      expect(autoMove.moved).toHaveLength(1);
      expect(autoMove.moved[0]!.lessonId).toBe(lessonId);
      expect(autoMove.moved[0]!.toLocationId).toBe(swallowsId);
      expect(autoMove.moved[0]!.toLocationName).toBe("Swallows Park");
      expect(autoMove.needsAttention).toHaveLength(0);

      // DB row: location flipped, calendar sync marked dirty.
      const movedRows = await adminDb()
        .select({
          locationId: lessons.locationId,
          calendarSyncStatus: lessons.calendarSyncStatus,
          movedAt: lessons.movedAt,
        })
        .from(lessons)
        .where(eq(lessons.id, lessonId));
      expect(movedRows[0]!.locationId).toBe(swallowsId);
      expect(movedRows[0]!.calendarSyncStatus).toBe("not_synced");
      expect(movedRows[0]!.movedAt).not.toBeNull();

      // Email outbox: one lesson_rescheduled row with movedForClosure.
      const outboxRows = await adminDb()
        .select({ event: lessonEmailOutbox.event, payload: lessonEmailOutbox.payload })
        .from(lessonEmailOutbox)
        .where(eq(lessonEmailOutbox.lessonId, lessonId));
      const rescheduled = outboxRows.filter((row) => row.event === "lesson_rescheduled");
      expect(rescheduled).toHaveLength(1);
      const payload = rescheduled[0]!.payload as { movedForClosure: boolean | null };
      expect(payload.movedForClosure).toBe(true);

      // Audit log: a lesson_auto_moved row with the right payload.
      const auditRows = await adminDb()
        .select({ action: coachAuditLog.action, payload: coachAuditLog.payload })
        .from(coachAuditLog)
        .where(
          and(eq(coachAuditLog.coachId, coach.userId), eq(coachAuditLog.action, "lesson_auto_moved")),
        );
      expect(auditRows.length).toBeGreaterThan(0);
      const movePayload = auditRows[auditRows.length - 1]!.payload as {
        lessonId: string;
        fromLocationId: string;
        toLocationId: string;
        reason: string;
      };
      expect(movePayload.lessonId).toBe(lessonId);
      expect(movePayload.fromLocationId).toBe(egretId);
      expect(movePayload.toLocationId).toBe(swallowsId);
      expect(movePayload.reason).toBe("pool_closed");

      // Price/balance didn't change — no refund, no re-charge.
      const balanceAfter = await balanceSum();
      expect(balanceAfter).toBe(balanceBefore);
    });
  });

  it("lands the lesson in needsAttention when every other shared pool is hidden", async () => {
    await withAllDaysEnabled(async () => {
      const egretSlot = await findSlotAtPool(egretId, 30);
      const bookRes = await request(app)
        .post("/lessons")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send({
          startsAt: egretSlot,
          durationMinutes: 30,
          locationId: egretId,
          swimmerIds: [swimmerId],
        });
      expect(bookRes.status).toBe(201);
      const lessonId = bookRes.body.id as string;

      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Los_Angeles",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(new Date(egretSlot));
      const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
      const laDate = `${get("year")}-${get("month")}-${get("day")}`;

      // Hide every shared pool EXCEPT Egret so Egret has no fallback.
      await adminDb()
        .update(lessonLocations)
        .set({ isActive: false })
        .where(
          and(isNull(lessonLocations.householdId), ne(lessonLocations.id, egretId)),
        );

      const closureRes = await request(app)
        .post("/coach/pool-closures")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ locationId: egretId, startDate: laDate, endDate: laDate });
      expect(closureRes.status).toBe(201);

      const autoMove = closureRes.body.autoMove as {
        moved: Array<unknown>;
        needsAttention: Array<{ lessonId: string; locationId: string }>;
      };
      expect(autoMove.moved).toHaveLength(0);
      expect(autoMove.needsAttention).toHaveLength(1);
      expect(autoMove.needsAttention[0]!.lessonId).toBe(lessonId);
      expect(autoMove.needsAttention[0]!.locationId).toBe(egretId);

      // DB row untouched: location stayed at Egret, no calendar flag.
      const rows = await adminDb()
        .select({
          locationId: lessons.locationId,
          calendarSyncStatus: lessons.calendarSyncStatus,
          movedAt: lessons.movedAt,
        })
        .from(lessons)
        .where(eq(lessons.id, lessonId));
      expect(rows[0]!.locationId).toBe(egretId);
      expect(rows[0]!.movedAt).toBeNull();
      // Status is not explicitly reset on skipped lessons, so whatever
      // it was at book time stands.
      expect(["not_synced", "synced", "sync_failed"]).toContain(rows[0]!.calendarSyncStatus);
    });
  });
});

describe("POST /coach/lessons/:id/auto-move — single-lesson endpoint", () => {
  it("moves one lesson without needing a surrounding closure write", async () => {
    await withAllDaysEnabled(async () => {
      const egretSlot = await findSlotAtPool(egretId, 30);
      const bookRes = await request(app)
        .post("/lessons")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send({
          startsAt: egretSlot,
          durationMinutes: 30,
          locationId: egretId,
          swimmerIds: [swimmerId],
        });
      expect(bookRes.status).toBe(201);
      const lessonId = bookRes.body.id as string;

      const moveRes = await request(app)
        .post(`/coach/lessons/${lessonId}/auto-move`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send();
      expect(moveRes.status).toBe(200);
      const body = moveRes.body as {
        moved?: { lessonId: string; toLocationId: string };
        needsAttention?: unknown;
      };
      expect(body.moved).toBeDefined();
      expect(body.moved!.lessonId).toBe(lessonId);
      expect(body.moved!.toLocationId).toBe(swallowsId);
    });
  });
});
