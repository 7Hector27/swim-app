import { describe, expect, it } from "vitest";
import type { SkillGrade } from "@swim-app/shared";
import {
  buildSkillInsights,
  type InsightCatalogSkill,
  type InsightRating,
  type SkillInsightsInput,
} from "../lib/skillInsights";

function catalogSkill(
  slug: string,
  overrides: Partial<InsightCatalogSkill> = {},
): InsightCatalogSkill {
  return {
    id: `id-${slug}`,
    slug,
    name: `Name of ${slug}`,
    stroke: null,
    type: "rubric",
    parentSkillId: null,
    ratedPerSide: false,
    sortOrder: 0,
    ...overrides,
  };
}

function rating(
  slug: string,
  day: number,
  grade: SkillGrade,
  overrides: Partial<InsightRating> = {},
): InsightRating {
  const sessionDate = `2026-12-${String(day).padStart(2, "0")}`;
  return {
    id: `${slug}-${day}`,
    supersedesRatingId: null,
    skillSlug: slug,
    side: null,
    grade: typeof grade === "number" ? grade : grade === "not_legal" ? 1 : null,
    notLegal: grade === "not_legal",
    noConcept: grade === "no_concept",
    ratedAt: `${sessionDate}T18:00:00.000Z`,
    voidedAt: null,
    supersededAt: null,
    sessionId: `session-${day}`,
    sessionDate,
    context: "practice",
    screenSlug: "fundamentals",
    coachingPriority: null,
    measurementValue: null,
    measurementUnit: null,
    capacityValue: null,
    capacityUnit: null,
    note: null,
    faultTags: [],
    ...overrides,
  };
}

const START_PARTS = ["reaction", "height"];

const CATALOG: InsightCatalogSkill[] = [
  catalogSkill("core-stability"),
  catalogSkill("breath-control"),
  catalogSkill("head-position-overall", { type: "rollup" }),
  catalogSkill("push-off"),
  catalogSkill("track-start", { type: "composite" }),
  ...START_PARTS.map((slug, index) =>
    catalogSkill(slug, { parentSkillId: "id-track-start", sortOrder: index }),
  ),
];

function insights(ratings: InsightRating[], overrides: Partial<SkillInsightsInput> = {}) {
  return buildSkillInsights({
    levels: [],
    catalog: CATALOG,
    graph: {},
    descriptors: {},
    ratings,
    ...overrides,
  });
}

function skillOf(result: ReturnType<typeof insights>, slug: string) {
  const skill = result.skills.find((entry) => entry.slug === slug);
  if (!skill) throw new Error(`${slug} missing`);
  return skill;
}

function groupOf(result: ReturnType<typeof insights>, slug: string) {
  const group = result.groups.find((entry) => entry.slug === slug);
  if (!group) throw new Error(`${slug} missing`);
  return group;
}

