import { describe, expect, it } from "vitest";
import type {
  EarnedAchievement,
  ResolvedSet,
  SkillGrade,
  TimesViewResponse,
} from "@swim-app/shared";

import {
  buildAchievements,
  type AchievementsInput,
  type AchievementSwim,
} from "../lib/achievements";
import { buildSkillInsights, type InsightRating } from "../lib/skillInsights";

const LEVELS = ["Emerging", "Developing", "Competent", "Advanced", "Mastery"].map(
  (label, index) => ({ level: index + 1, label, meaning: label }),
);

const START_PARTS = ["reaction", "height", "entry"];

const CATALOG = [
  { slug: "track-start", type: "composite" as const, parentSkillId: null, sortOrder: 0 },
  ...START_PARTS.map((slug, sortOrder) => ({
    slug,
    type: "rubric" as const,
    parentSkillId: "id-track-start",
    sortOrder,
  })),
  { slug: "core-stability", type: "rubric" as const, parentSkillId: null, sortOrder: 4 },
  { slug: "breath-control", type: "rubric" as const, parentSkillId: null, sortOrder: 5 },
].map((skill) => ({
  ...skill,
  id: `id-${skill.slug}`,
  name: `Name of ${skill.slug}`,
  stroke: null,
  ratedPerSide: false,
}));

function rating(slug: string, day: number, grade: SkillGrade): InsightRating {
  const sessionDate = `2026-12-${String(day).padStart(2, "0")}`;
  return {
    id: `${slug}-${day}`,
    supersedesRatingId: null,
    skillSlug: slug,
    side: null,
    grade: typeof grade === "number" ? grade : null,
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
  };
}

function insightsFrom(ratings: InsightRating[]) {
  return buildSkillInsights({
    levels: LEVELS,
    catalog: CATALOG,
    graph: {},
    descriptors: {},
    ratings,
    todayLAIso: "2026-12-30",
  });
}

const USA_SET: ResolvedSet = {
  id: "usa",
  key: "usa",
  kind: "levels",
  levels: [
    { id: "level-b", name: "B", displayOrder: 1 },
    { id: "level-bb", name: "BB", displayOrder: 2 },
    { id: "level-a", name: "A", displayOrder: 3 },
  ],
  ageGroups: [
    { id: "young", key: "8-under", label: "8 & under", minAge: null, maxAge: 8 },
    { id: "older", key: "9-10", label: "9-10", minAge: 9, maxAge: 10 },
  ],
};
const LEAGUE_SET: ResolvedSet = {
  id: "league",
  key: "league",
  kind: "qualifying",
  levels: [{ id: "level-q", name: "League Champs", displayOrder: 1 }],
  ageGroups: [{ id: "all", key: "open", label: "Open", minAge: null, maxAge: null }],
};

const CUTS: Record<string, number> = {
  "young|level-b": 2400,
  "young|level-bb": 2200,
  "young|level-a": 2000,
  "older|level-b": 2000,
  "older|level-bb": 1900,
  "older|level-a": 1800,
  "all|level-q": 2150,
};

const STANDARDS: AchievementsInput["standards"] = [USA_SET, LEAGUE_SET].map((set) => ({
  set,
  name: set === USA_SET ? "USA" : "League Champs",
  validFrom: "2024-01-01",
  validTo: "2027-12-31",
  cuts: { get: (key) => CUTS[`${key.ageGroupId}|${key.levelId}`] },
}));

function swim(overrides: Partial<AchievementSwim> = {}): AchievementSwim {
  return {
    eventDistance: 25,
    eventStroke: "free",
    course: "scy",
    swumOn: "2026-12-06",
    timeHundredths: 2180,
    meetName: "Winter Classic",
    ...overrides,
  };
}

function ladderFor(ageGroupId: string, set: ResolvedSet) {
  return set.levels.map((level) => ({
    levelName: level.name,
    cutHundredths: CUTS[`${ageGroupId}|${level.id}`]!,
    cutString: "",
  }));
}

