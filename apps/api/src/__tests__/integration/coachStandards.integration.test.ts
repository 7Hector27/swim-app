import { afterAll, afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray } from "drizzle-orm";
import { StandardsByAgeGroupResponseSchema } from "@swim-app/shared";
import { createApp } from "../../app";
import {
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
  usaStandardSetIdForTests,
} from "./helpers";

const logger = pino({ level: "silent" });
const app = createApp(logger);

// The test DB is shared across suites and already seeded with the full
// usa-swimming cut data by `pnpm db:test:sync-catalog`. Each test picks a
// unique slice (event / age group / sex) + a fresh set of cut rows for
// that slice (removing the seeded copies first, restoring them at teardown)
// so parallel runs don't trip each other. ISL-style qualifying sets are
// per-test ephemera: created in setup, cascade-deleted in afterEach.

const insertedSetIds = new Set<string>();
const insertedCutIds = new Set<string>();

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
const slicesToRestore: SavedCutRow[][] = [];

afterEach(async () => {
  // Delete our test cuts first; audit rows cascade. Then re-insert the
  // originals we stashed at test start. Finally, drop any ephemeral sets
  // (ISL fixtures) — their cuts + audit cascade automatically.
  if (insertedCutIds.size > 0) {
    await adminDb().delete(standardCuts).where(inArray(standardCuts.id, [...insertedCutIds]));
    insertedCutIds.clear();
  }
  for (const slice of slicesToRestore) {
    if (slice.length > 0) {
      await adminDb().insert(standardCuts).values(slice);
    }
  }
  slicesToRestore.length = 0;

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

interface SeededSlice {
  ageGroupId: string;
  cutsByLevelName: Record<string, { id: string; cutTimeHundredths: number }>;
}

// Replaces the slice `(usa, 10-under, scy, sex, event)` with six fixed B..AAAA
// cuts so the test knows the exact starting shape. The pre-existing rows for
// that slice (loaded from the real USA Swimming CSV) are stashed and restored
// in afterEach, keeping the shared DB whole for the next suite.
async function replaceUsaSliceWithKnownCuts(args: {
  eventDistance: number;
  eventStroke: "free" | "back" | "breast" | "fly" | "im";
  sex: "female" | "male";
  cuts: { B: number; BB: number; A: number; AA: number; AAA: number; AAAA: number };
}): Promise<SeededSlice> {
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
  if (!ageGroup) throw new Error("10-under age group not seeded");

  const sliceMatch = and(
    eq(standardCuts.standardSetId, usaSetId),
    eq(standardCuts.ageGroupId, ageGroup.id),
    eq(standardCuts.eventDistance, args.eventDistance),
    eq(standardCuts.eventStroke, args.eventStroke),
    eq(standardCuts.course, "scy"),
    eq(standardCuts.sex, args.sex),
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
    .where(sliceMatch);
  slicesToRestore.push(existing);
  await adminDb().delete(standardCuts).where(sliceMatch);

  const cutsByLevelName: Record<string, { id: string; cutTimeHundredths: number }> = {};
  for (const levelName of ["B", "BB", "A", "AA", "AAA", "AAAA"] as const) {
    const level = levels.find((row) => row.name === levelName);
    if (!level) throw new Error(`level ${levelName} not seeded`);
    const inserted = await adminDb()
      .insert(standardCuts)
      .values({
        standardSetId: usaSetId,
        standardLevelId: level.id,
        ageGroupId: ageGroup.id,
        eventDistance: args.eventDistance,
        eventStroke: args.eventStroke,
        course: "scy",
        sex: args.sex,
        cutTimeHundredths: args.cuts[levelName],
      })
      .returning({ id: standardCuts.id });
    const cutId = inserted[0]!.id;
    insertedCutIds.add(cutId);
    cutsByLevelName[levelName] = {
      id: cutId,
      cutTimeHundredths: args.cuts[levelName],
    };
  }
  return { ageGroupId: ageGroup.id, cutsByLevelName };
}

async function seedIslQualifyingSet(
  createdBy: string,
  cutHundredths: number,
): Promise<{ setId: string; cutId: string; levelName: string; ageGroupKey: string }> {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const setInsert = await adminDb()
    .insert(standardSets)
    .values({
      key: `isl-standards-test-${suffix}`,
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
  return { setId, cutId: cutInsert[0]!.id, levelName: "ISL Champs", ageGroupKey: "10-under" };
}

describe("/coach/standards", () => {
  it("returns a slice's cuts, slowest level first", async () => {
    const coach = await createTestUser("coach-standards-grid");
    try {
      await makeCoach(coach.userId);
      const cuts = { B: 4000, BB: 3800, A: 3600, AA: 3400, AAA: 3200, AAAA: 3000 };
      const { ageGroupId } = await replaceUsaSliceWithKnownCuts({
        eventDistance: 50,
        eventStroke: "fly",
        sex: "male",
        cuts,
      });
      const res = await request(app)
        .get("/coach/standards")
        .query({
          setId: await usaStandardSetIdForTests(),
          course: "scy",
          ageGroupId,
          sex: "male",
        })
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(res.status).toBe(200);
      const levels = res.body.levels as Array<{ id: string; name: string }>;
      expect(levels.map((level) => level.name)).toEqual(Object.keys(cuts));
      const row = (
        res.body.rows as Array<{
          eventLabel: string;
          cellsByLevelId: Record<string, { cutTimeString: string }>;
        }>
      ).find((option) => option.eventLabel === "50 Fly");
      expect(levels.map((level) => row?.cellsByLevelId[level.id]?.cutTimeString)).toEqual([
        "40.00",
        "38.00",
        "36.00",
        "34.00",
        "32.00",
        "30.00",
      ]);
    } finally {
      await coach.cleanup();
    }
  });

  it("returns every age group of a qualifying set, girls and boys apart", async () => {
    const coach = await createTestUser("coach-standards-by-age");
    try {
      await makeCoach(coach.userId);
      const { setId } = await seedIslQualifyingSet(coach.userId, 3300);
      const [level] = await adminDb()
        .select({ id: standardSetLevels.id })
        .from(standardSetLevels)
        .where(eq(standardSetLevels.standardSetId, setId));
      const [teens] = await adminDb()
        .insert(standardSetAgeGroups)
        .values({
          standardSetId: setId,
          key: "11-12",
          label: "11-12",
          minAge: 11,
          maxAge: 12,
          displayOrder: 2,
        })
        .returning({ id: standardSetAgeGroups.id });
      const cut = {
        standardSetId: setId,
        standardLevelId: level!.id,
        ageGroupId: teens!.id,
        course: "scy" as const,
        sex: "female" as const,
      };
      await adminDb()
        .insert(standardCuts)
        .values([
          { ...cut, eventDistance: 100, eventStroke: "im", cutTimeHundredths: 9000 },
          { ...cut, eventDistance: 50, eventStroke: "free", cutTimeHundredths: 3100 },
          { ...cut, eventDistance: 25, eventStroke: "fly", cutTimeHundredths: 1500 },
          { ...cut, sex: "male", eventDistance: 50, eventStroke: "back", cutTimeHundredths: 4000 },
        ]);

      const res = await request(app)
        .get("/coach/standards/by-age-group")
        .query({ setId, course: "scy" })
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(res.status).toBe(200);
      const body = StandardsByAgeGroupResponseSchema.parse(res.body);
      const [young, older] = body.ageGroups;
      expect([young?.label, older?.label]).toEqual(["10 & under", "11-12"]);
      expect(
        body.rows.female.map((row) => [row.eventLabel, row.cutTimeByAgeGroupId]),
      ).toEqual([
        ["25 Fly", { [older!.id]: "15.00" }],
        ["50 Free", { [young!.id]: "33.00", [older!.id]: "31.00" }],
        ["100 IM", { [older!.id]: "1:30.00" }],
      ]);
      expect(body.rows.male.map((row) => row.eventLabel)).toEqual(["50 Back"]);

      // A set with several levels doesn't fit one time per age group.
      const usa = await request(app)
        .get("/coach/standards/by-age-group")
        .query({ setId: await usaStandardSetIdForTests(), course: "scy" })
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(usa.status).toBe(404);
    } finally {
      // The set's createdBy would block deleting the coach.
      await adminDb()
        .delete(standardSets)
        .where(inArray(standardSets.id, [...insertedSetIds]));
      insertedSetIds.clear();
      await coach.cleanup();
    }
  });

  it("has no way to change a cut, even for a coach", async () => {
    const coach = await createTestUser("coach-standards-read-only");
    try {
      await makeCoach(coach.userId);
      const [cut] = await adminDb()
        .select({ id: standardCuts.id })
        .from(standardCuts)
        .limit(1);
      const path = `/coach/standards/${cut!.id}`;
      const authorization = `Bearer ${coach.accessToken}`;
      const responses = await Promise.all([
        request(app)
          .patch(path)
          .set("Authorization", authorization)
          .send({ cutTimeHundredths: 9999 }),
        request(app).post(`${path}/reset`).set("Authorization", authorization),
        request(app).get(`${path}/audit`).set("Authorization", authorization),
      ]);
      expect(responses.map((res) => res.status)).toEqual([404, 404, 404]);
    } finally {
      await coach.cleanup();
    }
  });

  it("returns 403 when called by a non-coach account", async () => {
    const parent = await createTestUser("parent-standards-forbidden");
    try {
      // Role left as "parent" — makeCoach NOT called.
      const setsRes = await request(app)
        .get("/coach/standards/sets")
        .set("Authorization", `Bearer ${parent.accessToken}`);
      expect(setsRes.status).toBe(403);

      const usaSetId = await usaStandardSetIdForTests();
      const ageGroups = await adminDb()
        .select({ id: standardSetAgeGroups.id })
        .from(standardSetAgeGroups)
        .where(eq(standardSetAgeGroups.standardSetId, usaSetId))
        .limit(1);
      const ageGroupId = ageGroups[0]!.id;

      const gridRes = await request(app)
        .get("/coach/standards")
        .query({ setId: usaSetId, course: "scy", ageGroupId, sex: "female" })
        .set("Authorization", `Bearer ${parent.accessToken}`);
      expect(gridRes.status).toBe(403);

      const byAgeGroupRes = await request(app)
        .get("/coach/standards/by-age-group")
        .query({ setId: usaSetId, course: "scy" })
        .set("Authorization", `Bearer ${parent.accessToken}`);
      expect(byAgeGroupRes.status).toBe(403);
    } finally {
      await parent.cleanup();
    }
  });
});

// Regression guard for the admin `GET /coach/standards/sets` route. An
// earlier refactor had two `GET /standards/sets` handlers mounted on the
// same /coach router (one on meetsRouter for the new-meet picker, one on
// coachStandardsRouter for the admin grid). Express answered with the
// first-registered one, so the admin client's Zod parser (which demands
// `levels` and `availableCourses`) kept failing. The admin route must
// return those extra fields for both a levels set (USA Swimming) and a
// qualifying set (ISL).
describe("GET /coach/standards/sets — admin shape", () => {
  it("returns levels + availableCourses for USA Swimming and ISL (qualifying)", async () => {
    const coach = await createTestUser("coach-standards-sets-admin");
    try {
      await makeCoach(coach.userId);
      // seedIslQualifyingSet adds one SCY cut, so ISL's availableCourses
      // will include "scy" once that row exists.
      await seedIslQualifyingSet(coach.userId, 3300);

      const res = await request(app)
        .get("/coach/standards/sets")
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(res.status).toBe(200);

      const sets = res.body.sets as Array<{
        id: string;
        key: string;
        name: string;
        kind: "levels" | "qualifying";
        availableCourses: Array<"scy" | "scm" | "lcm">;
        ageGroups: Array<{ id: string; key: string }>;
        levels: Array<{ id: string; name: string; displayOrder: number }>;
      }>;

      const usa = sets.find((set) => set.key === "usa-swimming");
      expect(usa).toBeDefined();
      expect(usa!.kind).toBe("levels");
      // USA Swimming ships with B/BB/A/AA/AAA/AAAA = 6 levels.
      expect(usa!.levels.length).toBeGreaterThanOrEqual(6);
      expect(usa!.levels.map((level) => level.name)).toEqual(
        expect.arrayContaining(["B", "BB", "A"]),
      );
      expect(usa!.ageGroups.length).toBeGreaterThan(0);
      expect(usa!.availableCourses).toEqual(expect.arrayContaining(["scy"]));

      const isl = sets.find((set) => set.key.startsWith("isl-standards-test-"));
      expect(isl).toBeDefined();
      expect(isl!.kind).toBe("qualifying");
      // The seeded ISL fixture has one level ("ISL Champs") and one age
      // group ("10-under") with one SCY cut.
      expect(isl!.levels.length).toBe(1);
      expect(isl!.levels[0]!.name).toBe("ISL Champs");
      expect(isl!.ageGroups.length).toBe(1);
      expect(isl!.ageGroups[0]!.key).toBe("10-under");
      expect(isl!.availableCourses).toEqual(["scy"]);
    } finally {
      // Drop the ephemeral ISL set before the coach profile cleanup.
      // standardSets.createdBy references profiles with ON DELETE RESTRICT,
      // so leaving the row would block the coach's own delete. Audit rows
      // cascade through set -> cuts -> audit automatically.
      if (insertedSetIds.size > 0) {
        await adminDb()
          .delete(standardSets)
          .where(inArray(standardSets.id, [...insertedSetIds]));
        insertedSetIds.clear();
      }
      await coach.cleanup();
    }
  });

  it("filters by onDate for the new-meet picker (ISL only visible inside its validity window)", async () => {
    const coach = await createTestUser("coach-standards-sets-ondate");
    try {
      await makeCoach(coach.userId);
      await seedIslQualifyingSet(coach.userId, 3300);

      // 2026-06-15 is inside both USA Swimming and the seeded ISL window
      // (2024-09-01 to 2030-08-31), so both show.
      const insideIsl = await request(app)
        .get("/coach/standards/sets?onDate=2026-06-15")
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(insideIsl.status).toBe(200);
      const keysInside = (insideIsl.body.sets as Array<{ key: string }>).map(
        (set) => set.key,
      );
      expect(keysInside).toContain("usa-swimming");
      expect(keysInside.some((key) => key.startsWith("isl-standards-test-"))).toBe(true);

      // 1900-01-01 predates every set's validFrom — the response should be empty.
      const beforeAll = await request(app)
        .get("/coach/standards/sets?onDate=1900-01-01")
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(beforeAll.status).toBe(200);
      expect((beforeAll.body.sets as unknown[]).length).toBe(0);
    } finally {
      if (insertedSetIds.size > 0) {
        await adminDb()
          .delete(standardSets)
          .where(inArray(standardSets.id, [...insertedSetIds]));
        insertedSetIds.clear();
      }
      await coach.cleanup();
    }
  });
});
