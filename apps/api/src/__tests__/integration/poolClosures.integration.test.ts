// Integration tests for the pool-closures surface (PR #130).
//
// Four behaviors under test — one per common user mistake:
//   1. POST /coach/pool-closures rejects a save that overlaps an existing
//      closure at the same pool (422 closure_overlap).
//   2. POST /coach/pool-closures/impact-preview lists the live
//      pending/approved lessons inside the proposed closure window so
//      Jason sees what he's about to disrupt before confirming.
//   3. POST /lessons rejects a booking whose date is inside an active
//      closure for that pool (422 pool_closed).
//   4. POST /lessons/batch/preview flags the weekly-recurring pick that
//      lands in a closure as pool_closed while the untouched week stays
//      available — the batch surface must respect closures per-pick.
//
// The slot-engine unit tests already cover the empty-slots and
// pool_closed-reason paths (see slots.test.ts). This file exercises the
// full HTTP surface against the real DB so a regression in the loader
// (fetchPoolClosures) or the route-level mapping surfaces here.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray } from "drizzle-orm";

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
  lessonEmailOutbox,
  lessonLocations,
  lessonSwimmers,
  lessons,
  poolClosures,
  profiles,
  swimmers,
} from "../../db/schema";

const app = createApp(pino({ level: "silent" }));

let coach: TestUser;
let parent: TestUser;
let swimmerId: string;
let locationId: string;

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

// Walks /lessons/available-range week-by-week until it finds an "available"
// slot at `locationId`, then returns that slot's ISO startsAt.
async function findFirstAvailableSlot(durationMinutes: 30 | 45 | 60): Promise<string> {
  for (let weekOffset = 0; weekOffset < 10; weekOffset++) {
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

// Clean slate for every test — the closures and lessons we create inside
// each `it` are deleted here so order doesn't matter.
async function wipeClosuresAndLessons(): Promise<void> {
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
  await adminDb().delete(poolClosures).where(eq(poolClosures.locationId, locationId));
}

beforeAll(async () => {
  coach = await createTestUser("pool-closure-coach");
  await makeCoach(coach.userId);

  parent = await createTestUser("pool-closure-parent");

  const locs = await adminDb()
    .select({ id: lessonLocations.id })
    .from(lessonLocations)
    .where(and(eq(lessonLocations.isActive, true), eq(lessonLocations.name, "Egret Park")))
    .limit(1);
  const found = locs[0]?.id;
  if (!found) {
    const anyLoc = await adminDb()
      .select({ id: lessonLocations.id })
      .from(lessonLocations)
      .where(eq(lessonLocations.isActive, true))
      .limit(1);
    locationId = anyLoc[0]!.id;
  } else {
    locationId = found;
  }

  const swimmerRows = await adminDb()
    .insert(swimmers)
    .values({
      firstName: "Closure",
      lastName: "TestSwimmer",
      birthDate: "2016-01-01",
      sex: "female",
      isPublic: false,
      householdId: parent.householdId,
    })
    .returning({ id: swimmers.id });
  swimmerId = swimmerRows[0]!.id;

  // Seed enough balance to cover several lesson bookings without hitting
  // the insufficient_balance branch. 1M cents is far more than any price.
  await seedHouseholdBalanceForTest({
    householdId: parent.householdId,
    actorId: parent.userId,
    amountCents: 1_000_000,
  });
});

afterAll(async () => {
  await wipeClosuresAndLessons();
  // The POST /coach/pool-closures handler writes a coach_audit_log row per
  // closure create / update / delete. coach_audit_log.coach_id references
  // profiles.id ON DELETE RESTRICT, so coach.cleanup() would fail if any
  // audit row survived into teardown.
  await adminDb().delete(coachAuditLog).where(eq(coachAuditLog.coachId, coach.userId));
  await adminDb().delete(swimmers).where(eq(swimmers.id, swimmerId));
  await parent.cleanup();
  await coach.cleanup();
  await closeAdminDb();
});

// ── Overlap rejection ────────────────────────────────────────────────────────

describe("POST /coach/pool-closures — overlap rejection", () => {
  it("returns 422 closure_overlap when a new closure overlaps an existing one at the same pool", async () => {
    await wipeClosuresAndLessons();

    const first = await request(app)
      .post("/coach/pool-closures")
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ locationId, startDate: "2027-07-01", endDate: "2027-07-07" });
    expect(first.status).toBe(201);

    // Overlaps the last two days of the existing range. The server must
    // reject with the dedicated code so the UI can show the right copy
    // instead of a generic 500.
    const overlap = await request(app)
      .post("/coach/pool-closures")
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ locationId, startDate: "2027-07-06", endDate: "2027-07-10" });
    expect(overlap.status).toBe(422);
    expect(overlap.body).toEqual({ error: "closure_overlap" });
  });
});

// ── Impact preview lists upcoming lessons ────────────────────────────────────

