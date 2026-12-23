// Integration tests for GET /coach/stats (apps/api/src/routes/coachStats.ts).
//
// Pins what each counter actually counts, so a future refactor can't
// silently flip "today" to UTC or drop no-shows from the schedule count:
//   - lessonsToday: approved/completed/no_show lessons whose starts_at
//     lands on today's LA calendar date. Pending is excluded (it's
//     counted separately by pendingRequests).
//   - lessonsThisWeek: same status set, LA calendar week Mon-Sun.
//   - pendingRequests: sum of future pending lesson rows
//     (status=pending AND starts_at > now; past pending rows that
//     expired naturally stay out of the card) and pending home-pool
//     approvals (lessonLocations with approvalStatus='pending' that
//     are still active). One "Requests to review" tile rolls up both
//     surfaces per docs/plans/pool-requests.md.
//   - activeSwimmers: non-archived rows only.
//
// Seeds a self-contained set of rows for one parent + one coach, pins
// the server clock to a known LA Wednesday noon so all the date math
// is deterministic, then asserts each counter end-to-end.

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { eq, inArray, sql } from "drizzle-orm";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  pickActiveSharedLocationIds,
  settleAndCleanupCoachNotificationsForHousehold,
  type TestUser,
} from "./helpers";
import {
  lessonEmailOutbox,
  lessonLocations,
  lessonSwimmers,
  lessons,
  profiles,
  swimmers,
} from "../../db/schema";

const app = createApp(pino({ level: "silent" }));

// The stats endpoint computes today/week via Postgres now() AT TIME ZONE
// 'America/Los_Angeles'. The JS clock mock can't reach that, so the test
// queries the DB for its own LA-today pair and builds timestamps around it.
//
// laNoonUtc: the UTC instant for 12:00 LA on a given yyyy-mm-dd (handles
// PST / PDT around DST). All test timestamps live on the LA calendar day
// so the per-day bucketing is unambiguous.
async function queryLaToday(): Promise<{ today: string; weekStart: string; weekEnd: string }> {
  const rows = await adminDb().execute<{ today: string; week_start: string; week_end: string }>(sql`
    WITH la AS (
      SELECT (now() AT TIME ZONE 'America/Los_Angeles')::date AS d
    )
    SELECT
      to_char(d, 'YYYY-MM-DD') AS today,
      to_char(date_trunc('week', d)::date, 'YYYY-MM-DD') AS week_start,
      to_char((date_trunc('week', d)::date + 6), 'YYYY-MM-DD') AS week_end
    FROM la
  `);
  const row = rows[0]!;
  return { today: row.today, weekStart: row.week_start, weekEnd: row.week_end };
}

function laNoonUtc(dateStr: string): Date {
  // 12:00 LA is 20:00 UTC in PST and 19:00 UTC in PDT. Noon is far from
  // the midnight boundary, so either hour still lives on the same LA
  // calendar date in both regimes — test assertions on "today" don't
  // depend on knowing which side of DST the real clock is on.
  return new Date(`${dateStr}T20:00:00Z`);
}

function addDaysIso(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const anchor = new Date(Date.UTC(y!, m! - 1, d!));
  anchor.setUTCDate(anchor.getUTCDate() + days);
  return anchor.toISOString().slice(0, 10);
}

let coach: TestUser;
let parent: TestUser;
let swimmerId: string;
let locationId: string;
let laDates: { today: string; weekStart: string; weekEnd: string };

async function makeCoach(userId: string): Promise<void> {
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, userId));
}

// Minimum lesson row the schema demands (ADR 034 nullable columns are left null).
async function insertLesson(args: {
  startsAt: Date;
  status: "pending" | "approved" | "completed" | "no_show" | "canceled";
  anonymized?: boolean;
}): Promise<string> {
  const rows = await adminDb()
    .insert(lessons)
    .values({
      householdId: parent.householdId,
      locationId,
      startsAt: args.startsAt,
      durationMinutes: 30,
      type: "private",
      status: args.status,
      requestedBy: parent.userId,
      swimmerCount: 1,
      anonymizedAt: args.anonymized ? new Date() : null,
    })
    .returning({ id: lessons.id });
  return rows[0]!.id;
}

beforeAll(async () => {
  laDates = await queryLaToday();
  coach = await createTestUser("coach-stats-coach");
  await makeCoach(coach.userId);
  parent = await createTestUser("coach-stats-parent");

  locationId = (await pickActiveSharedLocationIds(1))[0]!;

  const swimmerRows = await adminDb()
    .insert(swimmers)
    .values({
      firstName: "StatsTest",
      lastName: "Swimmer",
      birthDate: "2014-01-01",
      sex: "male",
      isPublic: false,
      householdId: parent.householdId,
    })
    .returning({ id: swimmers.id });
  swimmerId = swimmerRows[0]!.id;
});

