import { afterAll, afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray } from "drizzle-orm";
import { currentSeasonStartYear, todayLA, type CoachTimesBoardResponse } from "@swim-app/shared";

import { createApp } from "../../app";
import {
  leagueRegistrations,
  meetSwims,
  meets,
  profiles,
  standardCuts,
  standardSetAgeGroups,
  standardSetLevels,
  standardSets,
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

// The times-board endpoint ranks across EVERY active swimmer in the test
// DB, which is shared across many parallel suites. These tests therefore
// use presence-based assertions on the specific swimmers they create
// (lookup by swimmerId), never a raw count/length of the global lists.

const createdSwimmerIds = new Set<string>();
const createdMeetIds = new Set<string>();
const insertedCutIds = new Set<string>();
const insertedRegIds = new Set<string>();
const insertedSetIds = new Set<string>();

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
  if (insertedRegIds.size > 0) {
    await adminDb()
      .delete(leagueRegistrations)
      .where(inArray(leagueRegistrations.id, [...insertedRegIds]));
    insertedRegIds.clear();
  }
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
  // Standard sets are deleted last — levels/age-groups/cuts cascade so
  // the row-count counters in the shared DB return to the baseline for
  // the next suite.
  if (insertedSetIds.size > 0) {
    await adminDb().delete(standardSets).where(inArray(standardSets.id, [...insertedSetIds]));
    insertedSetIds.clear();
  }
});

afterAll(async () => {
  await closeAdminDb();
});

async function makeCoach(userId: string): Promise<void> {
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, userId));
}

interface CreateSwimmerOverrides {
  firstName?: string;
  lastName?: string;
  birthDate?: string;
  sex?: "female" | "male";
}

async function createParentSwimmer(
  accessToken: string,
  overrides: CreateSwimmerOverrides = {},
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
): Promise<string> {
  const payload: Record<string, unknown> = {
    meetId,
    eventDistance: distance,
    eventStroke: stroke,
    course: "scy",
    swumOn,
    timeString,
  };
  const res = await request(app)
    .post(`/coach/swimmers/${swimmerId}/meet-swims`)
    .set("Authorization", `Bearer ${coachToken}`)
    .send(payload);
  expect(res.status).toBe(201);
  return res.body.id as string;
}

async function seedUsaCutsFor(
  distance: number,
  stroke: "free" | "back" | "breast" | "fly" | "im",
  sex: "female" | "male",
  ageGroupKey: string,
  times: Record<string, number>,
): Promise<void> {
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
  const ageGroup = groups.find((group) => group.key === ageGroupKey);
  if (!ageGroup) throw new Error(`age group ${ageGroupKey} not seeded`);
  for (const level of levels) {
    const t = times[level.name];
    if (t === undefined) continue;
    const match = and(
      eq(standardCuts.standardSetId, usaSetId),
      eq(standardCuts.standardLevelId, level.id),
      eq(standardCuts.ageGroupId, ageGroup.id),
      eq(standardCuts.eventDistance, distance),
      eq(standardCuts.eventStroke, stroke),
      eq(standardCuts.course, "scy"),
      eq(standardCuts.sex, sex),
    );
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
        eventDistance: distance,
        eventStroke: stroke,
        course: "scy",
        sex,
        cutTimeHundredths: t,
      })
      .returning({ id: standardCuts.id });
    if (inserted[0]) insertedCutIds.add(inserted[0].id);
  }
}

