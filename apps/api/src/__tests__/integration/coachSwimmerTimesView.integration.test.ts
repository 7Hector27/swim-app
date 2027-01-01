import { afterAll, afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray } from "drizzle-orm";
import { createApp } from "../../app";
import {
  meetSwims,
  meets,
  profiles,
  standardCuts,
  standardSetAgeGroups,
  standardSetLevels,
} from "../../db/schema";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  hardDeleteSwimmer,
  usaStandardSetIdForTests,
} from "./helpers";

const logger = pino({ level: "silent" });
const app = createApp(logger);

const createdSwimmerIds = new Set<string>();
const createdMeetIds = new Set<string>();
const insertedCutIds = new Set<string>();

// Rows the test suite deleted while seeding its own fixture cuts. Restored
// verbatim on teardown so a dev or CI DB that has real USA Swimming cuts
// loaded (via scripts/standardsImport.ts) looks untouched after the tests
// finish.
interface SavedCutRow {
  standardSetId: string;
  standardLevelId: string;
  ageGroupId: string;
  eventDistance: number;
  eventStroke: "free" | "back" | "breast" | "fly" | "im";
  course: "scy" | "scm" | "lcm";
  sex: "female" | "male";
  cutTimeHundredths: number;
}
const removedCuts: SavedCutRow[] = [];

afterEach(async () => {
  if (insertedCutIds.size > 0) {
    await adminDb().delete(standardCuts).where(inArray(standardCuts.id, [...insertedCutIds]));
    insertedCutIds.clear();
  }
  if (removedCuts.length > 0) {
    await adminDb().insert(standardCuts).values(removedCuts);
    removedCuts.length = 0;
  }
  if (createdMeetIds.size > 0) {
    const meetIds = [...createdMeetIds];
    await adminDb().delete(meetSwims).where(inArray(meetSwims.meetId, meetIds));
    await adminDb().delete(meets).where(inArray(meets.id, meetIds));
    createdMeetIds.clear();
  }
  for (const swimmerId of createdSwimmerIds) {
    await hardDeleteSwimmer(swimmerId).catch(() => {});
  }
  createdSwimmerIds.clear();
});

afterAll(async () => {
  await closeAdminDb();
});

async function makeCoach(userId: string): Promise<void> {
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, userId));
}

async function createParentSwimmer(
  accessToken: string,
  overrides: Partial<{
    firstName: string;
    lastName: string;
    birthDate: string;
    sex: "female" | "male";
  }> = {},
): Promise<string> {
  const res = await request(app)
    .post("/swimmers")
    .set("Authorization", `Bearer ${accessToken}`)
    .send({
      firstName: overrides.firstName ?? "Times",
      lastName: overrides.lastName ?? "Tester",
      birthDate: overrides.birthDate ?? "2016-02-01",
      sex: overrides.sex ?? "female",
      isPublic: false,
      clubs: [],
    });
  expect(res.status).toBe(201);
  const swimmerId = res.body.id as string;
  createdSwimmerIds.add(swimmerId);
  return swimmerId;
}

async function createMeet(coachToken: string, name: string, startDate: string): Promise<string> {
  const res = await request(app)
    .post("/coach/meets")
    .set("Authorization", `Bearer ${coachToken}`)
    .send({ name, startDate, endDate: startDate, course: "scy" });
  expect(res.status).toBe(201);
  const meetId = res.body.id as string;
  createdMeetIds.add(meetId);
  return meetId;
}

async function createSwim(
  coachToken: string,
  swimmerId: string,
  meetId: string,
  distance: number,
  stroke: "free" | "back" | "breast" | "fly" | "im",
  timeString: string,
  swumOn: string,
  options: { isDq?: boolean; course?: "scy" | "scm" | "lcm" } = {},
): Promise<string> {
  const payload: Record<string, unknown> = {
    meetId,
    eventDistance: distance,
    eventStroke: stroke,
    course: options.course ?? "scy",
    swumOn,
  };
  if (options.isDq) {
    payload["isDq"] = true;
  } else {
    payload["timeString"] = timeString;
  }
  const res = await request(app)
    .post(`/coach/swimmers/${swimmerId}/meet-swims`)
    .set("Authorization", `Bearer ${coachToken}`)
    .send(payload);
  expect(res.status).toBe(201);
  return res.body.id as string;
}

