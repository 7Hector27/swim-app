// ADR 043 integration coverage.
//
// One file for the end-to-end stories the Phase 3 code promises: parent
// length-for-group gating, 4-kid parent block + coach bypass, 1-kid-rate
// override at every charge site, reschedule pro-ration from stored charge,
// no-show undo mirroring across a rate-card change, legacy-hours import,
// and revoking allow_four_kid_lessons leaving an already-booked 4-kid
// lesson intact.
//
// The slot engine 15-minute cadence assertion lives alongside the existing
// slots unit tests (apps/api/src/__tests__/slots.test.ts).

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { priceForLesson } from "@swim-app/shared";

import { createApp } from "../../app";
import {
  adminDb,
  clearHouseholdBalanceForTest,
  closeAdminDb,
  createTestUser,
  hardDeleteSwimmer,
  pickActiveSharedLocationIds,
  seedHouseholdBalanceForTest,
  settleAndCleanupCoachNotificationsForHousehold,
  type TestUser,
} from "./helpers";
import {
  availabilitySeasons,
  bookingBatches,
  coachNotifications,
  householdAuditLog,
  households,
  householdBalanceLedger,
  lessonEmailOutbox,
  lessonSwimmers,
  lessons,
  profiles,
  swimmers,
} from "../../db/schema";
import { getHouseholdBalance } from "../../services/balance";

const app = createApp(pino({ level: "silent" }));

let coach: TestUser;
let owner: TestUser;
let locationId: string;
// Four swimmer ids kept around for every scenario; the tests pick a subset
// by swimmerIds.length to drive the handler's rawCount.
const swimmerIds: string[] = [];

