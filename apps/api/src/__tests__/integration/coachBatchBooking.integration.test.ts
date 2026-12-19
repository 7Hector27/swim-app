// Coach batch booking integration tests (ADR TODO coach-batch).
//
// POST /coach/batches lets Jason book multiple lessons or a weekly series
// for a family in one transaction. The pipeline is the parent batch's
// (one-tx, one-email, all-or-nothing) with coach-specific behavior:
//   - 16-hour notice bypassed; same-day allowed
//   - lessons land as approved (no pending step)
//   - chargeType: "balance" | "free" (free writes free_lesson markers)
//   - per-pick pool fallback when the chosen SHARED pool is closed; home
//     pools are never swapped (ADR 040)
//   - batch_booked outbox payload carries initiatedBy="coach" + the coach's
//     first name so the email reads "<Name> scheduled 3 lessons for you"
//
// These tests exercise the key paths in order: baseline multi-pick, free
// chargeType, insufficient balance, pool swap, pool-swap-with-conflict
// (the fallback pool itself is busy at that time), home pool not swapped,
// 16-hour bypass, and a non-coach forbidden check.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray, isNull } from "drizzle-orm";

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
  availabilityConfig,
  availabilitySeasons,
  bookingBatches,
  coachNotifications,
  householdAuditLog,
  householdBalanceLedger,
  lessonEmailOutbox,
  lessonLocations,
  lessonSwimmers,
  lessons,
  poolClosures,
  profiles,
  swimmers,
} from "../../db/schema";
import { getHouseholdBalance } from "../../services/balance";
import { priceForLesson } from "@swim-app/shared";
import { __setClockForTests } from "../../lib/clock";

const PINNED_NOW = new Date("2035-11-05T18:00:00Z");

const app = createApp(pino({ level: "silent" }));

let coach: TestUser;
let owner: TestUser;
let swimmerId: string;
let sharedLocationId: string;
let secondarySharedLocationId: string;
let homeLocationId: string;
let originalBookingMaxAdvanceWeeks: number | null = null;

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
  const configRows = await adminDb().select().from(availabilityConfig).limit(1);
  const originalConfig = configRows[0]
    ? { id: configRows[0].id, defaultTeachesDays: configRows[0].defaultTeachesDays }
    : null;
  if (originalConfig) {
    await adminDb()
      .update(availabilityConfig)
      .set({ defaultTeachesDays: [1, 2, 3, 4, 5, 6, 7] })
      .where(eq(availabilityConfig.id, originalConfig.id));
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
    if (originalConfig) {
      await adminDb()
        .update(availabilityConfig)
        .set({ defaultTeachesDays: originalConfig.defaultTeachesDays })
        .where(eq(availabilityConfig.id, originalConfig.id));
    }
  }
}

// Return an ISO UTC string for a future date at a specified LA-local time.
// Keeps picks comfortably inside teaching hours and separated by week so
// they never cross-interact with each other's day caps or buffers.
function futureUtcIso(dayOffset: number, hour: number): string {
  // PINNED_NOW is 2035-11-05T18:00:00Z == Mon 10:00 LA (PST, UTC-8).
  // Hours between 16 and 19 LA sit inside the default teaching window.
  const future = new Date(PINNED_NOW.getTime() + dayOffset * 24 * 60 * 60 * 1000);
  future.setUTCHours(hour + 8, 0, 0, 0);
  return future.toISOString();
}