describe("POST /coach/pool-closures/impact-preview", () => {
  it("returns the pending/approved lessons whose start date is inside the proposed closure window", async () => {
    await wipeClosuresAndLessons();

    let bookedLessonId: string | null = null;
    await withAllDaysEnabled(async () => {
      const slot = await findFirstAvailableSlot(30);
      const bookRes = await request(app)
        .post("/lessons")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send({
          startsAt: slot,
          durationMinutes: 30,
          locationId,
          swimmerIds: [swimmerId],
        });
      expect(bookRes.status).toBe(201);
      bookedLessonId = bookRes.body.id as string;

      // Build the closure window from the LA calendar date the lesson
      // actually falls on. Using the raw ISO date can land on the day
      // before due to UTC-vs-LA skew; the route itself normalizes to LA.
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Los_Angeles",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(new Date(slot));
      const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
      const laDate = `${get("year")}-${get("month")}-${get("day")}`;

      const preview = await request(app)
        .post("/coach/pool-closures/impact-preview")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ locationId, startDate: laDate, endDate: laDate });

      expect(preview.status).toBe(200);
      const body = preview.body as {
        impactedLessons: Array<{
          lessonId: string;
          swimmerFirstNames: string[];
          status: "pending" | "approved";
        }>;
      };
      expect(body.impactedLessons).toHaveLength(1);
      expect(body.impactedLessons[0]!.lessonId).toBe(bookedLessonId);
      expect(body.impactedLessons[0]!.swimmerFirstNames).toContain("Closure");
    });
  });
});

// ── Booking API rejects a slot inside an active closure ──────────────────────

describe("POST /lessons — pool_closed rejection", () => {
  it("returns 422 pool_closed when the slot's date falls inside a closure for that pool", async () => {
    await wipeClosuresAndLessons();

    await withAllDaysEnabled(async () => {
      const slot = await findFirstAvailableSlot(30);
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Los_Angeles",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(new Date(slot));
      const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
      const laDate = `${get("year")}-${get("month")}-${get("day")}`;

      // Close the pool across the same LA date the slot sits on.
      const closureRes = await request(app)
        .post("/coach/pool-closures")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ locationId, startDate: laDate, endDate: laDate });
      expect(closureRes.status).toBe(201);

      const bookRes = await request(app)
        .post("/lessons")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send({
          startsAt: slot,
          durationMinutes: 30,
          locationId,
          swimmerIds: [swimmerId],
        });

      // Dedicated error code — distinct from the generic
      // slot_unavailable so the client can render the "Pool closed" copy.
      expect(bookRes.status).toBe(422);
      expect(bookRes.body).toEqual({ error: "pool_closed" });

      // Nothing committed — no lesson row survives the recheck.
      const lessonsRows = await adminDb()
        .select({ id: lessons.id })
        .from(lessons)
        .where(eq(lessons.householdId, parent.householdId));
      expect(lessonsRows).toHaveLength(0);
    });
  });
});

// ── Recurring batch flags the covered pick as pool_closed ────────────────────

describe("POST /lessons/batch/preview — pool_closed on the recurring pick that lands in a closure", () => {
  it("marks the week-1 pick pool_closed when a closure covers that date; the week-2 pick stays available", async () => {
    await wipeClosuresAndLessons();

    await withAllDaysEnabled(async () => {
      // Anchor the pattern on the first slot the parent can see — this
      // is a real teaching slot inside the booking window, so the
      // untouched second week must preview as "available".
      const slot = await findFirstAvailableSlot(30);
      const slotDate = new Date(slot);

      const laParts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Los_Angeles",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        weekday: "short",
        hour12: false,
      }).formatToParts(slotDate);
      const get = (type: string) => laParts.find((part) => part.type === type)?.value ?? "";
      const laDate = `${get("year")}-${get("month")}-${get("day")}`;
      const timeOfDay = `${get("hour").padStart(2, "0")}:${get("minute").padStart(2, "0")}`;
      const weekdayMap: Record<string, number> = {
        Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7,
      };
      const weekday = weekdayMap[get("weekday")]!;

      // Close ONLY the first week's LA date. Week 2 (same weekday,
      // seven LA calendar days later) sits outside the closure.
      const closureRes = await request(app)
        .post("/coach/pool-closures")
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ locationId, startDate: laDate, endDate: laDate });
      expect(closureRes.status).toBe(201);

      const previewRes = await request(app)
        .post("/lessons/batch/preview")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send({
          mode: "weekly",
          householdId: parent.householdId,
          locationId,
          pattern: [
            {
              weekday,
              timeOfDay,
              durationMinutes: 30,
              swimmerIds: [swimmerId],
            },
          ],
          startDate: laDate,
          weeks: 2,
        });

      expect(previewRes.status).toBe(200);
      const picks = previewRes.body.picks as Array<{
        index: number;
        startsAt: string;
        state: string;
      }>;
      expect(picks).toHaveLength(2);

      // Picks are sorted week-then-weekday → index 0 is the closed
      // week, index 1 is a week later.
      expect(picks[0]!.state).toBe("pool_closed");
      expect(picks[1]!.state).toBe("available");

      // Belt-and-suspenders on the dates: pick[1] is exactly 7 LA
      // calendar days after pick[0].
      const dayParts = (iso: string) => {
        const p = new Intl.DateTimeFormat("en-US", {
          timeZone: "America/Los_Angeles",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).formatToParts(new Date(iso));
        const g = (type: string) => p.find((part) => part.type === type)?.value ?? "";
        return `${g("year")}-${g("month")}-${g("day")}`;
      };
      expect(dayParts(picks[0]!.startsAt)).toBe(laDate);
      // Pick 1 is 7 calendar days later — use the slotDate as the LA
      // anchor and add 7*24 hours. LA DST may make the raw UTC offset
      // 23 or 25 hours on a transition week; the test runs ~10 weeks
      // in advance so this usually lines up as 7*24, but we allow a
      // one-day slop on either side.
      const week1Ms = new Date(picks[0]!.startsAt).getTime();
      const week2Ms = new Date(picks[1]!.startsAt).getTime();
      const deltaDays = (week2Ms - week1Ms) / (24 * 60 * 60 * 1000);
      expect(deltaDays).toBeGreaterThanOrEqual(6.9);
      expect(deltaDays).toBeLessThanOrEqual(7.1);
    });
  });
});
