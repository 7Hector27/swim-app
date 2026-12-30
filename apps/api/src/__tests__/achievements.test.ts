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
}));

interface TestEvent {
  stroke: "free" | "back";
  best: number;
  ageGroupId?: string;
  withLeague?: boolean;
  // Oldest first. One swim at the best time when left out.
  swims?: { swumOn: string; timeHundredths: number; isDq?: boolean }[];
}

function ladderFor(ageGroupId: string, set: ResolvedSet) {
  return set.levels.map((level) => ({
    levelName: level.name,
    cutHundredths: CUTS[`${ageGroupId}|${level.id}`]!,
    cutString: "",
  }));
}

// Only what buildAchievements reads.
function timesViewFor(events: TestEvent[]): TimesViewResponse {
  return {
    courses: [
      {
        course: "scy",
        events: events.map(({ stroke, best, ageGroupId = "young", withLeague = false, swims }) => ({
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
          history: (swims ?? [{ swumOn: "2026-12-06", timeHundredths: best }])
            .map((swim) => ({
              isDq: false,
              isPb: true,
              meetId: "meet-1",
              meetName: "Winter Classic",
              ...swim,
            }))
            .reverse(),
        })),
      },
    ],
  } as unknown as TimesViewResponse;
}

function build(overrides: Partial<AchievementsInput> = {}) {
  return buildAchievements({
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

  it("lists a cut level once, on the day it was first made", () => {
    const swims = [
      { swumOn: "2026-12-05", timeHundredths: 2100, isDq: true },
      { swumOn: "2026-12-06", timeHundredths: 2180 },
      { swumOn: "2026-12-07", timeHundredths: 2170 },
    ];
    const result = build({ timesView: timesViewFor([{ stroke: "free", best: 2170, swims }]) });
    expect(earnedOf(result, "first_cut").map((item) => [item.levelName, item.earnedOn])).toEqual([
      ["BB", "2026-12-06"],
    ]);
  });

  it("agrees with the Times tab about a swim from before the cuts were published", () => {
    const swims = [{ swumOn: "2019-03-02", timeHundredths: 2180 }];
    const result = build({
      timesView: timesViewFor([
        { stroke: "free", best: 2140, withLeague: true, swims: [{ ...swims[0]!, timeHundredths: 2140 }] },
        { stroke: "back", best: 2210, withLeague: true },
      ]),
    });
    const goals = [result.closest, ...result.upNext].filter((goal) => goal?.type === "cut");
    // Free already has BB and the league time, so back's would not be the first.
    expect(goals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ levelName: "BB", isFirst: false }),
        expect.objectContaining({ levelName: "League Champs", isFirst: false }),
        expect.objectContaining({ levelName: "A", isFirst: true }),
      ]),
    );
  });

  it("uses the cuts for the swimmer's age group today, like the Times tab", () => {
    // 21.80 is BB for 8 and under. At nine it makes nothing, and 19.50 makes B.
    const swims = [
      { swumOn: "2026-12-06", timeHundredths: 2180 },
      { swumOn: "2026-12-20", timeHundredths: 1950 },
    ];
    const result = build({
      timesView: timesViewFor([{ stroke: "free", best: 1950, ageGroupId: "older", swims }]),
    });
    expect(earnedOf(result, "first_cut").map((item) => [item.levelName, item.earnedOn])).toEqual([
      ["B", "2026-12-20"],
    ]);
    expect(result.closest).toMatchObject({ levelName: "BB", isFirst: true });
  });

  it("groups qualifying times by meet", () => {
    const result = build({
      timesView: timesViewFor([
        {
          stroke: "free",
          best: 2120,
          withLeague: true,
          swims: [
            { swumOn: "2026-12-06", timeHundredths: 2140 },
            { swumOn: "2026-12-20", timeHundredths: 2120 },
          ],
        },
        { stroke: "back", best: 2130, withLeague: true },
      ]),
    });
    const qualifying = earnedOf(result, "qualifying_time");
    expect(qualifying).toHaveLength(1);
    expect(qualifying[0]).toMatchObject({ levelName: "League Champs", earnedOn: "2026-12-06" });
    expect(qualifying[0]!.events).toHaveLength(2);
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