async function makeCoach(userId: string): Promise<void> {
  await adminDb()
    .update(profiles)
    .set({ role: "coach" })
    .where(eq(profiles.id, userId));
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

async function findFirstAvailableSlot(
  durationMinutes: 30 | 45 | 60,
): Promise<string> {
  for (let weekOffset = 0; weekOffset < 10; weekOffset++) {
    const weekDate = new Date(Date.now() + weekOffset * 7 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const res = await request(app)
      .get("/lessons/available-range")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .query({
        view: "week",
        date: weekDate,
        durationMinutes: String(durationMinutes),
        locationId,
      });
    if (res.status !== 200) continue;
    const body = res.body as {
      days: Array<{ slots: Array<{ startsAt: string; state: string }> }>;
    };
    for (const day of body.days) {
      for (const slot of day.slots) {
        if (slot.state === "available") return slot.startsAt;
      }
    }
  }
  throw new Error("No available slot within 10 weeks");
}

async function patchFlags(
  flags: Partial<{
    usualGroupSize: number | null;
    alwaysChargeOneKidRate: boolean;
    allowFourKidLessons: boolean;
  }>,
): Promise<void> {
  await adminDb()
    .update(households)
    .set(flags)
    .where(eq(households.id, owner.householdId));
}

async function wipeLessonsAndLedger(): Promise<void> {
  await settleAndCleanupCoachNotificationsForHousehold(owner.householdId);
  const householdLessons = await adminDb()
    .select({ id: lessons.id })
    .from(lessons)
    .where(eq(lessons.householdId, owner.householdId));
  const ids = householdLessons.map((row) => row.id);
  if (ids.length > 0) {
    for (const id of ids) {
      await adminDb()
        .delete(lessonEmailOutbox)
        .where(eq(lessonEmailOutbox.lessonId, id));
      await adminDb()
        .delete(lessonSwimmers)
        .where(eq(lessonSwimmers.lessonId, id));
    }
    await adminDb().delete(lessons).where(eq(lessons.householdId, owner.householdId));
  }
  // The batch emails and alerts point at the batch, not at a lesson.
  const batchIds = adminDb()
    .select({ id: bookingBatches.id })
    .from(bookingBatches)
    .where(eq(bookingBatches.householdId, owner.householdId));
  await adminDb().delete(lessonEmailOutbox).where(inArray(lessonEmailOutbox.batchId, batchIds));
  await adminDb().delete(coachNotifications).where(inArray(coachNotifications.batchId, batchIds));
  await adminDb().delete(bookingBatches).where(eq(bookingBatches.householdId, owner.householdId));
  await clearHouseholdBalanceForTest(owner.householdId);
  await adminDb()
    .delete(householdAuditLog)
    .where(eq(householdAuditLog.householdId, owner.householdId));
}

beforeAll(async () => {
  coach = await createTestUser("adr043-coach");
  await makeCoach(coach.userId);
  owner = await createTestUser("adr043-owner");

  locationId = (await pickActiveSharedLocationIds(1))[0]!;

  const rows = await adminDb()
    .insert(swimmers)
    .values(
      ["Alpha", "Bravo", "Charlie", "Delta"].map((firstName) => ({
        firstName,
        lastName: "Pricing",
        birthDate: "2015-06-01",
        sex: "female" as const,
        isPublic: false,
        householdId: owner.householdId,
      })),
    )
    .returning({ id: swimmers.id });
  for (const row of rows) swimmerIds.push(row.id);
});

beforeEach(async () => {
  await wipeLessonsAndLedger();
  await patchFlags({
    usualGroupSize: null,
    alwaysChargeOneKidRate: false,
    allowFourKidLessons: false,
  });
});

afterAll(async () => {
  await wipeLessonsAndLedger();
  for (const id of swimmerIds.splice(0)) {
    await hardDeleteSwimmer(id);
  }
  await owner.cleanup();
  await coach.cleanup();
  await closeAdminDb();
});

// ── Parent length-for-group gate ────────────────────────────────────────────

describe("Parent POST /lessons — length-for-group gate (ADR 043 §2)", () => {
  it("rejects a 2-kid × 30 min booking at the Zod boundary with invalid_length_for_group_size", async () => {
    await withAllDaysEnabled(async () => {
      const slot = await findFirstAvailableSlot(30);
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: owner.userId,
        amountCents: 20_000,
      });
      const res = await request(app)
        .post("/lessons")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({
          startsAt: slot,
          durationMinutes: 30,
          locationId,
          swimmerIds: swimmerIds.slice(0, 2),
        });
      expect(res.status).toBe(422);
      const issues = res.body.issues as Array<{
        path: string[];
        params?: { tag?: string };
      }>;
      expect(
        issues.some(
          (issue) =>
            issue.path.includes("durationMinutes") &&
            issue.params?.tag === "invalid_length_for_group_size",
        ),
      ).toBe(true);

      // No lesson or ledger movement.
      const bookedCount = await adminDb()
        .select({ id: lessons.id })
        .from(lessons)
        .where(eq(lessons.householdId, owner.householdId));
      expect(bookedCount).toHaveLength(0);
    });
  });

  it("rejects a 3-kid × 45 min booking at the Zod boundary", async () => {
    await withAllDaysEnabled(async () => {
      const slot = await findFirstAvailableSlot(45);
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: owner.userId,
        amountCents: 30_000,
      });
      const res = await request(app)
        .post("/lessons")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({
          startsAt: slot,
          durationMinutes: 45,
          locationId,
          swimmerIds: swimmerIds.slice(0, 3),
        });
      expect(res.status).toBe(422);
      const issues = res.body.issues as Array<{
        path: string[];
        params?: { tag?: string };
      }>;
      expect(
        issues.some(
          (issue) => issue.params?.tag === "invalid_length_for_group_size",
        ),
      ).toBe(true);
    });
  });

  it("accepts the same 3-kid lesson at 60 min and charges at the new 3-kid rate ($216)", async () => {
    await withAllDaysEnabled(async () => {
      const slot = await findFirstAvailableSlot(60);
      const price = priceForLesson(60, 3);
      expect(price).toBe(21_600);
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: owner.userId,
        amountCents: price,
      });
      const res = await request(app)
        .post("/lessons")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({
          startsAt: slot,
          durationMinutes: 60,
          locationId,
          swimmerIds: swimmerIds.slice(0, 3),
        });
      expect(res.status).toBe(201);
      const lessonId = res.body.id as string;
      const [chargeRow] = await adminDb()
        .select({
          amountCents: householdBalanceLedger.amountCents,
          entryType: householdBalanceLedger.entryType,
        })
        .from(householdBalanceLedger)
        .where(
          and(
            eq(householdBalanceLedger.lessonId, lessonId),
            eq(householdBalanceLedger.entryType, "lesson_charge"),
          ),
        );
      expect(chargeRow?.amountCents).toBe(-price);
    });
  });
});