// Only what buildAchievements reads.
function timesViewFor(
  events: { stroke: "free" | "back"; best: number; ageGroupId?: string; withLeague?: boolean }[],
): TimesViewResponse {
  return {
    courses: [
      {
        course: "scy",
        events: events.map(({ stroke, best, ageGroupId = "young", withLeague = false }) => ({
          eventDistance: 25,
          eventStroke: stroke,
          course: "scy",
          bestTimeHundredths: best,
          perSet: [
            { setId: "usa", setKind: "levels", ladder: ladderFor(ageGroupId, USA_SET) },
            ...(withLeague
              ? [{ setId: "league", setKind: "qualifying", ladder: ladderFor("all", LEAGUE_SET) }]
              : []),
          ],
          history: [
            { meetId: "meet-1", meetName: "Winter Classic", swumOn: "2026-12-06", isPb: true },
          ],
        })),
      },
    ],
  } as unknown as TimesViewResponse;
}

function build(overrides: Partial<AchievementsInput> = {}) {
  return buildAchievements({
    swimmer: { sex: "male", birthDate: "2020-01-01" },
    swims: [],
    standards: STANDARDS,
    timesView: timesViewFor([]),
    insights: insightsFrom([]),
    lessonDates: [],
    ...overrides,
  });
}

function earnedOf<Type extends EarnedAchievement["type"]>(
  result: ReturnType<typeof build>,
  type: Type,
) {
  return result.earned.filter(
    (item): item is Extract<EarnedAchievement, { type: Type }> => item.type === type,
  );
}

