import { afterAll, afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray } from "drizzle-orm";
import { createApp } from "../../app";
import {
  profiles,
  standardCuts,
  standardCutsAudit,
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

// Audit rows reference profiles via ON DELETE RESTRICT, so a test's
// coach.cleanup() would fail with any audit rows still pointing at them.
// Call this in each test's `finally` right before `coach.cleanup()`.
async function deleteAuditByUser(userId: string): Promise<void> {
  await adminDb().delete(standardCutsAudit).where(eq(standardCutsAudit.changedBy, userId));
}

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
  it("PATCH writes the cut and the audit row atomically", async () => {
    const coach = await createTestUser("coach-standards-patch");
    try {
      await makeCoach(coach.userId);

      const slice = await replaceUsaSliceWithKnownCuts({
        eventDistance: 50,
        eventStroke: "free",
        sex: "female",
        cuts: { B: 3699, BB: 3529, A: 3329, AA: 3189, AAA: 3029, AAAA: 2869 },
      });
      const bbCutId = slice.cutsByLevelName.BB!.id;

      const res = await request(app)
        .patch(`/coach/standards/${bbCutId}`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ cutTimeHundredths: 3530, reason: "Match 2026-27 publication" });

      expect(res.status).toBe(200);
      expect(res.body.cut).toMatchObject({
        id: bbCutId,
        cutTimeHundredths: 3530,
        cutTimeString: "35.30",
        hasEdits: true,
        originalCutHundredths: 3529,
        originalCutString: "35.29",
      });

      // The row AND the audit entry must both exist (both inside one txn).
      const rows = await adminDb()
        .select({ cutTimeHundredths: standardCuts.cutTimeHundredths })
        .from(standardCuts)
        .where(eq(standardCuts.id, bbCutId));
      expect(rows[0]?.cutTimeHundredths).toBe(3530);

      const audit = await adminDb()
        .select({
          previousCutHundredths: standardCutsAudit.previousCutHundredths,
          newCutHundredths: standardCutsAudit.newCutHundredths,
          reason: standardCutsAudit.reason,
          changedBy: standardCutsAudit.changedBy,
        })
        .from(standardCutsAudit)
        .where(eq(standardCutsAudit.standardCutId, bbCutId));
      expect(audit.length).toBe(1);
      expect(audit[0]).toMatchObject({
        previousCutHundredths: 3529,
        newCutHundredths: 3530,
        reason: "Match 2026-27 publication",
        changedBy: coach.userId,
      });
    } finally {
      await deleteAuditByUser(coach.userId);
      await coach.cleanup();
    }
  });

  it("PATCH rejects an edit that breaks the strictly-faster level order", async () => {
    const coach = await createTestUser("coach-standards-order");
    try {
      await makeCoach(coach.userId);

      // B = 36.99, BB = 35.29. Trying to set B to 34.00 would make B
      // faster than BB — reject.
      const slice = await replaceUsaSliceWithKnownCuts({
        eventDistance: 100,
        eventStroke: "free",
        sex: "female",
        cuts: { B: 8139, BB: 7759, A: 7379, AA: 7079, AAA: 6759, AAAA: 6449 },
      });
      const bCutId = slice.cutsByLevelName.B!.id;

      const res = await request(app)
        .patch(`/coach/standards/${bCutId}`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ cutTimeHundredths: 7000 });

      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({
        error: "order_violation",
        conflictLevelName: "BB",
        conflictCutHundredths: 7759,
        conflictCutString: "1:17.59",
        direction: "faster-than-neighbour",
      });

      // Neither the cut nor any audit row should have been written.
      const rows = await adminDb()
        .select({ cutTimeHundredths: standardCuts.cutTimeHundredths })
        .from(standardCuts)
        .where(eq(standardCuts.id, bCutId));
      expect(rows[0]?.cutTimeHundredths).toBe(8139);

      const audit = await adminDb()
        .select({ id: standardCutsAudit.id })
        .from(standardCutsAudit)
        .where(eq(standardCutsAudit.standardCutId, bCutId));
      expect(audit.length).toBe(0);
    } finally {
      await deleteAuditByUser(coach.userId);
      await coach.cleanup();
    }
  });

  it("POST /:cutId/reset restores the original value and audits the reset", async () => {
    const coach = await createTestUser("coach-standards-reset");
    try {
      await makeCoach(coach.userId);

      const slice = await replaceUsaSliceWithKnownCuts({
        eventDistance: 50,
        eventStroke: "back",
        sex: "female",
        cuts: { B: 4149, BB: 3969, A: 3789, AA: 3609, AAA: 3429, AAAA: 3249 },
      });
      const bbCutId = slice.cutsByLevelName.BB!.id;

      const patch = await request(app)
        .patch(`/coach/standards/${bbCutId}`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ cutTimeHundredths: 3970 });
      expect(patch.status).toBe(200);
      expect(patch.body.cut.cutTimeHundredths).toBe(3970);

      const reset = await request(app)
        .post(`/coach/standards/${bbCutId}/reset`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send();
      expect(reset.status).toBe(200);
      expect(reset.body.cut).toMatchObject({
        id: bbCutId,
        cutTimeHundredths: 3969,
        cutTimeString: "39.69",
        hasEdits: true,
        originalCutHundredths: 3969,
      });

      const rows = await adminDb()
        .select({ cutTimeHundredths: standardCuts.cutTimeHundredths })
        .from(standardCuts)
        .where(eq(standardCuts.id, bbCutId));
      expect(rows[0]?.cutTimeHundredths).toBe(3969);

      // Two audit rows now: the original edit + the reset.
      const audit = await adminDb()
        .select({
          previousCutHundredths: standardCutsAudit.previousCutHundredths,
          newCutHundredths: standardCutsAudit.newCutHundredths,
          reason: standardCutsAudit.reason,
        })
        .from(standardCutsAudit)
        .where(eq(standardCutsAudit.standardCutId, bbCutId));
      expect(audit.length).toBe(2);
      // No ordering guaranteed by the test DB; sort by newCut for stability.
      const resetEntry = audit.find((entry) => entry.newCutHundredths === 3969);
      expect(resetEntry?.reason).toBe("reset_to_original");
    } finally {
      await deleteAuditByUser(coach.userId);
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

      // Need an arbitrary cut id to test the PATCH path.
      const cuts = await adminDb()
        .select({ id: standardCuts.id })
        .from(standardCuts)
        .limit(1);
      const cutId = cuts[0]!.id;

      const patchRes = await request(app)
        .patch(`/coach/standards/${cutId}`)
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send({ cutTimeHundredths: 9999 });
      expect(patchRes.status).toBe(403);

      const resetRes = await request(app)
        .post(`/coach/standards/${cutId}/reset`)
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send();
      expect(resetRes.status).toBe(403);
    } finally {
      await parent.cleanup();
    }
  });

  it("qualifying-set edits skip the order check and still audit", async () => {
    const coach = await createTestUser("coach-standards-qualifying");
    try {
      await makeCoach(coach.userId);

      const isl = await seedIslQualifyingSet(coach.userId, 3300);

      const res = await request(app)
        .patch(`/coach/standards/${isl.cutId}`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ cutTimeHundredths: 3250 });

      expect(res.status).toBe(200);
      expect(res.body.cut).toMatchObject({
        cutTimeHundredths: 3250,
        cutTimeString: "32.50",
        hasEdits: true,
        originalCutHundredths: 3300,
      });

      const audit = await adminDb()
        .select({ newCutHundredths: standardCutsAudit.newCutHundredths })
        .from(standardCutsAudit)
        .where(eq(standardCutsAudit.standardCutId, isl.cutId));
      expect(audit.length).toBe(1);
      expect(audit[0]?.newCutHundredths).toBe(3250);
    } finally {
      // Drop the ephemeral ISL set before the coach profile cleanup.
      // standardSets.createdBy references profiles with ON DELETE RESTRICT,
      // so leaving the row would block the coach's own delete. Audit rows
      // cascade through the set → cuts → audit chain.
      if (insertedSetIds.size > 0) {
        await adminDb()
          .delete(standardSets)
          .where(inArray(standardSets.id, [...insertedSetIds]));
        insertedSetIds.clear();
      }
      await deleteAuditByUser(coach.userId);
      await coach.cleanup();
    }
  });

  // Regression guard for the SELECT ... FOR UPDATE lock on the slice.
  // Without the lock, two concurrent PATCHes against neighbouring levels
  // can each individually pass the order check (reading a stale snapshot
  // of the other) and together commit values that violate the strictly-
  // faster invariant. The lock makes the second transaction wait for the
  // first to commit, then re-check against the updated slice.
  //
  // Scenario: B=37.00, BB=35.00. Request A narrows B down to 35.50;
  // request B raises BB up to 35.50. Both individually fit their
  // neighbour against the pre-race state (A: 35.50 > 35.00 pass; B: 35.50
  // < 37.00 pass). Together they would produce B == BB — a violation.
  // Assertion is on the invariant, not on which request won, so the test
  // is deterministic with the lock and a hard failure without it.
  it("serializes concurrent edits to adjacent levels in the same slice", async () => {
    const coach = await createTestUser("coach-standards-race");
    try {
      await makeCoach(coach.userId);

      const slice = await replaceUsaSliceWithKnownCuts({
        eventDistance: 100,
        eventStroke: "back",
        sex: "female",
        cuts: { B: 3700, BB: 3500, A: 3300, AA: 3100, AAA: 2900, AAAA: 2700 },
      });
      const bCutId = slice.cutsByLevelName.B!.id;
      const bbCutId = slice.cutsByLevelName.BB!.id;

      const [patchB, patchBB] = await Promise.all([
        request(app)
          .patch(`/coach/standards/${bCutId}`)
          .set("Authorization", `Bearer ${coach.accessToken}`)
          .send({ cutTimeHundredths: 3550 }),
        request(app)
          .patch(`/coach/standards/${bbCutId}`)
          .set("Authorization", `Bearer ${coach.accessToken}`)
          .send({ cutTimeHundredths: 3550 }),
      ]);

      // Exactly one of the two must have been rejected with an order
      // violation (the one that lost the race against the other's commit).
      const statuses = [patchB.status, patchBB.status].sort();
      expect(statuses).toEqual([200, 422]);
      const loser = patchB.status === 422 ? patchB : patchBB;
      expect(loser.body).toMatchObject({ error: "order_violation" });

      const [bRow, bbRow] = await Promise.all([
        adminDb()
          .select({ cutTimeHundredths: standardCuts.cutTimeHundredths })
          .from(standardCuts)
          .where(eq(standardCuts.id, bCutId)),
        adminDb()
          .select({ cutTimeHundredths: standardCuts.cutTimeHundredths })
          .from(standardCuts)
          .where(eq(standardCuts.id, bbCutId)),
      ]);
      const bCut = bRow[0]!.cutTimeHundredths;
      const bbCut = bbRow[0]!.cutTimeHundredths;

      // The invariant that matters: B must stay strictly slower than BB.
      expect(bCut).toBeGreaterThan(bbCut);
    } finally {
      await deleteAuditByUser(coach.userId);
      await coach.cleanup();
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