// ── 4-kid gate: parent blocked; coach bypasses ─────────────────────────────

describe("4-kid gate (ADR 043 §3)", () => {
  it("parent 4-kid × 60 min is rejected with four_kid_lessons_not_allowed when the flag is off", async () => {
    await withAllDaysEnabled(async () => {
      const slot = await findFirstAvailableSlot(60);
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: owner.userId,
        amountCents: 50_000,
      });
      const res = await request(app)
        .post("/lessons")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({
          startsAt: slot,
          durationMinutes: 60,
          locationId,
          swimmerIds: swimmerIds.slice(0, 4),
        });
      expect(res.status).toBe(422);
      expect(res.body.error).toBe("four_kid_lessons_not_allowed");
    });
  });

  it("parent 4-kid × 60 min is accepted when the flag is on and charges at the 4-kid rate", async () => {
    await withAllDaysEnabled(async () => {
      await patchFlags({ allowFourKidLessons: true });
      const slot = await findFirstAvailableSlot(60);
      const price = priceForLesson(60, 4);
      expect(price).toBe(28_800);
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: owner.userId,
        amountCents: price,
      });
      const res = await request(app)
        .post("/lessons")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({
          startsAt: slot,
          durationMinutes: 60,
          locationId,
          swimmerIds: swimmerIds.slice(0, 4),
        });
      expect(res.status).toBe(201);
    });
  });

  it("coach 4-kid × 60 min bypasses the gate even when allow_four_kid_lessons=false", async () => {
    await withAllDaysEnabled(async () => {
      // Flag intentionally off; coach can still book 4-kid.
      const slot = await findFirstAvailableSlot(60);
      const price = priceForLesson(60, 4);
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: owner.userId,
        amountCents: price,
      });
      const res = await request(app)
        .post("/coach/lessons")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          householdId: owner.householdId,
          swimmerIds: swimmerIds.slice(0, 4),
          locationId,
          startsAt: slot,
          durationMinutes: 60,
          chargeType: "balance",
        });
      expect(res.status).toBe(201);
    });
  });
});

// ── 1-kid-rate override at parent + coach booking ──────────────────────────