// Seeds the USA Swimming 50 Free girls-10&under SCY cuts (B / BB / A / AA /
// AAA / AAAA) with an arithmetic ladder so the test can reason about gaps
// without baking in real motivational values (and so the test stays
// independent of whether the full standardsImport CSVs are loaded locally).
// Takes the boys' USA 50 free cuts for 10 and under away for one test. They go
// back on teardown with the other saved rows.
async function removeUsaCuts50FreeBoys10Under(usaSetId: string): Promise<void> {
  const ageGroups = await adminDb()
    .select({ id: standardSetAgeGroups.id })
    .from(standardSetAgeGroups)
    .where(
      and(
        eq(standardSetAgeGroups.standardSetId, usaSetId),
        eq(standardSetAgeGroups.key, "10-under"),
      ),
    );
  const removed = await adminDb()
    .delete(standardCuts)
    .where(
      and(
        eq(standardCuts.standardSetId, usaSetId),
        inArray(
          standardCuts.ageGroupId,
          ageGroups.map((ageGroup) => ageGroup.id),
        ),
        eq(standardCuts.eventDistance, 50),
        eq(standardCuts.eventStroke, "free"),
        eq(standardCuts.course, "scy"),
        eq(standardCuts.sex, "male"),
      ),
    )
    .returning({
      standardSetId: standardCuts.standardSetId,
      standardLevelId: standardCuts.standardLevelId,
      ageGroupId: standardCuts.ageGroupId,
      eventDistance: standardCuts.eventDistance,
      eventStroke: standardCuts.eventStroke,
      course: standardCuts.course,
      sex: standardCuts.sex,
      cutTimeHundredths: standardCuts.cutTimeHundredths,
    });
  removedCuts.push(...removed);
}

async function seedUsaCuts50FreeGirls10Under(): Promise<{ bHundredths: number; bbHundredths: number; aHundredths: number }> {
  const usaSetId = await usaStandardSetIdForTests();
  const [levels, groups] = await Promise.all([
    adminDb()
      .select({ id: standardSetLevels.id, name: standardSetLevels.name })
      .from(standardSetLevels)
      .where(eq(standardSetLevels.standardSetId, usaSetId)),
    adminDb()
      .select({ id: standardSetAgeGroups.id, key: standardSetAgeGroups.key })
      .from(standardSetAgeGroups)
      .where(eq(standardSetAgeGroups.standardSetId, usaSetId)),
  ]);
  const ageGroup = groups.find((group) => group.key === "10-under");
  if (!ageGroup) throw new Error("10-under age group not seeded for USA set");

  // Slowest first: B (3600) → AAAA (2600). 200-hundredths = 2.00 s per tier.
  const times: Record<string, number> = { B: 3600, BB: 3400, A: 3200, AA: 3000, AAA: 2800, AAAA: 2600 };
  for (const level of levels) {
    const t = times[level.name];
    if (t === undefined) continue;
    const match = and(
      eq(standardCuts.standardSetId, usaSetId),
      eq(standardCuts.standardLevelId, level.id),
      eq(standardCuts.ageGroupId, ageGroup.id),
      eq(standardCuts.eventDistance, 50),
      eq(standardCuts.eventStroke, "free"),
      eq(standardCuts.course, "scy"),
      eq(standardCuts.sex, "female"),
    );
    // Snapshot any real cut this test's seed is about to shadow, so we can
    // restore the exact row on teardown.
    const existing = await adminDb()
      .select({
        standardSetId: standardCuts.standardSetId,
        standardLevelId: standardCuts.standardLevelId,
        ageGroupId: standardCuts.ageGroupId,
        eventDistance: standardCuts.eventDistance,
        eventStroke: standardCuts.eventStroke,
        course: standardCuts.course,
        sex: standardCuts.sex,
        cutTimeHundredths: standardCuts.cutTimeHundredths,
      })
      .from(standardCuts)
      .where(match);
    for (const row of existing) {
      removedCuts.push(row);
    }
    await adminDb().delete(standardCuts).where(match);
    const inserted = await adminDb()
      .insert(standardCuts)
      .values({
        standardSetId: usaSetId,
        standardLevelId: level.id,
        ageGroupId: ageGroup.id,
        eventDistance: 50,
        eventStroke: "free",
        course: "scy",
        sex: "female",
        cutTimeHundredths: t,
      })
      .returning({ id: standardCuts.id });
    if (inserted[0]) insertedCutIds.add(inserted[0].id);
  }
  return { bHundredths: 3600, bbHundredths: 3400, aHundredths: 3200 };
}