describe("buildSkillInsights", () => {
  it("tells skills with the same name apart, also where another skill mentions them", () => {
    const catalog = [
      catalogSkill("breakout-free", { name: "Breakout", stroke: "free" }),
      catalogSkill("breakout-fly", { name: "Breakout", stroke: "fly" }),
      catalogSkill("track-start", { name: "Track start", type: "composite" }),
      catalogSkill("track-reaction", { name: "Reaction", parentSkillId: "id-track-start" }),
      catalogSkill("relay-start", { name: "Relay start", type: "composite" }),
      catalogSkill("relay-reaction", { name: "Reaction", parentSkillId: "id-relay-start" }),
    ];
    const result = insights([rating("breakout-free", 10, 2), rating("breakout-fly", 10, 1)], {
      catalog,
      graph: { "breakout-free": ["breakout-fly", "track-reaction"] },
    });
    const breakout = skillOf(result, "breakout-free");
    expect(breakout.name).toBe("Breakout (Freestyle)");
    expect(breakout.waitingOnName).toBe("Breakout (Butterfly)");
    expect(breakout.builtOn.map((foundation) => foundation.name)).toEqual([
      "Breakout (Butterfly)",
      "Track start: Reaction",
    ]);
    expect(skillOf(result, "track-reaction")).toMatchObject({
      name: "Reaction",
      parentName: "Track start",
    });
  });

  it("lists only evaluations with a rating that still counts, oldest first", () => {
    const result = insights([
      rating("core-stability", 16, 3),
      rating("core-stability", 10, 2),
      rating("core-stability", 12, 4, { voidedAt: "2026-12-13T00:00:00.000Z" }),
    ]);
    expect(result.evaluations.map((evaluation) => evaluation.sessionDate)).toEqual([
      "2026-12-10",
      "2026-12-16",
    ]);
  });

  it("averages a group now and after its first evaluation", () => {
    const result = insights([
      rating("core-stability", 10, 1),
      rating("core-stability", 16, 4),
      rating("breath-control", 16, 2),
    ]);
    expect(groupOf(result, "fundamentals")).toMatchObject({
      average: 3,
      firstAverage: 1,
      ratedInBoth: { firstAverage: 1, latestAverage: 4 },
      evaluationCount: 2,
      ratedCount: 2,
    });
    expect(groupOf(result, "racing")).toMatchObject({ average: null, firstAverage: null });
  });

  // Lily's Freestyle: three skills at 2, then many new ones rated 1.
  it("shows no change when only new skills pull the average down", () => {
    const result = insights([
      rating("core-stability", 10, 2),
      rating("breath-control", 12, 1),
      rating("push-off", 12, 1),
      rating("core-stability", 16, 2),
    ]);
    const group = groupOf(result, "fundamentals");
    expect(group.average).toBeLessThan(group.firstAverage!);
    expect(group.ratedInBoth).toEqual({ firstAverage: 2, latestAverage: 2 });
  });

  it("has no change when no skill was rated in both the first and latest evaluations", () => {
    const result = insights([rating("core-stability", 10, 4), rating("breath-control", 16, 1)]);
    expect(groupOf(result, "fundamentals")).toMatchObject({
      evaluationCount: 2,
      ratedInBoth: null,
    });
    const once = insights([rating("core-stability", 10, 4)]);
    expect(groupOf(once, "fundamentals").ratedInBoth).toBeNull();
  });

  it("marks a start's drop only in the evaluation that caused it", () => {
    const drill = { context: "drill" } as const;
    const result = insights([
      rating("reaction", 10, 4),
      rating("height", 10, 4),
      rating("reaction", 12, 2),
      rating("height", 14, 4, drill),
      rating("height", 16, 4),
    ]);
    const changes = skillOf(result, "track-start").sessions.map(({ grade, change }) => [grade, change]);
    expect(changes).toEqual([
      [4, "new"],
      [3, "slipped"],
      [3, "same"],
      [3, "same"],
    ]);
  });

  it("doesn't blame a drill for a drop that came from a race", () => {
    const drill = { context: "drill" } as const;
    const race = { context: "race" } as const;
    const result = insights([
      rating("reaction", 10, 4, drill),
      rating("height", 10, 4, drill),
      rating("reaction", 12, 1, race),
      rating("height", 14, 4, drill),
    ]);
    const sessions = skillOf(result, "track-start").sessions;
    expect(sessions.map((session) => session.change)).toEqual(["new", "same", "same"]);
  });

  it("leaves overall skills out of groups and counts a shared skill once", () => {
    const result = insights([rating("push-off", 10, 3)]);
    expect(groupOf(result, "fundamentals").skillSlugs).not.toContain("head-position-overall");
    expect(groupOf(result, "freestyle").ratedCount).toBe(1);
    expect(groupOf(result, "butterfly").ratedCount).toBe(1);
    expect(result.ratedSkillCount).toBe(1);
  });

  it("grades a start only once every part is rated", () => {
    const partial = insights([rating("reaction", 10, 3)]);
    expect(partial.starts[0]).toMatchObject({
      grade: { status: "in_progress", missing: ["height"] },
      average: null,
      lastRatedOn: "2026-12-10",
    });
    expect(skillOf(partial, "track-start").sessions).toEqual([]);

    const complete = insights([rating("reaction", 10, 3), rating("height", 12, 2)]);
    expect(complete.starts[0]).toMatchObject({ grade: { status: "graded", grade: 2 }, average: 2.5 });
    expect(skillOf(complete, "track-start").sessions).toMatchObject([
      { sessionDate: "2026-12-12", grade: 2, change: "new" },
    ]);
  });

  it("names the skill a waiting skill is built on", () => {
    const result = insights([rating("breath-control", 10, 2), rating("core-stability", 10, 1)], {
      graph: { "breath-control": ["core-stability"] },
    });
    expect(skillOf(result, "breath-control")).toMatchObject({
      status: { kind: "waiting", foundationSlug: "core-stability" },
      waitingOnName: "Name of core-stability",
      builtOn: [{ slug: "core-stability", grade: 1 }],
    });
  });

  it("offers the next level's description, and none at the top", () => {
    const descriptors = { "core-stability": { 1: "One", 3: "Three" } };
    const middle = insights([rating("core-stability", 10, 2)], { descriptors });
    expect(skillOf(middle, "core-stability").nextLevel).toEqual({ level: 3, text: "Three" });
    const top = insights([rating("core-stability", 10, 5)], { descriptors });
    expect(skillOf(top, "core-stability").nextLevel).toBeNull();
  });

  it("treats the newest evaluation date as current, even when entered first", () => {
    const result = insights([
      rating("core-stability", 17, 3),
      rating("core-stability", 8, 1, { ratedAt: "2026-12-20T18:00:00.000Z" }),
    ]);
    expect(skillOf(result, "core-stability")).toMatchObject({ currentGrade: 3, status: null });
    expect(result.evaluations.map((evaluation) => evaluation.sessionDate)).toEqual([
      "2026-12-08",
      "2026-12-17",
    ]);
  });

  it("lists low skills to work on next and counts the season's gains", () => {
    const result = insights(
      [rating("core-stability", 10, 1), rating("core-stability", 16, 4), rating("breath-control", 16, 2)],
      { todayLAIso: "2026-12-30" },
    );
    expect(result.nextSkillSlugs).toEqual(["breath-control"]);
    expect(result.season).toEqual({
      startDate: "2026-12-10",
      startDateLabel: "December",
      skillsMovedUpCount: 1,
      skillsFirstRatedCount: 1,
    });
  });

  it("counts the same skills everywhere, with a start as one skill", () => {
    const result = insights(
      [
        rating("core-stability", 10, 1),
        rating("core-stability", 16, 4),
        rating("breath-control", 16, "not_legal"),
        rating("push-off", 16, "no_concept"),
        rating("reaction", 10, 2),
        rating("height", 10, 2),
      ],
      { todayLAIso: "2026-12-30" },
    );
    // Core stability, breath control and the start. Not its parts, and not the
    // skill with no concept yet.
    expect(result.ratedSkillCount).toBe(3);
    expect(result.levelCounts).toEqual([
      { grade: "not_legal", count: 1 },
      { grade: 2, count: 1 },
      { grade: 4, count: 1 },
    ]);
    expect(result.season).toMatchObject({ skillsMovedUpCount: 1, skillsFirstRatedCount: 2 });
  });

  it("says when a rating was corrected and what it was", () => {
    const result = insights([
      rating("core-stability", 10, 2, {
        id: "original",
        supersededAt: "2026-12-12T02:00:00.000Z",
      }),
      rating("core-stability", 10, 3, { id: "corrected", supersedesRatingId: "original" }),
      rating("breath-control", 10, 3),
    ]);
    const correctionOf = (slug: string) => skillOf(result, slug).sessions[0]!.correction;
    // 6 PM on the 11th in Los Angeles.
    expect(correctionOf("core-stability")).toEqual({ correctedOn: "2026-12-11", previousGrade: 2 });
    expect(correctionOf("breath-control")).toBeNull();
  });

  it("keeps the measurement, fault tags and notes with their session", () => {
    const result = insights([
      rating("reaction", 10, 3, {
        measurementValue: 0.82,
        measurementUnit: "seconds",
        faultTags: ["Slow hands"],
        note: "Late on the beep",
      }),
    ]);
    const reaction = skillOf(result, "reaction");
    expect(reaction.measurementDirection).toBe("lower_better");
    expect(reaction.sessions[0]).toMatchObject({
      measurement: { value: 0.82, unit: "seconds" },
      faultTags: ["Slow hands"],
      notes: ["Late on the beep"],
    });
  });
});