describe("always_charge_one_kid_rate (ADR 043 §3) applies at every charge site", () => {
  it("parent 3-kid × 60 min with the flag on charges at the 1-kid rate ($120), not 3-kid ($216)", async () => {
    await withAllDaysEnabled(async () => {
      await patchFlags({ alwaysChargeOneKidRate: true });
      const slot = await findFirstAvailableSlot(60);
      const oneKidPrice = priceForLesson(60, 1);
      expect(oneKidPrice).toBe(12_000);
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: owner.userId,
        amountCents: oneKidPrice,
      });
      const res = await request(app)
        .post("/lessons")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({
          startsAt: slot,
          durationMinutes: 60,
          locationId,
          swimmerIds: swimmerIds.slice(0, 3),
        });
      expect(res.status).toBe(201);
      const lessonId = res.body.id as string;

      const [chargeRow] = await adminDb()
        .select({ amountCents: householdBalanceLedger.amountCents })
        .from(householdBalanceLedger)
        .where(
          and(
            eq(householdBalanceLedger.lessonId, lessonId),
            eq(householdBalanceLedger.entryType, "lesson_charge"),
          ),
        );
      expect(chargeRow?.amountCents).toBe(-oneKidPrice);
      // Balance dropped by exactly the 1-kid price (not by 3-kid price).
      expect(await getHouseholdBalance(owner.householdId)).toBe(0);
    });
  });

  it("coach 3-kid × 60 min with the flag on also charges at the 1-kid rate", async () => {
    await withAllDaysEnabled(async () => {
      await patchFlags({ alwaysChargeOneKidRate: true });
      const slot = await findFirstAvailableSlot(60);
      const oneKidPrice = priceForLesson(60, 1);
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: owner.userId,
        amountCents: oneKidPrice,
      });
      const res = await request(app)
        .post("/coach/lessons")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          householdId: owner.householdId,
          swimmerIds: swimmerIds.slice(0, 3),
          locationId,
          startsAt: slot,
          durationMinutes: 60,
          chargeType: "balance",
        });
      expect(res.status).toBe(201);
      const lessonId = res.body.id as string;

      const [chargeRow] = await adminDb()
        .select({ amountCents: householdBalanceLedger.amountCents })
        .from(householdBalanceLedger)
        .where(
          and(
            eq(householdBalanceLedger.lessonId, lessonId),
            eq(householdBalanceLedger.entryType, "lesson_charge"),
          ),
        );
      expect(chargeRow?.amountCents).toBe(-oneKidPrice);
    });
  });
});

// ── Multi-date bookings follow the same rules ──────────────────────────────

describe("POST /lessons/batch follows the household's billing rules", () => {
  async function bookOne(pickSwimmerIds: string[], durationMinutes: 45 | 60) {
    return request(app)
      .post("/lessons/batch")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .send({
        mode: "manual",
        householdId: owner.householdId,
        locationId,
        picks: [
          {
            startsAt: await findFirstAvailableSlot(durationMinutes),
            durationMinutes,
            swimmerIds: pickSwimmerIds,
          },
        ],
      });
  }

  it("charges the one-kid rate when it is on", async () => {
    await withAllDaysEnabled(async () => {
      await patchFlags({ alwaysChargeOneKidRate: true });
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: owner.userId,
        amountCents: priceForLesson(60, 1),
      });
      const res = await bookOne(swimmerIds.slice(0, 3), 60);
      expect(res.status).toBe(201);
      expect(await getHouseholdBalance(owner.householdId)).toBe(0);
    });
  });

  it("refuses four swimmers until the coach allows it", async () => {
    await withAllDaysEnabled(async () => {
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: owner.userId,
        amountCents: priceForLesson(60, 4),
      });
      const refused = await bookOne(swimmerIds.slice(0, 4), 60);
      expect(refused.status).toBe(422);
      expect(refused.body.error).toBe("four_kid_lessons_not_allowed");
      await patchFlags({ allowFourKidLessons: true });
      expect((await bookOne(swimmerIds.slice(0, 4), 60)).status).toBe(201);
    });
  });

  it("keeps a 3-year-old to 30 minutes", async () => {
    await withAllDaysEnabled(async () => {
      const birthDate = new Date(Date.now() - 2 * 365 * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      const swimmerId = swimmerIds[0]!;
      await adminDb().update(swimmers).set({ birthDate }).where(eq(swimmers.id, swimmerId));
      try {
        const refused = await bookOne([swimmerId], 45);
        expect(refused.status).toBe(422);
        expect(refused.body.error).toBe("swimmer_needs_short_lesson");
      } finally {
        await adminDb()
          .update(swimmers)
          .set({ birthDate: "2015-06-01" })
          .where(eq(swimmers.id, swimmerId));
      }
    });
  });
});

// ── Reschedule: pro-rate from stored charge ────────────────────────────────