describe("GET /coach/swimmers/:id/times-view", () => {
  it("returns per-course event cards with the right levels chip + progress bar + history, and does not leak birthDate", async () => {
    const parent = await createTestUser("times-view-parent");
    const coach = await createTestUser("times-view-coach");
    await makeCoach(coach.userId);
    try {
      // 10 & under girl today (2026-12-18): turned 10 on 2026-02-01.
      const swimmerId = await createParentSwimmer(parent.accessToken, {
        firstName: "Lily",
        lastName: "Marsh",
        birthDate: "2016-02-01",
        sex: "female",
      });

      await seedUsaCuts50FreeGirls10Under();
      // Pick a PB between BB (3400) and A (3200): 3412 (34.12). Expected
      // next=A, reached=BB, bar fills (3400-3412 = negative dropped? No,
      // dropped = 3400 - 3412 is negative! The PB is slower than BB. Wait
      // BB=3400 and A=3200. PB 3412 is slower than BB (3412 > 3400). So
      // reached=B, next=BB.
      // Three single-day meets so each swim's swumOn falls inside its
      // meet's [startDate, endDate] range.
      const opener = await createMeet(coach.accessToken, "Season Opener", "2026-09-13");
      const pumpkin = await createMeet(coach.accessToken, "Pumpkin Splash", "2026-10-25");
      const later = await createMeet(coach.accessToken, "Winter Invite", "2026-12-06");
      // Swim 1: 36.80 (3680) — slower than B (3600). No level reached.
      // Swim 2: 35.00 (3500) — crosses B for the first time → newCutLabel "B".
      // Swim 3: 34.12 (3412) — faster than BB (3400) is false (3412>3400),
      // so B still the highest level and PB is 3412.
      await createSwim(coach.accessToken, swimmerId, opener, 50, "free", "36.80", "2026-09-13");
      await createSwim(coach.accessToken, swimmerId, pumpkin, 50, "free", "35.00", "2026-10-25");
      await createSwim(coach.accessToken, swimmerId, later, 50, "free", "34.12", "2026-12-06");

      // Add a DQ swim at the later meet — should appear in history but
      // never shift the PB.
      await createSwim(coach.accessToken, swimmerId, later, 50, "back", "99.99", "2026-12-06", {
        isDq: true,
      });

      // An SCM swim too, so we can assert defaultCourse picks SCY (more).
      await createSwim(coach.accessToken, swimmerId, later, 50, "free", "40.00", "2026-12-06", {
        course: "scm",
      });

      const res = await request(app)
        .get(`/coach/swimmers/${swimmerId}/times-view`)
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(res.status).toBe(200);
      const body = res.body as {
        swimmer: { id: string; firstName: string; lastName: string; sex: string; ageTodayLabel: string | null };
        defaultCourse: "scy" | "scm" | "lcm";
        courses: Array<{
          course: "scy" | "scm" | "lcm";
          swimCount: number;
          sets: Array<{
            id: string;
            key: string;
            name: string;
            kind: "levels" | "qualifying";
            validFrom: string;
            validTo: string;
            ageGroupLabel: string | null;
            agingUp: { nextAgeGroupLabel: string; birthday: string } | null;
          }>;
          events: Array<{
            eventDistance: number;
            eventStroke: string;
            course: string;
            bestTimeHundredths: number | null;
            bestTimeString: string | null;
            bestMeetId: string | null;
            bestMeetName: string | null;
            bestSwumOn: string | null;
            perSet: Array<{
              setId: string;
              setKind: "levels" | "qualifying";
              hasCut: boolean;
              reachedLevelName: string | null;
              nextLevelName: string | null;
              secondsAwayToNext: number | null;
              progressPercent: number | null;
              qualifiedLevelName: string | null;
              secondsAwayToQualify: number | null;
              ladder: Array<{ levelName: string }>;
              chartCutLines: Array<{ levelName: string }>;
            }>;
            history: Array<{ swimId: string; isPb: boolean; isDq: boolean; newCutLabel: string | null }>;
          }>;
          focusEvents: Array<{ setId: string; eventDistance: number; label: string }>;
        }>;
      };

      // No birthDate leak anywhere.
      const serialized = JSON.stringify(body);
      expect(serialized).not.toContain("2016-02-01");
      expect(serialized).not.toContain("birthDate");

      // Swimmer header labels.
      expect(body.swimmer.firstName).toBe("Lily");
      expect(body.swimmer.lastName).toBe("Marsh");
      expect(body.swimmer.sex).toBe("female");
      expect(body.swimmer.ageTodayLabel).toBe("Girls 10 & under");

      // Default course is SCY (3 swims vs. 1 in SCM).
      expect(body.defaultCourse).toBe("scy");

      // Both SCY and SCM blocks are present.
      const scy = body.courses.find((course) => course.course === "scy");
      const scm = body.courses.find((course) => course.course === "scm");
      expect(scy).toBeDefined();
      expect(scm).toBeDefined();

      // ── SCY block ────────────────────────────────────────────────────
      // Age group label on the USA set chip comes through with sex prefix.
      const usaSet = scy!.sets.find((set) => set.key === "usa-swimming");
      expect(usaSet).toBeDefined();
      expect(usaSet!.ageGroupLabel).toBe("Girls 10 & under");
      expect(usaSet!.kind).toBe("levels");
      expect(usaSet!.validFrom <= usaSet!.validTo).toBe(true);
      // Aging-up chip: today is 2026-12-18, birthday is 2027-02-01 — 45
      // days away, inside the 60-day window. The chip reports the next
      // age group label.
      expect(usaSet!.agingUp).toEqual({
        nextAgeGroupLabel: "Girls 11-12",
        birthday: "2027-02-01",
      });

      // 50 Free event card.
      const fiftyFree = scy!.events.find(
        (event) => event.eventDistance === 50 && event.eventStroke === "free",
      );
      expect(fiftyFree).toBeDefined();
      expect(fiftyFree!.bestTimeHundredths).toBe(3412);
      expect(fiftyFree!.bestTimeString).toBe("34.12");

      const usaChip = fiftyFree!.perSet.find((chip) => chip.setId === usaSet!.id);
      expect(usaChip).toBeDefined();
      expect(usaChip!.hasCut).toBe(true);
      expect(usaChip!.reachedLevelName).toBe("B");
      expect(usaChip!.nextLevelName).toBe("BB");
      // The full ladder, slowest first, not just the lines near the best time.
      expect(usaChip!.ladder.map((line) => line.levelName).slice(0, 2)).toEqual(["B", "BB"]);
      expect(usaChip!.chartCutLines).toEqual(usaChip!.ladder.slice(0, 3));
      expect(usaChip!.secondsAwayToNext).toBeCloseTo(0.12, 2);
      // Progress bar: (3600 - 3412) dropped of (3600 - 3400) gap = 94%.
      expect(usaChip!.progressPercent).toBeCloseTo(94, 0);
      // Qualifying-set fields stay null for a levels-set chip.
      expect(usaChip!.qualifiedLevelName).toBeNull();
      expect(usaChip!.secondsAwayToQualify).toBeNull();

      // 50 Free history: three rows newest-first.
      expect(fiftyFree!.history).toHaveLength(3);
      const history50Free = fiftyFree!.history;
      expect(history50Free[0]?.isPb).toBe(true); // 34.12
      expect(history50Free[0]?.newCutLabel).toBeNull(); // still at B
      expect(history50Free[1]?.isPb).toBe(true); // 35.00 — PB at the time
      expect(history50Free[1]?.newCutLabel).toBe("B"); // first swim to clear B
      expect(history50Free[2]?.isPb).toBe(false); // 36.80 — first swim, nothing to beat
      expect(history50Free[2]?.newCutLabel).toBeNull(); // slower than B

      // 50 Back event: the swimmer only has a DQ row here. The card is
      // still rendered (header + DQ history), but every `best*` field is
      // null and there are no per-set chips because there's no PB to
      // match against.
      const fiftyBack = scy!.events.find(
        (event) => event.eventDistance === 50 && event.eventStroke === "back",
      );
      expect(fiftyBack).toBeDefined();
      expect(fiftyBack!.bestTimeHundredths).toBeNull();
      expect(fiftyBack!.bestTimeString).toBeNull();
      expect(fiftyBack!.bestMeetId).toBeNull();
      expect(fiftyBack!.bestMeetName).toBeNull();
      expect(fiftyBack!.bestSwumOn).toBeNull();
      expect(fiftyBack!.perSet).toEqual([]);
      expect(fiftyBack!.history).toHaveLength(1);
      expect(fiftyBack!.history[0]?.isDq).toBe(true);
      expect(fiftyBack!.history[0]?.isPb).toBe(false);

      // Focus events: 50 Free appears with a label referencing BB (next).
      const focus = scy!.focusEvents.find(
        (entry) => entry.eventDistance === 50 && entry.setId === usaSet!.id,
      );
      expect(focus).toBeDefined();
      expect(focus!.label).toMatch(/to BB/);
    } finally {
      // Meets reference profiles.created_by; clean them (plus their swims)
      // before user cleanup to avoid a FK violation on the coach's delete.
      if (createdMeetIds.size > 0) {
        const meetIds = [...createdMeetIds];
        await adminDb().delete(meetSwims).where(inArray(meetSwims.meetId, meetIds));
        await adminDb().delete(meets).where(inArray(meets.id, meetIds));
        createdMeetIds.clear();
      }
      await parent.cleanup();
      await coach.cleanup();
    }
  });

  it("renders a muted 'no cut' chip when the swimmer's age group has no cut for the event in the set", async () => {
    const parent = await createTestUser("times-view-nocut-parent");
    const coach = await createTestUser("times-view-nocut-coach");
    await makeCoach(coach.userId);
    try {
      const swimmerId = await createParentSwimmer(parent.accessToken, {
        firstName: "Riley",
        lastName: "Cole",
        birthDate: "2018-01-01", // 10-under until 2029
        sex: "male",
      });
      // Seed USA 50 Free girls 10-under cuts only, not boys. The male
      // swimmer will match the 10-under age group but get hasCut=false
      // because no cuts exist for his sex at these events in the set.
      const usaSetId = await usaStandardSetIdForTests();
      await seedUsaCuts50FreeGirls10Under();
      await removeUsaCuts50FreeBoys10Under(usaSetId);
      const meetId = await createMeet(coach.accessToken, "Winter Meet", "2026-12-06");
      await createSwim(coach.accessToken, swimmerId, meetId, 50, "free", "40.00", "2026-12-06");

      const res = await request(app)
        .get(`/coach/swimmers/${swimmerId}/times-view`)
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(res.status).toBe(200);
      const body = res.body as {
        courses: Array<{
          course: string;
          events: Array<{
            eventDistance: number;
            eventStroke: string;
            perSet: Array<{ setId: string; hasCut: boolean; reachedLevelName: string | null }>;
          }>;
        }>;
      };
      const scy = body.courses.find((course) => course.course === "scy");
      expect(scy).toBeDefined();
      const fiftyFree = scy!.events.find(
        (event) => event.eventDistance === 50 && event.eventStroke === "free",
      );
      expect(fiftyFree).toBeDefined();
      const usaChip = fiftyFree!.perSet.find((chip) => chip.setId === usaSetId);
      expect(usaChip).toBeDefined();
      expect(usaChip!.hasCut).toBe(false);
      expect(usaChip!.reachedLevelName).toBeNull();
    } finally {
      // Meets reference profiles.created_by; clean them (plus their swims)
      // before user cleanup to avoid a FK violation on the coach's delete.
      if (createdMeetIds.size > 0) {
        const meetIds = [...createdMeetIds];
        await adminDb().delete(meetSwims).where(inArray(meetSwims.meetId, meetIds));
        await adminDb().delete(meets).where(inArray(meets.id, meetIds));
        createdMeetIds.clear();
      }
      await parent.cleanup();
      await coach.cleanup();
    }
  });

  it("returns an empty courses array (but still SCY default) when the swimmer has no swims", async () => {
    const parent = await createTestUser("times-view-empty-parent");
    const coach = await createTestUser("times-view-empty-coach");
    await makeCoach(coach.userId);
    try {
      const swimmerId = await createParentSwimmer(parent.accessToken);
      const res = await request(app)
        .get(`/coach/swimmers/${swimmerId}/times-view`)
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(res.status).toBe(200);
      expect(res.body.defaultCourse).toBe("scy");
      expect(res.body.courses).toEqual([]);
    } finally {
      // Meets reference profiles.created_by; clean them (plus their swims)
      // before user cleanup to avoid a FK violation on the coach's delete.
      if (createdMeetIds.size > 0) {
        const meetIds = [...createdMeetIds];
        await adminDb().delete(meetSwims).where(inArray(meetSwims.meetId, meetIds));
        await adminDb().delete(meets).where(inArray(meets.id, meetIds));
        createdMeetIds.clear();
      }
      await parent.cleanup();
      await coach.cleanup();
    }
  });

  it("does not render an aging-up chip when the next birthday is more than 60 days away", async () => {
    const parent = await createTestUser("times-view-noaging-parent");
    const coach = await createTestUser("times-view-noaging-coach");
    await makeCoach(coach.userId);
    try {
      // Today 2026-12-18, birthday 2027-06-01 is ~165 days out.
      const swimmerId = await createParentSwimmer(parent.accessToken, {
        firstName: "Nova",
        lastName: "Park",
        birthDate: "2016-06-01",
        sex: "female",
      });
      const meetId = await createMeet(coach.accessToken, "Fall Classic", "2026-10-15");
      await createSwim(coach.accessToken, swimmerId, meetId, 50, "free", "40.00", "2026-10-15");

      const res = await request(app)
        .get(`/coach/swimmers/${swimmerId}/times-view`)
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(res.status).toBe(200);
      const body = res.body as {
        courses: Array<{ sets: Array<{ key: string; agingUp: unknown }> }>;
      };
      const usaSet = body.courses[0]?.sets.find((set) => set.key === "usa-swimming");
      expect(usaSet).toBeDefined();
      expect(usaSet!.agingUp).toBeNull();
    } finally {
      // Meets reference profiles.created_by; clean them (plus their swims)
      // before user cleanup to avoid a FK violation on the coach's delete.
      if (createdMeetIds.size > 0) {
        const meetIds = [...createdMeetIds];
        await adminDb().delete(meetSwims).where(inArray(meetSwims.meetId, meetIds));
        await adminDb().delete(meets).where(inArray(meets.id, meetIds));
        createdMeetIds.clear();
      }
      await parent.cleanup();
      await coach.cleanup();
    }
  });
});