describe("buildAchievements", () => {
  it("has nothing for a brand new swimmer", () => {
    expect(build()).toEqual({ closest: null, upNext: [], earned: [] });
  });

  it("leads with the nearest cut and measures from the last one made", () => {
    const result = build({
      swims: [swim({ timeHundredths: 2100 }), swim({ eventStroke: "back", timeHundredths: 2300 })],
      timesView: timesViewFor([
        { stroke: "back", best: 2300 },
        { stroke: "free", best: 2050 },
      ]),
    });
    expect(result.closest).toMatchObject({
      type: "cut",
      levelName: "A",
      isFirst: true,
      progress: 0.75,
      secondsToGo: 0.5,
      previous: { levelName: "BB", cutHundredths: 2200 },
    });
    // BB was already made in free.
    expect(result.upNext).toEqual([
      expect.objectContaining({ type: "cut", levelName: "BB", isFirst: false, progress: 0.5 }),
    ]);
  });

  it("leaves out a first cut that is more than 10% away", () => {
    expect(build({ timesView: timesViewFor([{ stroke: "free", best: 2700 }]) }).closest).toBeNull();
    expect(
      build({ timesView: timesViewFor([{ stroke: "free", best: 2500 }]) }).closest,
    ).toMatchObject({ levelName: "B", previous: null });
  });

  it("lists a cut level once, and keeps it after the swimmer moves up an age group", () => {
    const result = build({
      swimmer: { sex: "male", birthDate: "2017-12-10" },
      swims: [
        swim({ timeHundredths: 2180, swumOn: "2026-12-06" }),
        swim({ timeHundredths: 2170, swumOn: "2026-12-07" }),
        // Now nine, so this only makes B.
        swim({ timeHundredths: 1950, swumOn: "2026-12-20" }),
      ],
      timesView: timesViewFor([{ stroke: "free", best: 1950, ageGroupId: "older" }]),
    });
    expect(earnedOf(result, "first_cut").map((item) => [item.levelName, item.earnedOn])).toEqual([
      ["BB", "2026-12-06"],
    ]);
    expect(result.closest).toMatchObject({ levelName: "BB", isFirst: false });
  });

  it("groups qualifying times by meet and stops calling them the first", () => {
    const result = build({
      swims: [
        swim({ timeHundredths: 2140 }),
        swim({ timeHundredths: 2130, eventStroke: "back" }),
        swim({ timeHundredths: 2120, swumOn: "2026-12-20" }),
      ],
      timesView: timesViewFor([{ stroke: "free", best: 2160, withLeague: true }]),
    });
    const qualifying = earnedOf(result, "qualifying_time");
    expect(qualifying).toHaveLength(1);
    expect(qualifying[0]).toMatchObject({ levelName: "League Champs", earnedOn: "2026-12-06" });
    expect(qualifying[0]!.events).toHaveLength(2);
    expect(result.closest).toMatchObject({ setKind: "qualifying", isFirst: false });
  });

  it("counts personal bests in one meet from two up", () => {
    expect(
      earnedOf(build({ timesView: timesViewFor([{ stroke: "free", best: 2100 }]) }), "personal_bests"),
    ).toEqual([]);
    const [item] = earnedOf(
      build({
        timesView: timesViewFor([
          { stroke: "free", best: 2100 },
          { stroke: "back", best: 2300 },
        ]),
      }),
      "personal_bests",
    );
    expect(item!.events).toHaveLength(2);
  });

  it("earns a legal start on the day its last part became legal", () => {
    const partial = insightsFrom([
      rating("reaction", 10, 3),
      rating("height", 10, 2),
      rating("entry", 10, "not_legal"),
    ]);
    const [goal] = [build({ insights: partial }).closest];
    expect(goal).toMatchObject({
      type: "legal_start",
      legalCount: 2,
      partCount: 3,
      remaining: ["Name of entry"],
    });

    const legal = insightsFrom([
      rating("reaction", 10, 3),
      rating("height", 10, 2),
      rating("entry", 10, "not_legal"),
      rating("entry", 16, 1),
    ]);
    const result = build({ insights: legal });
    expect(earnedOf(result, "legal_start")).toEqual([
      expect.objectContaining({ earnedOn: "2026-12-16", partCount: 3 }),
    ]);
  });

  it("counts a skill the first time it climbs to a top level", () => {
    const insights = insightsFrom([
      rating("core-stability", 10, 2),
      rating("core-stability", 12, 4),
      rating("core-stability", 14, 3),
      rating("core-stability", 16, 4),
      // Rated high from the start, so there was no climb.
      rating("breath-control", 10, 5),
    ]);
    expect(earnedOf(build({ insights }), "skill_level")).toEqual([
      expect.objectContaining({
        skillName: "Name of core-stability",
        earnedOn: "2026-12-12",
        levelLabel: "Advanced",
        fromLabel: "Developing",
      }),
    ]);
  });

  it("sets a group's next level as the goal", () => {
    const insights = insightsFrom([
      rating("core-stability", 10, 2),
      rating("breath-control", 10, 3),
    ]);
    expect(build({ insights }).closest).toMatchObject({
      type: "group_level",
      levelLabel: "Competent",
      reachedCount: 1,
      remaining: ["Name of core-stability"],
    });
    const done = insightsFrom([
      rating("core-stability", 10, 4),
      rating("breath-control", 10, 3),
    ]);
    const result = build({ insights: done });
    expect(earnedOf(result, "group_level")).toEqual([
      expect.objectContaining({ levelLabel: "Competent", earnedOn: "2026-12-10" }),
    ]);
    expect(result.closest).toMatchObject({ levelLabel: "Advanced", reachedCount: 1 });
  });

  it("counts lesson milestones, which lead only when nothing else is under way", () => {
    const lessonDates = Array.from(
      { length: 12 },
      (_, index) => `2026-11-${String(index + 1).padStart(2, "0")}`,
    );
    const result = build({ lessonDates });
    expect(earnedOf(result, "lessons").map((item) => [item.count, item.earnedOn])).toEqual([
      [10, "2026-11-10"],
      [1, "2026-11-01"],
    ]);
    expect(result.closest).toEqual({ type: "lessons", progress: 12 / 25, count: 12, target: 25 });

    const insights = insightsFrom([
      rating("core-stability", 10, 2),
      rating("breath-control", 10, 3),
    ]);
    expect(build({ lessonDates, insights }).closest).toMatchObject({ type: "group_level" });
  });

  it("lists the newest first", () => {
    const result = build({
      insights: insightsFrom([rating("core-stability", 10, 2)]),
      lessonDates: ["2026-12-01", "2026-12-08"],
    });
    expect(result.earned.map((item) => item.type)).toEqual(["first_evaluation", "lessons"]);
  });
});