describe("Parent reschedule pro-ration (ADR 043 §4)", () => {
  it("pre-cutover 2-kid × 60 min at $180 moves to 45 min and charges exactly $135 (not $120 at the new card)", async () => {
    await withAllDaysEnabled(async () => {
      // 1. Book a real 2-kid × 60 min lesson so we get a well-formed row,
      //    a lesson_swimmers pair, and the handler can slot-recheck the
      //    new 45-min duration against the pool.
      const slot = await findFirstAvailableSlot(60);
      const currentCardPrice = priceForLesson(60, 2);
      expect(currentCardPrice).toBe(16_000);
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: owner.userId,
        amountCents: currentCardPrice,
      });
      const bookRes = await request(app)
        .post("/lessons")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({
          startsAt: slot,
          durationMinutes: 60,
          locationId,
          swimmerIds: swimmerIds.slice(0, 2),
        });
      expect(bookRes.status).toBe(201);
      const lessonId = bookRes.body.id as string;

      // 2. Rewrite the lesson_charge to the pre-cutover $180 rate. The
      //    append-only trigger blocks a raw UPDATE, so we bypass under
      //    session_replication_role=replica. This models a lesson booked
      //    before the ADR 043 card flip. The 2000-cent balance delta
      //    between the original 16000 credit and the rewritten 18000
      //    charge is covered by the extra seed below so the handler's
      //    post-refund balance check clears the new pro-rated charge.
      const preCutoverPrice = 18_000;
      await adminDb().transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL session_replication_role = replica`);
        await tx.execute(sql`
          UPDATE household_balance_ledger
          SET amount_cents = ${-preCutoverPrice}
          WHERE lesson_id = ${lessonId}::uuid
            AND entry_type = 'lesson_charge'
        `);
      });

      // Top up so the reschedule's (availableAfterRefund >= newPrice)
      // check clears regardless of the pre-rewrite accounting gap.
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: owner.userId,
        amountCents: 20_000,
      });

      // A parent can only move a lesson Coach has approved.
      await adminDb().update(lessons).set({ status: "approved" }).where(eq(lessons.id, lessonId));

      // 3. PATCH duration 60 → 45. Handler pro-rates:
      //    18000 × 45 / 60 = 13500.
      const patchRes = await request(app)
        .patch(`/lessons/${lessonId}`)
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({ durationMinutes: 45 });
      expect(patchRes.status).toBe(200);

      const rows = await adminDb()
        .select({
          entryType: householdBalanceLedger.entryType,
          amountCents: householdBalanceLedger.amountCents,
        })
        .from(householdBalanceLedger)
        .where(eq(householdBalanceLedger.lessonId, lessonId))
        .orderBy(desc(householdBalanceLedger.createdAt));

      // Expect three lesson-tied rows: old charge (-18000), refund (+18000),
      // new charge (-13500).
      const byType = new Map<string, number[]>();
      for (const row of rows) {
        const list = byType.get(row.entryType) ?? [];
        list.push(row.amountCents);
        byType.set(row.entryType, list);
      }
      expect(byType.get("refund_to_balance")).toEqual([preCutoverPrice]);
      // Both the pre-cutover charge and the new pro-rated charge are
      // present.
      const lessonCharges = (byType.get("lesson_charge") ?? []).sort(
        (left, right) => left - right,
      );
      expect(lessonCharges).toEqual([-preCutoverPrice, -13_500]);
      // The new-card recompute would have been -priceForLesson(45, 2)
      // = -12000. We explicitly reject that path.
      expect(priceForLesson(45, 2)).toBe(12_000);
      expect(lessonCharges).not.toContain(-priceForLesson(45, 2));
    });
  });
});

// ── No-show undo mirrors the refund magnitude across a rate-card change ────

describe("No-show undo across a rate-card change (ADR 043 §4)", () => {
  it("undoes a $180 pre-cutover no-show at $180 even when the current card would recompute to $160", async () => {
    await withAllDaysEnabled(async () => {
      // 1. Book a 2-kid × 60 min lesson via the real parent path so we
      //    have the row shape the no-show handler expects (lesson_swimmers
      //    join, prior lesson_charge).
      const slot = await findFirstAvailableSlot(60);
      const currentCardPrice = priceForLesson(60, 2);
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: owner.userId,
        amountCents: currentCardPrice,
      });
      const bookRes = await request(app)
        .post("/lessons")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({
          startsAt: slot,
          durationMinutes: 60,
          locationId,
          swimmerIds: swimmerIds.slice(0, 2),
        });
      expect(bookRes.status).toBe(201);
      const lessonId = bookRes.body.id as string;

      // 2. Rewrite the charge to the pre-cutover $180 and backdate the
      //    lesson to the past so no-show / undo accepts it.
      const preCutoverPrice = 18_000;
      const pastStart = new Date(Date.now() - 2 * 60 * 60 * 1000);
      await adminDb().transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL session_replication_role = replica`);
        await tx.execute(sql`
          UPDATE household_balance_ledger
          SET amount_cents = ${-preCutoverPrice}
          WHERE lesson_id = ${lessonId}::uuid
            AND entry_type = 'lesson_charge'
        `);
      });
      await adminDb()
        .update(lessons)
        .set({ startsAt: pastStart, status: "approved" })
        .where(eq(lessons.id, lessonId));

      // Top up so the undo's recharge can clear the balance check (the
      // post-refund balance after the no-show is preCutover-currentCard;
      // the undo then subtracts preCutover again).
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: owner.userId,
        amountCents: 20_000,
      });

      // 3. Mark no-show → writes a refund_to_balance of +$180.
      const noShowRes = await request(app)
        .patch(`/coach/lessons/${lessonId}/no-show`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({});
      expect(noShowRes.status).toBe(200);

      const [refundRow] = await adminDb()
        .select({ amountCents: householdBalanceLedger.amountCents })
        .from(householdBalanceLedger)
        .where(
          and(
            eq(householdBalanceLedger.lessonId, lessonId),
            eq(householdBalanceLedger.entryType, "refund_to_balance"),
          ),
        );
      expect(refundRow?.amountCents).toBe(preCutoverPrice);

      // 4. Undo. The recharge should mirror the $180 refund, NOT recompute
      //    to the current $160 card.
      const undoRes = await request(app)
        .patch(`/coach/lessons/${lessonId}/no-show/undo`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ chargeType: "balance" });
      expect(undoRes.status).toBe(200);

      const chargeRows = await adminDb()
        .select({ amountCents: householdBalanceLedger.amountCents })
        .from(householdBalanceLedger)
        .where(
          and(
            eq(householdBalanceLedger.lessonId, lessonId),
            eq(householdBalanceLedger.entryType, "lesson_charge"),
          ),
        );
      const amounts = chargeRows.map((row) => row.amountCents).sort((left, right) => left - right);
      expect(amounts).toEqual([-preCutoverPrice, -preCutoverPrice]);
      // Current-card recompute would have been -16000.
      expect(amounts).not.toContain(-currentCardPrice);
    });
  });
});