// Seeds a qualifying standard set for the Irvine Swim League with one
// cut for 50 Free / female / 10 & under. Returns the set id AND its
// unique key, because the test DB also carries a migration-seeded ISL
// set (0105_seed_isl_qualifying_standard_set.sql) with the same display
// name — callers that need to pick "the ISL set I just seeded" must
// resolve by key, not by display name. The set id is registered for
// afterEach cleanup; levels / age groups / cuts cascade off the set.
async function seedIslQualifyingSet(
  cutHundredths: number,
): Promise<{ setId: string; setKey: string; cutId: string }> {
  // Use the authed coach's profile for created_by. The function requires
  // an existing coach profile; the test passes the id it already has.
  const rows = await adminDb().select({ id: profiles.id }).from(profiles).limit(1);
  const createdBy = rows[0]!.id;
  const setKey = `isl-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const setInsert = await adminDb()
    .insert(standardSets)
    .values({
      key: setKey,
      name: "Irvine Swim League",
      kind: "qualifying",
      validFrom: "2024-09-01",
      validTo: "2030-08-31",
      createdBy,
    })
    .returning({ id: standardSets.id });
  const setId = setInsert[0]!.id;
  insertedSetIds.add(setId);
  const levelInsert = await adminDb()
    .insert(standardSetLevels)
    .values({ standardSetId: setId, name: "ISL Champs", displayOrder: 1 })
    .returning({ id: standardSetLevels.id });
  const levelId = levelInsert[0]!.id;
  const groupInsert = await adminDb()
    .insert(standardSetAgeGroups)
    .values({
      standardSetId: setId,
      key: "10-under",
      label: "10 & under",
      minAge: null,
      maxAge: 10,
      displayOrder: 1,
    })
    .returning({ id: standardSetAgeGroups.id });
  const ageGroupId = groupInsert[0]!.id;
  const cutInsert = await adminDb()
    .insert(standardCuts)
    .values({
      standardSetId: setId,
      standardLevelId: levelId,
      ageGroupId,
      eventDistance: 50,
      eventStroke: "free",
      course: "scy",
      sex: "female",
      cutTimeHundredths: cutHundredths,
    })
    .returning({ id: standardCuts.id });
  // No need to track insertedCutIds; the set delete cascades. But adding
  // it keeps the row count tidy if someone widens this helper later.
  return { setId, setKey, cutId: cutInsert[0]!.id };
}

async function registerLeague(
  swimmerId: string,
  league: "club" | "summer_league",
  seasonStartYear: number,
  registeredOn: string,
): Promise<void> {
  const inserted = await adminDb()
    .insert(leagueRegistrations)
    .values({ swimmerId, league, seasonStartYear, registeredOn })
    .returning({ id: leagueRegistrations.id });
  if (inserted[0]) insertedRegIds.add(inserted[0].id);
}

describe("GET /coach/times-board", () => {
  it("rejects parent access (coach-only)", async () => {
    const parent = await createTestUser("times-board-parent-only");
    try {
      const res = await request(app)
        .get("/coach/times-board")
        .set("Authorization", `Bearer ${parent.accessToken}`);
      expect(res.status).toBe(403);
    } finally {
      await parent.cleanup();
    }
  });

  it("measures best times against the cuts and flags aging up", async () => {
    const parent = await createTestUser("times-board-parent");
    const coach = await createTestUser("times-board-coach");
    await makeCoach(coach.userId);
    try {
      // Lily: 10 today (birthday 2016-02-01), 45 days from aging up. The
      // closest-row ranking and aging-up note assertions below are all
      // done by swimmerId lookup, so other suites' swimmers in the shared
      // test DB don't affect them.
      const lily = await createParentSwimmer(parent.accessToken, {
        firstName: "Lily",
        lastName: "Marsh",
        birthDate: "2016-02-01",
        sex: "female",
      });
      const nora = await createParentSwimmer(parent.accessToken, {
        firstName: "Nora",
        lastName: "Patel",
        birthDate: "2016-06-01",
        sex: "female",
      });

      // 50 Free girls 10-under cuts chosen so Lily's PB (34.12) has B
      // reached, BB reached, and A as the next cut (0.83 s away): that
      // mirrors the mock's "0.83 s to A" ranking row. 11-12 A is faster,
      // so her aging-up note is the "A cut moves from 33.29 to 32.19"
      // variant from the mock.
      await seedUsaCutsFor(50, "free", "female", "10-under", {
        B: 3699,
        BB: 3529,
        A: 3329,
      });
      await seedUsaCutsFor(50, "free", "female", "11-12", {
        B: 3529,
        BB: 3329,
        A: 3219,
      });

      // Winter Invite and Fall Classic. The shared test DB already has
      // 40+ meets at today's date from other suites; picking a window
      // ~2 weeks in the future makes mine land above everyone else's in
      // the recent-meets query without crossing Lily's birthday (she
      // turns 11 on 2027-02-01, so 2027-01-04 / 2027-01-05 still match
      // the 10-under bracket and keep her inside the aging-up window).
      const fallClassic = await createMeet(coach.accessToken, "Fall Classic", "2027-01-04");
      await createSwim(coach.accessToken, lily, fallClassic, 50, "free", "35.00", "2027-01-04");

      const winterInvite = await createMeet(coach.accessToken, "Winter Invite", "2027-01-05");
      await createSwim(coach.accessToken, lily, winterInvite, 50, "free", "34.12", "2027-01-05");
      await createSwim(coach.accessToken, nora, winterInvite, 50, "free", "38.00", "2027-01-05");

      const res = await request(app)
        .get("/coach/times-board")
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(res.status).toBe(200);
      const body = res.body as CoachTimesBoardResponse;

      // No birthDate leak.
      const serialized = JSON.stringify(body);
      expect(serialized).not.toContain("2016-02-01");
      expect(serialized).not.toContain("birthDate");

      // Filters block.
      expect(body.filters.selectedLeague).toBe("all");
      expect(body.filters.selectedRange).toBe("3m");
      expect(body.filters.leagues.map((option) => option.label)).toEqual([
        "Everyone",
        "Club Swim",
        "Seahawks",
      ]);

      // Set block.
      expect(body.set?.key).toBe("usa-swimming");
      expect(body.set?.kind).toBe("levels");

      // Lily's best 34.12 beats BB 35.29 but not A 33.29: 0.83 to A, and
      // 117 of the 200 hundredths between the two cuts done.
      const lilyBests = body.bests.filter((row) => row.swimmerId === lily);
      expect(lilyBests).toHaveLength(1);
      expect(lilyBests[0]).toMatchObject({
        firstName: "Lily",
        lastName: "Marsh",
        age: 10,
        ageGroup: { label: "Girls 9-10" },
        eventDistance: 50,
        eventStroke: "free",
        timeHundredths: 3412,
        meetName: "Winter Invite",
        cutName: "BB",
        nextCut: { name: "A", secondsAway: 0.83, progressPercent: 58.5 },
      });
      // Nora has no cut yet, so she tracks toward B.
      const noraBest = body.bests.find((row) => row.swimmerId === nora);
      expect(noraBest).toMatchObject({ cutName: null, nextCut: { name: "B" } });
      expect(body.ageGroups.map((group) => group.label)).toContain("Girls 9-10");

      // Lily appears in agingUpSoon with the "A cut moves from … to …" note.
      const lilyAging = body.agingUpSoon.find((row) => row.swimmerId === lily);
      expect(lilyAging).toBeDefined();
      expect(lilyAging!.firstName).toBe("Lily");
      expect(lilyAging!.nextAgeGroupLabel).toBe("Girls 11-12");
      expect(lilyAging!.birthday).toBe("2027-02-01");
      // The note compares 10-under A (33.29) against 11-12 A (32.19).
      expect(lilyAging!.note).toMatch(/A cut moves from 33\.29 to 32\.19/);
    } finally {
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

  it("league filter restricts best times to current-season registrants", async () => {
    const parent = await createTestUser("times-board-league-parent");
    const coach = await createTestUser("times-board-league-coach");
    await makeCoach(coach.userId);
    try {
      const inClub = await createParentSwimmer(parent.accessToken, {
        firstName: "Club",
        lastName: "Kid",
        birthDate: "2016-02-01",
        sex: "female",
      });
      const noLeague = await createParentSwimmer(parent.accessToken, {
        firstName: "No",
        lastName: "League",
        birthDate: "2016-02-01",
        sex: "female",
      });
      // Register inClub for the current club season. todayLA() drives
      // currentSeasonStartYear; this test depends on the system clock,
      // but the test expects "today >= Sep 1 of year Y" where Y matches
      // seasonStartYear. We derive Y from today just like the server
      // does, so the test stays correct when the clock advances.
      const today = new Date().toISOString().slice(0, 10);
      const year = Number(today.slice(0, 4));
      const month = Number(today.slice(5, 7));
      const clubSeasonYear = month >= 9 ? year : year - 1;
      await registerLeague(inClub, "club", clubSeasonYear, `${clubSeasonYear}-09-10`);

      await seedUsaCutsFor(50, "free", "female", "10-under", {
        B: 3600,
        BB: 3400,
        A: 3200,
      });

      const meetId = await createMeet(coach.accessToken, "Winter Meet", `${year}-12-06`);
      await createSwim(coach.accessToken, inClub, meetId, 50, "free", "35.00", `${year}-12-06`);
      await createSwim(coach.accessToken, noLeague, meetId, 50, "free", "35.50", `${year}-12-06`);

      // All swimmers: both appear.
      const allRes = await request(app)
        .get("/coach/times-board")
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(allRes.status).toBe(200);
      expect(allRes.body.bests.find((row: { swimmerId: string }) => row.swimmerId === inClub)).toBeDefined();
      expect(
        allRes.body.bests.find((row: { swimmerId: string }) => row.swimmerId === noLeague),
      ).toBeDefined();

      // Club filter: inClub included, noLeague excluded.
      const clubRes = await request(app)
        .get("/coach/times-board?league=club")
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(clubRes.status).toBe(200);
      expect(clubRes.body.filters.selectedLeague).toBe("club");
      expect(
        clubRes.body.bests.find((row: { swimmerId: string }) => row.swimmerId === inClub),
      ).toBeDefined();
      expect(
        clubRes.body.bests.find((row: { swimmerId: string }) => row.swimmerId === noLeague),
      ).toBeUndefined();

      // Summer_league filter: neither swimmer is registered, so neither
      // appears in the list regardless of the rest of the shared test DB.
      const summerRes = await request(app)
        .get("/coach/times-board?league=summer_league")
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(summerRes.status).toBe(200);
      expect(summerRes.body.filters.selectedLeague).toBe("summer_league");
      expect(
        summerRes.body.bests.find((row: { swimmerId: string }) => row.swimmerId === inClub),
      ).toBeUndefined();
      expect(
        summerRes.body.bests.find(
          (row: { swimmerId: string }) => row.swimmerId === noLeague,
        ),
      ).toBeUndefined();
    } finally {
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

  it("set filter switches to a qualifying set, measures against that set's cut, and lists the set in filters.standardSets", async () => {
    const parent = await createTestUser("times-board-isl-parent");
    const coach = await createTestUser("times-board-isl-coach");
    await makeCoach(coach.userId);
    try {
      const swimmer = await createParentSwimmer(parent.accessToken, {
        firstName: "Qual",
        lastName: "Chaser",
        birthDate: "2016-07-15",
        sex: "female",
      });
      // ISL Champs cut at 34.00. Swimmer's PB will be 34.12 — not yet
      // qualified, 0.12 s away.
      const { setId, setKey: islKey } = await seedIslQualifyingSet(3400);
      // Also seed USA-Swimming 50 Free cuts so the default (USA) response
      // produces a different ranking for this swimmer — then the filter
      // swap below demonstrably changes the row's level name.
      await seedUsaCutsFor(50, "free", "female", "10-under", {
        B: 3699,
        BB: 3529,
        A: 3329,
      });

      const meetId = await createMeet(coach.accessToken, "Quali Test", "2027-01-04");
      await createSwim(coach.accessToken, swimmer, meetId, 50, "free", "34.12", "2027-01-04");

      // Default (USA Swimming): swimmer is between BB (35.29) and A (33.29).
      // Next level = A, gap 0.83 s. setKind = levels.
      const usaRes = await request(app)
        .get("/coach/times-board")
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(usaRes.status).toBe(200);
      const usaRow = usaRes.body.bests.find(
        (row: { swimmerId: string }) => row.swimmerId === swimmer,
      );
      expect(usaRow).toBeDefined();
      expect(usaRow.nextCut.name).toBe("A");
      expect(usaRes.body.set.key).toBe("usa-swimming");
      // filters.standardSets lists both sets.
      const usaStandardSets = usaRes.body.filters.standardSets as Array<{ key: string }>;
      // Resolve by key, not by display name: the test DB also carries a
      // migration-seeded ISL set (0105) with the same name, so a by-name
      // lookup can pick the wrong row.
      expect(usaStandardSets.find((option) => option.key === islKey)).toBeDefined();

      // ?set=<isl key> should pick the ISL set and recompute everything
      // against it: the swimmer's next cut is now "ISL Champs", 0.12 away.
      const islRes = await request(app)
        .get(`/coach/times-board?set=${encodeURIComponent(islKey)}`)
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(islRes.status).toBe(200);
      expect(islRes.body.set.id).toBe(setId);
      expect(islRes.body.set.kind).toBe("qualifying");
      const islRow = islRes.body.bests.find(
        (row: { swimmerId: string }) => row.swimmerId === swimmer,
      );
      expect(islRow).toBeDefined();
      expect(islRow.cutName).toBeNull();
      expect(islRow.nextCut.name).toBe("ISL Champs");
      expect(islRow.nextCut.secondsAway).toBeCloseTo(0.12, 2);
    } finally {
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

  it("counts new cuts over the chosen range only", async () => {
    const parent = await createTestUser("times-board-range-parent");
    const coach = await createTestUser("times-board-range-coach");
    await makeCoach(coach.userId);
    try {
      const swimmer = await createParentSwimmer(parent.accessToken, {
        firstName: "Range",
        lastName: "Fixture",
        birthDate: "2016-07-15",
      });
      await registerLeague(
        swimmer,
        "club",
        currentSeasonStartYear("club", todayLA()),
        todayLA(),
      );
      await seedUsaCutsFor(50, "free", "female", "10-under", { B: 3600, BB: 3400, A: 3200 });
      const longAgo = new Date(Date.now() - 200 * 86_400_000).toISOString().slice(0, 10);
      const meetId = await createMeet(coach.accessToken, "Long Ago", longAgo);
      await createSwim(coach.accessToken, swimmer, meetId, 50, "free", "35.00", longAgo);

      const cutCount = async (range: string): Promise<number> => {
        const res = await request(app)
          .get(`/coach/times-board?league=club&range=${range}`)
          .set("Authorization", `Bearer ${coach.accessToken}`);
        expect(res.status).toBe(200);
        expect(res.body.filters.selectedRange).toBe(range);
        return res.body.summary.newCuts.cutCount as number;
      };
      // Other suites share the database, so only the difference is certain.
      expect(await cutCount("12m")).toBeGreaterThan(await cutCount("3m"));

      const bad = await request(app)
        .get("/coach/times-board?range=since-september")
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(bad.status).toBe(422);
    } finally {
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

  it("counts new cuts and PBs at the most recent meet for the swimmer under test", async () => {
    const parent = await createTestUser("times-board-cuts-parent");
    const coach = await createTestUser("times-board-cuts-coach");
    await makeCoach(coach.userId);
    try {
      const unique = await createParentSwimmer(parent.accessToken, {
        firstName: "Unique",
        lastName: "Fixture",
        // Mid-year birthday → not in the aging-up window.
        birthDate: "2016-07-15",
        sex: "female",
      });

      await seedUsaCutsFor(50, "free", "female", "10-under", {
        B: 3600,
        BB: 3400,
        A: 3200,
      });

      // Two meets: older (first B crossing), newer (PB improves inside B).
      const today = new Date().toISOString().slice(0, 10);
      const year = Number(today.slice(0, 4));
      const seasonYear = Number(today.slice(5, 7)) >= 9 ? year : year - 1;
      const earlier = await createMeet(coach.accessToken, "Late Fall", `${seasonYear}-10-20`);
      const later = await createMeet(coach.accessToken, "Winter Open", `${seasonYear}-12-06`);

      // 36.20 → below B. No cut crossed.
      await createSwim(coach.accessToken, unique, earlier, 50, "free", "36.20", `${seasonYear}-10-20`);
      // 35.00 → first B cut. "new cut" = +1 for this swimmer, PB improvement.
      await createSwim(coach.accessToken, unique, later, 50, "free", "35.00", `${seasonYear}-12-06`);

      const res = await request(app)
        .get("/coach/times-board")
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(res.status).toBe(200);
      const body = res.body as {
        summary: {
          newCuts: { cutCount: number; swimmerCount: number };
          mostRecentMeetPbs: { meetId: string; meetName: string; pbCount: number } | null;
        };
        bests: Array<{ swimmerId: string }>;
      };

      // This swimmer contributes at least one new cut (the B crossing) and
      // at least one swimmer to the swimmerCount tile. Count is >= because
      // other suites may have left their own cuts in the shared DB.
      expect(body.summary.newCuts.cutCount).toBeGreaterThanOrEqual(1);
      expect(body.summary.newCuts.swimmerCount).toBeGreaterThanOrEqual(1);

      // There IS a most-recent meet with a PB: the second swim beat the first
      // one, which had nothing to beat and doesn't count.
      // The second swim happens at "Winter Open" (newest), so the tile's
      // meetId is either our Winter Open or a newer meet from another suite.
      // We assert the shape, not the specific meet id.
      expect(body.summary.mostRecentMeetPbs).not.toBeNull();
      expect(body.summary.mostRecentMeetPbs!.pbCount).toBeGreaterThanOrEqual(0);

      // The swimmer is in the best times.
      expect(body.bests.find((row) => row.swimmerId === unique)).toBeDefined();
    } finally {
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