function laDateFor(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

async function cleanupHouseholdBatches(householdId: string): Promise<void> {
  await settleAndCleanupCoachNotificationsForHousehold(householdId);
  const batchRows = await adminDb()
    .select({ id: bookingBatches.id })
    .from(bookingBatches)
    .where(eq(bookingBatches.householdId, householdId));
  const batchIds = batchRows.map((row) => row.id);
  if (batchIds.length > 0) {
    await adminDb()
      .delete(coachNotifications)
      .where(inArray(coachNotifications.batchId, batchIds));
    await adminDb()
      .delete(lessonEmailOutbox)
      .where(inArray(lessonEmailOutbox.batchId, batchIds));
  }
  const lessonRows = await adminDb()
    .select({ id: lessons.id })
    .from(lessons)
    .where(eq(lessons.householdId, householdId));
  const lessonIds = lessonRows.map((row) => row.id);
  if (lessonIds.length > 0) {
    await adminDb()
      .delete(coachNotifications)
      .where(inArray(coachNotifications.lessonId, lessonIds));
    await adminDb()
      .delete(lessonEmailOutbox)
      .where(inArray(lessonEmailOutbox.lessonId, lessonIds));
    await adminDb().delete(lessonSwimmers).where(inArray(lessonSwimmers.lessonId, lessonIds));
    await adminDb().delete(lessons).where(inArray(lessons.id, lessonIds));
  }
  if (batchIds.length > 0) {
    await adminDb().delete(bookingBatches).where(inArray(bookingBatches.id, batchIds));
  }
  await adminDb()
    .delete(householdAuditLog)
    .where(
      and(
        eq(householdAuditLog.householdId, householdId),
        inArray(householdAuditLog.action, ["lesson_batch_booked", "lesson_booked_by_coach"]),
      ),
    );
}

beforeAll(async () => {
  __setClockForTests(PINNED_NOW);
  // Give each test enough runway inside the booking window.
  const configRows = await adminDb().select().from(availabilityConfig).limit(1);
  const config = configRows[0];
  if (config) {
    originalBookingMaxAdvanceWeeks = config.bookingMaxAdvanceWeeks;
    await adminDb()
      .update(availabilityConfig)
      .set({ bookingMaxAdvanceWeeks: 52 })
      .where(eq(availabilityConfig.id, config.id));
  }

  coach = await createTestUser("coach-batch-coach");
  await adminDb().update(profiles).set({ role: "coach", fullName: "Jamie Coach" }).where(eq(profiles.id, coach.userId));

  owner = await createTestUser("coach-batch-owner");
  await seedHouseholdBalanceForTest({
    householdId: owner.householdId,
    actorId: owner.userId,
    amountCents: 10_000_000,
  });

  // Shared pools (household_id IS NULL). The test stack already has one
  // active shared pool; we insert a second one so the resolver has a
  // fallback target when the primary is closed. Insert with a priority
  // that reliably sorts just AFTER the existing primary so the resolver
  // picks our inserted pool (not some other seed pool in the test stack).
  const sharedLocs = await adminDb()
    .select({ id: lessonLocations.id, priority: lessonLocations.priority })
    .from(lessonLocations)
    .where(and(eq(lessonLocations.isActive, true), isNull(lessonLocations.householdId)))
    .orderBy(lessonLocations.priority);
  sharedLocationId = sharedLocs[0]?.id ?? "";
  if (!sharedLocationId) throw new Error("no shared pool in test stack");

  const primaryPriority = sharedLocs[0]!.priority;
  const secondary = await adminDb()
    .insert(lessonLocations)
    .values({
      name: "Fallback Pool",
      address: "123 Deep End Ln",
      city: "Los Angeles",
      state: "CA",
      zip: "90001",
      householdId: null,
      isActive: true,
      // priority ties with the primary → next-oldest wins by createdAt;
      // the primary already exists, so our insert sorts strictly after
      // it. With no other shared pools at that priority this reliably
      // becomes the resolver's first fallback.
      priority: primaryPriority,
    })
    .returning({ id: lessonLocations.id });
  secondarySharedLocationId = secondary[0]!.id;

  // Sanity check: if the test stack has an unexpected extra shared pool
  // at a priority between the primary and our insert, the resolver
  // could pick it instead. Fail loudly so the test setup gets fixed
  // rather than silently asserting against the wrong pool.
  const confirmSorted = await adminDb()
    .select({ id: lessonLocations.id })
    .from(lessonLocations)
    .where(and(eq(lessonLocations.isActive, true), isNull(lessonLocations.householdId)))
    .orderBy(lessonLocations.priority, lessonLocations.createdAt);
  const idsInOrder = confirmSorted.map((row) => row.id);
  const expectedIndex = idsInOrder.indexOf(secondarySharedLocationId);
  const primaryIndex = idsInOrder.indexOf(sharedLocationId);
  if (expectedIndex !== primaryIndex + 1) {
    throw new Error(
      `test stack has a shared pool between primary and fallback; adjust setup. order=${idsInOrder.join(",")}`,
    );
  }

  const home = await adminDb()
    .insert(lessonLocations)
    .values({
      name: "Family Backyard",
      address: "99 Private Dr",
      city: "Los Angeles",
      state: "CA",
      zip: "90002",
      householdId: owner.householdId,
      isActive: true,
      priority: 999,
      isDefaultHomePool: false,
    })
    .returning({ id: lessonLocations.id });
  homeLocationId = home[0]!.id;

  const swimmerRows = await adminDb()
    .insert(swimmers)
    .values({
      firstName: "Riley",
      lastName: "Batch",
      birthDate: "2016-01-01",
      sex: "female",
      isPublic: false,
      householdId: owner.householdId,
    })
    .returning({ id: swimmers.id });
  swimmerId = swimmerRows[0]!.id;
});

afterAll(async () => {
  try {
    await cleanupHouseholdBatches(owner.householdId);
    await adminDb().delete(poolClosures).where(eq(poolClosures.locationId, sharedLocationId));
    await adminDb().delete(poolClosures).where(eq(poolClosures.locationId, secondarySharedLocationId));
    if (swimmerId) {
      await adminDb().delete(lessonSwimmers).where(eq(lessonSwimmers.swimmerId, swimmerId));
      await adminDb().delete(swimmers).where(eq(swimmers.id, swimmerId));
    }
    if (secondarySharedLocationId) {
      await adminDb().delete(lessonLocations).where(eq(lessonLocations.id, secondarySharedLocationId));
    }
    if (homeLocationId) {
      await adminDb().delete(lessonLocations).where(eq(lessonLocations.id, homeLocationId));
    }
    if (originalBookingMaxAdvanceWeeks !== null) {
      const configRows = await adminDb().select().from(availabilityConfig).limit(1);
      const config = configRows[0];
      if (config) {
        await adminDb()
          .update(availabilityConfig)
          .set({ bookingMaxAdvanceWeeks: originalBookingMaxAdvanceWeeks })
          .where(eq(availabilityConfig.id, config.id));
      }
    }
    await coach.cleanup();
    await owner.cleanup();
  } finally {
    await closeAdminDb();
  }
});

describe("POST /coach/batches", () => {
  it("baseline: 3 manual picks, chargeType=balance → 3 approved lessons, one batch_booked outbox with initiatedBy=coach, ledger total = sum", async () => {
    await withAllDaysEnabled(async () => {
      // Three picks a week apart at 4:30pm LA so neither day cap nor
      // travel buffer can interfere.
      const picks = [
        { startsAt: futureUtcIso(10, 16), durationMinutes: 30 as const, swimmerIds: [swimmerId] },
        { startsAt: futureUtcIso(17, 16), durationMinutes: 30 as const, swimmerIds: [swimmerId] },
        { startsAt: futureUtcIso(24, 16), durationMinutes: 30 as const, swimmerIds: [swimmerId] },
      ];

      const preview = await request(app)
        .post("/coach/batches/preview")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          mode: "manual",
          householdId: owner.householdId,
          locationId: sharedLocationId,
          picks,
          chargeType: "balance",
        });
      expect(preview.status).toBe(200);
      expect(preview.body.picks).toHaveLength(3);
      expect(preview.body.picks.every((p: { state: string }) => p.state === "available")).toBe(true);
      expect(preview.body.insufficientBalance).toBe(false);
      expect(preview.body.totalCents).toBe(3 * priceForLesson(30, 1));

      const balanceBefore = await getHouseholdBalance(owner.householdId);

      const submit = await request(app)
        .post("/coach/batches")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          mode: "manual",
          householdId: owner.householdId,
          locationId: sharedLocationId,
          picks,
          chargeType: "balance",
          confirmedPoolMoves: [],
        });
      expect(submit.status).toBe(201);
      const batchId = submit.body.batchId as string;
      const lessonIds = submit.body.lessonIds as string[];
      expect(lessonIds).toHaveLength(3);
      expect(submit.body.confirmedCount).toBe(3);
      expect(submit.body.pendingCount).toBe(0);

      const dbLessons = await adminDb()
        .select({ status: lessons.status, locationId: lessons.locationId, approvedBy: lessons.approvedBy })
        .from(lessons)
        .where(inArray(lessons.id, lessonIds));
      expect(dbLessons.every((l) => l.status === "approved")).toBe(true);
      expect(dbLessons.every((l) => l.locationId === sharedLocationId)).toBe(true);
      expect(dbLessons.every((l) => l.approvedBy === coach.userId)).toBe(true);

      const outbox = await adminDb()
        .select({
          event: lessonEmailOutbox.event,
          batchId: lessonEmailOutbox.batchId,
          payload: lessonEmailOutbox.payload,
        })
        .from(lessonEmailOutbox)
        .where(eq(lessonEmailOutbox.batchId, batchId));
      expect(outbox).toHaveLength(1);
      expect(outbox[0]!.event).toBe("batch_booked");
      const payload = outbox[0]!.payload as {
        initiatedBy: string;
        coachFirstName: string | null;
        lessons: Array<{ status: string }>;
      };
      expect(payload.initiatedBy).toBe("coach");
      expect(payload.coachFirstName).toBe("Jamie");
      expect(payload.lessons.every((l) => l.status === "approved")).toBe(true);

      const ledger = await adminDb()
        .select({ entryType: householdBalanceLedger.entryType, amountCents: householdBalanceLedger.amountCents })
        .from(householdBalanceLedger)
        .where(inArray(householdBalanceLedger.lessonId, lessonIds));
      expect(ledger).toHaveLength(3);
      expect(ledger.every((l) => l.entryType === "lesson_charge")).toBe(true);
      const totalCharge = ledger.reduce((sum, l) => sum + l.amountCents, 0);
      expect(totalCharge).toBe(-3 * priceForLesson(30, 1));

      const balanceAfter = await getHouseholdBalance(owner.householdId);
      expect(balanceAfter).toBe(balanceBefore - 3 * priceForLesson(30, 1));

      await cleanupHouseholdBatches(owner.householdId);
    });
  });

  it("chargeType=free writes free_lesson entries and does not deduct balance", async () => {
    await withAllDaysEnabled(async () => {
      const picks = [
        { startsAt: futureUtcIso(31, 17), durationMinutes: 30 as const, swimmerIds: [swimmerId] },
        { startsAt: futureUtcIso(38, 17), durationMinutes: 30 as const, swimmerIds: [swimmerId] },
      ];
      const balanceBefore = await getHouseholdBalance(owner.householdId);

      const submit = await request(app)
        .post("/coach/batches")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          mode: "manual",
          householdId: owner.householdId,
          locationId: sharedLocationId,
          picks,
          chargeType: "free",
          confirmedPoolMoves: [],
        });
      expect(submit.status).toBe(201);
      const lessonIds = submit.body.lessonIds as string[];

      const ledger = await adminDb()
        .select({ entryType: householdBalanceLedger.entryType, amountCents: householdBalanceLedger.amountCents })
        .from(householdBalanceLedger)
        .where(inArray(householdBalanceLedger.lessonId, lessonIds));
      expect(ledger).toHaveLength(2);
      expect(ledger.every((l) => l.entryType === "free_lesson")).toBe(true);
      expect(ledger.every((l) => l.amountCents === 0)).toBe(true);

      const balanceAfter = await getHouseholdBalance(owner.householdId);
      expect(balanceAfter).toBe(balanceBefore);

      await cleanupHouseholdBatches(owner.householdId);
    });
  });

  it("chargeType=balance with total exceeding balance → 422 insufficient_balance; no lessons written", async () => {
    await withAllDaysEnabled(async () => {
      // Drain the family's balance down to near-zero via a negative
      // coach_adjustment so a 30-minute lesson overshoots.
      const balanceBefore = await getHouseholdBalance(owner.householdId);
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: coach.userId,
        amountCents: -(balanceBefore - 100),
      });

      const picks = [
        { startsAt: futureUtcIso(45, 16), durationMinutes: 30 as const, swimmerIds: [swimmerId] },
        { startsAt: futureUtcIso(52, 16), durationMinutes: 30 as const, swimmerIds: [swimmerId] },
      ];

      const submit = await request(app)
        .post("/coach/batches")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          mode: "manual",
          householdId: owner.householdId,
          locationId: sharedLocationId,
          picks,
          chargeType: "balance",
          confirmedPoolMoves: [],
        });
      expect(submit.status).toBe(422);
      expect(submit.body.error).toBe("insufficient_balance");
      expect(submit.body.shortfallCents).toBeGreaterThan(0);

      const batchCount = await adminDb()
        .select({ id: bookingBatches.id })
        .from(bookingBatches)
        .where(eq(bookingBatches.householdId, owner.householdId));
      expect(batchCount).toHaveLength(0);

      // Restore the balance for subsequent tests.
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: coach.userId,
        amountCents: 10_000_000,
      });
    });
  });

  it("pool fallback: chosen shared pool closed on one date → lesson books at resolver's fallback shared pool", async () => {
    await withAllDaysEnabled(async () => {
      const dayCovered = futureUtcIso(60, 16);
      const dayOpen = futureUtcIso(67, 16);
      const laDate = laDateFor(dayCovered);

      await adminDb().insert(poolClosures).values({
        locationId: sharedLocationId,
        startDate: laDate,
        endDate: laDate,
        note: "test closure",
      });

      const preview = await request(app)
        .post("/coach/batches/preview")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          mode: "manual",
          householdId: owner.householdId,
          locationId: sharedLocationId,
          picks: [
            { startsAt: dayCovered, durationMinutes: 30, swimmerIds: [swimmerId] },
            { startsAt: dayOpen, durationMinutes: 30, swimmerIds: [swimmerId] },
          ],
          chargeType: "balance",
        });
      expect(preview.status).toBe(200);
      const previewPicks = preview.body.picks as Array<{
        index: number;
        state: string;
        resolvedLocationId: string;
        poolMoved: boolean;
      }>;
      expect(previewPicks[0]!.poolMoved).toBe(true);
      expect(previewPicks[0]!.resolvedLocationId).toBe(secondarySharedLocationId);
      expect(previewPicks[0]!.state).toBe("available");
      expect(previewPicks[1]!.poolMoved).toBe(false);
      expect(previewPicks[1]!.resolvedLocationId).toBe(sharedLocationId);

      const submit = await request(app)
        .post("/coach/batches")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          mode: "manual",
          householdId: owner.householdId,
          locationId: sharedLocationId,
          picks: [
            { startsAt: dayCovered, durationMinutes: 30, swimmerIds: [swimmerId] },
            { startsAt: dayOpen, durationMinutes: 30, swimmerIds: [swimmerId] },
          ],
          chargeType: "balance",
          confirmedPoolMoves: [
            { pickIndex: 0, resolvedLocationId: secondarySharedLocationId },
          ],
        });
      expect(submit.status).toBe(201);
      const lessonIds = submit.body.lessonIds as string[];
      const dbRows = await adminDb()
        .select({ id: lessons.id, locationId: lessons.locationId, startsAt: lessons.startsAt })
        .from(lessons)
        .where(inArray(lessons.id, lessonIds))
        .orderBy(lessons.startsAt);
      expect(dbRows).toHaveLength(2);
      expect(dbRows[0]!.locationId).toBe(secondarySharedLocationId);
      expect(dbRows[1]!.locationId).toBe(sharedLocationId);

      await cleanupHouseholdBatches(owner.householdId);
      await adminDb().delete(poolClosures).where(eq(poolClosures.locationId, sharedLocationId));
    });
  });

  it("pool fallback + conflict: fallback pool itself has a conflict at that time → pick flagged, not booked", async () => {
    await withAllDaysEnabled(async () => {
      const dayCovered = futureUtcIso(74, 16);
      const laDate = laDateFor(dayCovered);

      // Close the chosen pool on that date so the resolver swaps to the
      // fallback shared pool.
      await adminDb().insert(poolClosures).values({
        locationId: sharedLocationId,
        startDate: laDate,
        endDate: laDate,
        note: "test closure",
      });

      // Occupy the fallback pool at the exact same time by inserting a
      // pre-existing approved lesson there. The coach batch classification
      // should now flag this pick (slot engine sees the existing lesson
      // at the resolved pool), NOT book it.
      await adminDb().insert(lessons).values({
        householdId: owner.householdId,
        locationId: secondarySharedLocationId,
        startsAt: new Date(dayCovered),
        durationMinutes: 30,
        type: "private",
        status: "approved",
        requestedBy: owner.userId,
        approvedAt: new Date(),
        approvedBy: null,
      });

      const preview = await request(app)
        .post("/coach/batches/preview")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          mode: "manual",
          householdId: owner.householdId,
          locationId: sharedLocationId,
          picks: [
            { startsAt: dayCovered, durationMinutes: 30, swimmerIds: [swimmerId] },
          ],
          chargeType: "balance",
        });
      expect(preview.status).toBe(200);
      const previewPicks = preview.body.picks as Array<{
        state: string;
        poolMoved: boolean;
        resolvedLocationId: string;
      }>;
      expect(previewPicks[0]!.poolMoved).toBe(true);
      expect(previewPicks[0]!.resolvedLocationId).toBe(secondarySharedLocationId);
      // The resolved fallback has a conflict at this time; the slot
      // engine's rejection surfaces as "unavailable" in the batch pick
      // state. The key assertion: NOT "available".
      expect(previewPicks[0]!.state).not.toBe("available");

      const submit = await request(app)
        .post("/coach/batches")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          mode: "manual",
          householdId: owner.householdId,
          locationId: sharedLocationId,
          picks: [
            { startsAt: dayCovered, durationMinutes: 30, swimmerIds: [swimmerId] },
          ],
          chargeType: "balance",
          confirmedPoolMoves: [
            { pickIndex: 0, resolvedLocationId: secondarySharedLocationId },
          ],
        });
      // Submit must reject because the pick isn't available at the
      // resolved pool. No lesson should have been written.
      expect(submit.status).toBe(422);
      expect(submit.body.error).toBe("picks_conflict");

      const batchCount = await adminDb()
        .select({ id: bookingBatches.id })
        .from(bookingBatches)
        .where(eq(bookingBatches.householdId, owner.householdId));
      expect(batchCount).toHaveLength(0);

      await cleanupHouseholdBatches(owner.householdId);
      await adminDb().delete(poolClosures).where(eq(poolClosures.locationId, sharedLocationId));
    });
  });

  it("home pool never swaps: chosen home pool is honored even if the shared-pool resolver would move elsewhere", async () => {
    await withAllDaysEnabled(async () => {
      const startsAt = futureUtcIso(81, 16);
      // No closures needed — the resolver short-circuits on home pools.
      // Verify the lesson books at the home pool.
      const submit = await request(app)
        .post("/coach/batches")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          mode: "manual",
          householdId: owner.householdId,
          locationId: homeLocationId,
          picks: [{ startsAt, durationMinutes: 30, swimmerIds: [swimmerId] }],
          chargeType: "free",
          confirmedPoolMoves: [],
        });
      expect(submit.status).toBe(201);
      const lessonIds = submit.body.lessonIds as string[];
      const rows = await adminDb()
        .select({ locationId: lessons.locationId })
        .from(lessons)
        .where(inArray(lessons.id, lessonIds));
      expect(rows[0]!.locationId).toBe(homeLocationId);

      await cleanupHouseholdBatches(owner.householdId);
    });
  });

  it("16-hour notice bypassed: a same-day pick 6 hours out books without too_soon", async () => {
    await withAllDaysEnabled(async () => {
      // PINNED_NOW is 2035-11-05T18:00Z = 10:00 LA. Teaching starts at
      // 16:00 LA = 2035-11-06T00:00Z, which is 6 hours after now. That's
      // well inside the 16-hour parent window — a parent batch would
      // reject with too_soon; coach batch must accept.
      const startsAt = new Date(PINNED_NOW.getTime() + 6 * 60 * 60 * 1000).toISOString();

      const submit = await request(app)
        .post("/coach/batches")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          mode: "manual",
          householdId: owner.householdId,
          locationId: sharedLocationId,
          picks: [{ startsAt, durationMinutes: 30, swimmerIds: [swimmerId] }],
          chargeType: "free",
          confirmedPoolMoves: [],
        });
      expect(submit.status).toBe(201);

      await cleanupHouseholdBatches(owner.householdId);
    });
  });

  it("non-coach forbidden: parent user calling /coach/batches gets 403", async () => {
    const submit = await request(app)
      .post("/coach/batches")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .send({
        mode: "manual",
        householdId: owner.householdId,
        locationId: sharedLocationId,
        picks: [{ startsAt: futureUtcIso(88, 16), durationMinutes: 30, swimmerIds: [swimmerId] }],
        chargeType: "balance",
        confirmedPoolMoves: [],
      });
    expect(submit.status).toBe(403);
  });

  it("unknown householdId returns a clean 404 on both preview and submit (not the confusing swimmer-guard 422)", async () => {
    const bogusHouseholdId = "00000000-0000-0000-0000-00000000dead";
    const payload = {
      mode: "manual" as const,
      householdId: bogusHouseholdId,
      locationId: sharedLocationId,
      picks: [{ startsAt: futureUtcIso(10, 16), durationMinutes: 30 as const, swimmerIds: [swimmerId] }],
      chargeType: "balance" as const,
    };

    const preview = await request(app)
      .post("/coach/batches/preview")
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send(payload);
    expect(preview.status).toBe(404);
    expect(preview.body.error).toBe("Household not found");

    const submit = await request(app)
      .post("/coach/batches")
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ ...payload, confirmedPoolMoves: [] });
    expect(submit.status).toBe(404);
    expect(submit.body.error).toBe("Household not found");
  });
});