// ── Legacy-hours import ─────────────────────────────────────────────────────

describe("POST /coach/households/:id/balance/legacy-hours (ADR 043 §6)", () => {
  it("7.5 hours credits $900 + writes an audit row in the same tx", async () => {
    const before = await getHouseholdBalance(owner.householdId);
    const res = await request(app)
      .post(`/coach/households/${owner.householdId}/balance/legacy-hours`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ hours: 7.5, note: "2024 cannonball — paid Venmo" });
    expect(res.status).toBe(201);
    expect(res.body.amountCents).toBe(90_000);
    expect(res.body.newBalanceCents).toBe(before + 90_000);

    const ledgerRows = await adminDb()
      .select({
        entryType: householdBalanceLedger.entryType,
        amountCents: householdBalanceLedger.amountCents,
        reason: householdBalanceLedger.reason,
      })
      .from(householdBalanceLedger)
      .where(
        and(
          eq(householdBalanceLedger.householdId, owner.householdId),
          eq(householdBalanceLedger.entryType, "legacy_hours_import"),
        ),
      );
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]?.amountCents).toBe(90_000);
    expect(ledgerRows[0]?.reason).toBe("2024 cannonball — paid Venmo");

    const auditRows = await adminDb()
      .select({ action: householdAuditLog.action })
      .from(householdAuditLog)
      .where(
        and(
          eq(householdAuditLog.householdId, owner.householdId),
          eq(householdAuditLog.action, "balance_legacy_hours_imported"),
        ),
      );
    expect(auditRows).toHaveLength(1);
  });

  it("rejects hours > 200 and hours <= 0 at the Zod boundary", async () => {
    const tooBig = await request(app)
      .post(`/coach/households/${owner.householdId}/balance/legacy-hours`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ hours: 250 });
    expect(tooBig.status).toBe(422);

    const zero = await request(app)
      .post(`/coach/households/${owner.householdId}/balance/legacy-hours`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ hours: 0 });
    expect(zero.status).toBe(422);
  });
});