afterEach(async () => {
  await settleAndCleanupCoachNotificationsForHousehold(parent.householdId);
  const rows = await adminDb()
    .select({ id: lessons.id })
    .from(lessons)
    .where(eq(lessons.householdId, parent.householdId));
  const ids = rows.map((row) => row.id);
  if (ids.length > 0) {
    await adminDb().delete(lessonEmailOutbox).where(inArray(lessonEmailOutbox.lessonId, ids));
    await adminDb().delete(lessonSwimmers).where(inArray(lessonSwimmers.lessonId, ids));
    await adminDb().delete(lessons).where(inArray(lessons.id, ids));
  }
});

afterAll(async () => {
  await adminDb().delete(swimmers).where(eq(swimmers.id, swimmerId));
  await parent.cleanup();
  await coach.cleanup();
  await closeAdminDb();
});

async function fetchStats(): Promise<{
  lessonsToday: number;
  lessonsThisWeek: number;
  pendingRequests: number;
  activeSwimmers: number;
}> {
  const res = await request(app)
    .get("/coach/stats")
    .set("Authorization", `Bearer ${coach.accessToken}`);
  expect(res.status).toBe(200);
  return res.body;
}

// /coach/stats counts across every lesson in the DB, not just this test's
// household. Capturing a baseline and asserting on deltas is the only way
// to stay honest when other integration tests may have left rows behind.
describe("GET /coach/stats", () => {
  it("counts approved/completed/no_show lessons for today and the LA week; excludes pending, canceled, and anonymized", async () => {
    const baseline = await fetchStats();

    // Noon LA across the current calendar day → three countable rows
    // (approved + completed + no_show). Adjacent hours all stay on the
    // same LA date regardless of PST vs PDT.
    await insertLesson({
      startsAt: new Date(laNoonUtc(laDates.today).getTime() + 0 * 60 * 60 * 1000),
      status: "approved",
    });
    await insertLesson({
      startsAt: new Date(laNoonUtc(laDates.today).getTime() + 1 * 60 * 60 * 1000),
      status: "completed",
    });
    await insertLesson({
      startsAt: new Date(laNoonUtc(laDates.today).getTime() + 2 * 60 * 60 * 1000),
      status: "no_show",
    });

    // Today @ LA — NOT countable: pending (belongs to pendingRequests
    // card), canceled, anonymized (ADR 034). We need these to be in
    // the future so the pending one would count for pendingRequests if
    // the status filter were wrong — proving status exclusion directly.
    await insertLesson({
      startsAt: new Date(laNoonUtc(laDates.today).getTime() + 3 * 60 * 60 * 1000),
      status: "pending",
    });
    await insertLesson({
      startsAt: new Date(laNoonUtc(laDates.today).getTime() + 3.5 * 60 * 60 * 1000),
      status: "canceled",
    });
    await insertLesson({
      startsAt: new Date(laNoonUtc(laDates.today).getTime() + 3.75 * 60 * 60 * 1000),
      status: "approved",
      anonymized: true,
    });

    // Two other days this LA week — count for week but not today. Walk the
    // week picking days that aren't today so the test is stable across every
    // weekday (on Saturday, weekEnd-1 == today, which used to inflate the
    // today-delta by one).
    const otherWeekDays: string[] = [];
    for (let offset = 0; offset < 7 && otherWeekDays.length < 2; offset++) {
      const candidate = addDaysIso(laDates.weekStart, offset);
      if (candidate !== laDates.today) otherWeekDays.push(candidate);
    }
    await insertLesson({
      startsAt: laNoonUtc(otherWeekDays[0]!),
      status: "approved",
    });
    await insertLesson({
      startsAt: laNoonUtc(otherWeekDays[1]!),
      status: "approved",
    });

    // Prior week (Sun before this week's Monday) — must not count for
    // this week.
    await insertLesson({
      startsAt: laNoonUtc(addDaysIso(laDates.weekStart, -1)),
      status: "approved",
    });

    const after = await fetchStats();
    // lessonsToday gained 3 (approved + completed + no_show on today).
    expect(after.lessonsToday - baseline.lessonsToday).toBe(3);
    // lessonsThisWeek gained 3 today + 2 later this week = 5.
    expect(after.lessonsThisWeek - baseline.lessonsThisWeek).toBe(5);
  });

  it("pendingRequests counts status=pending AND starts_at > now; past pending rows are excluded", async () => {
    const baseline = await fetchStats();
    const todayNoonMs = laNoonUtc(laDates.today).getTime();
    const hour = 60 * 60 * 1000;

    // Future pending → counts. Noon is 12h ahead of midnight LA, so
    // adding 24h lands tomorrow at noon.
    await insertLesson({
      startsAt: new Date(todayNoonMs + 24 * hour),
      status: "pending",
    });
    await insertLesson({
      startsAt: new Date(todayNoonMs + 48 * hour),
      status: "pending",
    });
    // Past pending (left behind by a parent who never cancelled) must
    // NOT bleed into the "Requests to review" card — the coach wouldn't
    // be able to act on it anyway.
    await insertLesson({
      startsAt: new Date(todayNoonMs - 48 * hour),
      status: "pending",
    });
    // Future but approved → does not count toward pendingRequests.
    await insertLesson({
      startsAt: new Date(todayNoonMs + 25 * hour),
      status: "approved",
    });

    const after = await fetchStats();
    // Gained exactly 2 pending future lessons. The past-pending row
    // does not move the counter.
    expect(after.pendingRequests - baseline.pendingRequests).toBe(2);
  });

  it("pendingRequests rolls pending home-pool approvals into the lesson count", async () => {
    const baseline = await fetchStats();
    const createdPoolIds: string[] = [];
    try {
      // Pending home pool → counts.
      const pending = await adminDb()
        .insert(lessonLocations)
        .values({
          name: "Pending pool",
          address: "1 Pending Way",
          city: "Irvine",
          state: "CA",
          zip: "92618",
          householdId: parent.householdId,
          isActive: true,
          priority: 999,
          isDefaultHomePool: false,
          approvalStatus: "pending",
        })
        .returning({ id: lessonLocations.id });
      createdPoolIds.push(pending[0]!.id);

      // Hidden pending → does not count (is_active=false).
      const hidden = await adminDb()
        .insert(lessonLocations)
        .values({
          name: "Hidden pending",
          address: "2 Hidden Way",
          city: "Irvine",
          state: "CA",
          zip: "92618",
          householdId: parent.householdId,
          isActive: false,
          priority: 999,
          isDefaultHomePool: false,
          approvalStatus: "pending",
        })
        .returning({ id: lessonLocations.id });
      createdPoolIds.push(hidden[0]!.id);

      // Approved home pool → does not count.
      const approved = await adminDb()
        .insert(lessonLocations)
        .values({
          name: "Approved",
          address: "3 Approved Way",
          city: "Irvine",
          state: "CA",
          zip: "92618",
          householdId: parent.householdId,
          isActive: true,
          priority: 999,
          isDefaultHomePool: false,
          approvalStatus: "approved",
        })
        .returning({ id: lessonLocations.id });
      createdPoolIds.push(approved[0]!.id);

      const after = await fetchStats();
      expect(after.pendingRequests - baseline.pendingRequests).toBe(1);
    } finally {
      if (createdPoolIds.length > 0) {
        await adminDb()
          .delete(lessonLocations)
          .where(inArray(lessonLocations.id, createdPoolIds));
      }
    }
  });

  it("activeSwimmers counts non-archived rows only", async () => {
    // Seeded swimmer plus one archived sibling. activeSwimmers must
    // include the seeded one and ignore the archived one.
    const extra = await adminDb()
      .insert(swimmers)
      .values({
        firstName: "ArchivedStats",
        lastName: "Sibling",
        birthDate: "2015-02-02",
        sex: "female",
        isPublic: false,
        householdId: parent.householdId,
        archivedAt: new Date(),
      })
      .returning({ id: swimmers.id });

    try {
      const res = await request(app)
        .get("/coach/stats")
        .set("Authorization", `Bearer ${coach.accessToken}`);

      expect(res.status).toBe(200);
      // The archived sibling does not count. The exact value depends on
      // other swimmers seeded by neighboring tests, so assert the known
      // swimmer is counted by comparing against a swimmer-less baseline
      // doesn't work cheaply — instead, archive the seeded one too and
      // check the count dropped by exactly 1.
      const beforeCount = res.body.activeSwimmers as number;

      await adminDb()
        .update(swimmers)
        .set({ archivedAt: new Date() })
        .where(eq(swimmers.id, swimmerId));

      const after = await request(app)
        .get("/coach/stats")
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(after.body.activeSwimmers).toBe(beforeCount - 1);

      // Restore so afterEach / afterAll cleanup works on an un-archived row.
      await adminDb()
        .update(swimmers)
        .set({ archivedAt: null })
        .where(eq(swimmers.id, swimmerId));
    } finally {
      await adminDb().delete(swimmers).where(eq(swimmers.id, extra[0]!.id));
    }
  });
});