// ── Revoking 4-kid leaves existing 4-kid lessons alone ──────────────────────

describe("Revoking allow_four_kid_lessons (ADR 043)", () => {
  it("doesn't rewrite or reject an already-booked 4-kid lesson when the flag flips off", async () => {
    await withAllDaysEnabled(async () => {
      await patchFlags({ allowFourKidLessons: true });
      const slot = await findFirstAvailableSlot(60);
      const price = priceForLesson(60, 4);
      await seedHouseholdBalanceForTest({
        householdId: owner.householdId,
        actorId: owner.userId,
        amountCents: price,
      });
      const bookRes = await request(app)
        .post("/lessons")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({
          startsAt: slot,
          durationMinutes: 60,
          locationId,
          swimmerIds: swimmerIds.slice(0, 4),
        });
      expect(bookRes.status).toBe(201);
      const lessonId = bookRes.body.id as string;

      // Jason flips the gate off AFTER the booking. Existing row should
      // survive untouched; a time-only parent reschedule should still
      // succeed because the length-for-group check only runs on duration
      // changes (ADR 043 §4).
      await patchFlags({ allowFourKidLessons: false });

      const [row] = await adminDb()
        .select({ status: lessons.status, durationMinutes: lessons.durationMinutes })
        .from(lessons)
        .where(eq(lessons.id, lessonId));
      // A first booking at a shared pool lands as `pending` until a
      // coach approves it. What we care about here is that flipping
      // the flag doesn't rewrite the row — its original shape survives.
      expect(["pending", "approved"]).toContain(row?.status);
      expect(row?.durationMinutes).toBe(60);

      // A parent can only move a lesson Coach has approved.
      await adminDb().update(lessons).set({ status: "approved" }).where(eq(lessons.id, lessonId));

      // Time-only parent reschedule to the next available 60-min slot
      // (two weeks out — avoids any accidental overlap with the original).
      const nextSlotDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      const nextRes = await request(app)
        .get("/lessons/available-range")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .query({
          view: "week",
          date: nextSlotDate,
          durationMinutes: "60",
          locationId,
        });
      const body = nextRes.body as {
        days: Array<{ slots: Array<{ startsAt: string; state: string }> }>;
      };
      let newStart: string | null = null;
      for (const day of body.days) {
        for (const candidate of day.slots) {
          if (
            candidate.state === "available" &&
            candidate.startsAt !== slot
          ) {
            newStart = candidate.startsAt;
            break;
          }
        }
        if (newStart) break;
      }
      expect(newStart).not.toBeNull();

      const patchRes = await request(app)
        .patch(`/lessons/${lessonId}`)
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({ startsAt: newStart });
      expect(patchRes.status).toBe(200);

      const [rowAfter] = await adminDb()
        .select({ durationMinutes: lessons.durationMinutes })
        .from(lessons)
        .where(eq(lessons.id, lessonId));
      expect(rowAfter?.durationMinutes).toBe(60);
    });
  });
});
