// Scoring helpers for the Skills-tab Strokes card. Covers both modes
// (Coach grades, Meet times), missing-data behavior, and the
// scale-extends-past-AA case.

import { describe, it, expect } from "vitest";
import type {
  ParentScoreHistoryResponse,
  TimesViewCourseBlock,
  TimesViewEventCard,
  TimesViewEventSetChip,
} from "@swim-app/shared";

import {
  CUT_LEVELS,
  chooseMeetCourse,
  cutLevelIndex,
  meetTimesMaxLevel,
  pickStrongest,
  pickWeakest,
  primaryLevelsSetId,
  strokeAxesFromCoachGrades,
  strokeAxesFromMeetTimes,
  STROKE_ORDER,
} from "../content/SwimmerPageContent/strokesScoring";

type ScreenRollup =
  ParentScoreHistoryResponse["points"][number]["screenGroupRollups"][number];

function rollup(
  screenSlug: string,
  name: string,
  average: number | null,
  assessed = 5,
  total = 5,
): ScreenRollup {
  return { screenSlug, name, average, assessedCount: assessed, totalCount: total };
}

const LEVELS_SET_ID = "aaaaaaaa-0000-0000-0000-000000000001";
const QUAL_SET_ID = "aaaaaaaa-0000-0000-0000-000000000002";

function chip(overrides: Partial<TimesViewEventSetChip>): TimesViewEventSetChip {
  return {
    setId: LEVELS_SET_ID,
    setKind: "levels",
    hasCut: true,
    reachedLevelName: null,
    nextLevelName: null,
    nextLevelCutHundredths: null,
    nextLevelCutString: null,
    previousLevelCutHundredths: null,
    previousLevelCutString: null,
    secondsAwayToNext: null,
    qualifiedLevelName: null,
    qualifiedCutHundredths: null,
    qualifiedCutString: null,
    secondsAwayToQualify: null,
    progressPercent: null,
    ladder: [],
    chartCutLines: [],
    ...overrides,
  };
}

function event(
  distance: number,
  stroke: TimesViewEventCard["eventStroke"],
  bestTimeString: string | null,
  bestTimeHundredths: number | null,
  perSet: TimesViewEventSetChip[],
): TimesViewEventCard {
  return {
    eventDistance: distance,
    eventStroke: stroke,
    course: "scy",
    bestTimeHundredths,
    bestTimeString,
    bestMeetId: null,
    bestMeetName: null,
    bestSwumOn: null,
    perSet,
    history: [],
  };
}

function course(events: TimesViewEventCard[]): TimesViewCourseBlock {
  return {
    course: "scy",
    swimCount: events.length,
    sets: [
      {
        id: LEVELS_SET_ID,
        key: "usa-swimming-motivational",
        name: "USA Swimming motivational",
        kind: "levels",
        validFrom: "2024-09-01",
        validTo: "2028-08-31",
        ageGroupKey: "girls-10-and-under",
        ageGroupLabel: "Girls 10 & under",
        agingUp: null,
      },
    ],
    events,
    focusEvents: [],
  };
}

describe("cutLevelIndex", () => {
  it("returns 0 for null, unknown, or empty", () => {
    expect(cutLevelIndex(null)).toBe(0);
    expect(cutLevelIndex("")).toBe(0);
    expect(cutLevelIndex("Bronze")).toBe(0);
  });

  it("maps every motivational level to its 1-based rank", () => {
    expect(cutLevelIndex("B")).toBe(1);
    expect(cutLevelIndex("BB")).toBe(2);
    expect(cutLevelIndex("A")).toBe(3);
    expect(cutLevelIndex("AA")).toBe(4);
    expect(cutLevelIndex("AAA")).toBe(5);
    expect(cutLevelIndex("AAAA")).toBe(6);
  });

  it("CUT_LEVELS exposes the full motivational ladder in order", () => {
    expect(CUT_LEVELS).toEqual(["B", "BB", "A", "AA", "AAA", "AAAA"]);
  });
});

describe("strokeAxesFromCoachGrades", () => {
  it("emits one axis per stroke in the fixed order (IM last)", () => {
    const axes = strokeAxesFromCoachGrades([]);
    expect(axes.map((axis) => axis.stroke)).toEqual([...STROKE_ORDER]);
  });

  it("maps each stroke to its screen rollup; IM reads from im-turns", () => {
    const rollups: ScreenRollup[] = [
      rollup("freestyle", "Freestyle", 3.2),
      rollup("backstroke", "Backstroke", 2.1),
      rollup("breaststroke", "Breaststroke", 4.4),
      rollup("butterfly", "Butterfly", 1.8),
      rollup("im-turns", "IM turns", 2.9, 3, 5),
    ];
    const axes = strokeAxesFromCoachGrades(rollups);
    expect(axes.find((axis) => axis.stroke === "free")?.average).toBe(3.2);
    expect(axes.find((axis) => axis.stroke === "back")?.average).toBe(2.1);
    expect(axes.find((axis) => axis.stroke === "breast")?.average).toBe(4.4);
    expect(axes.find((axis) => axis.stroke === "fly")?.average).toBe(1.8);
    const im = axes.find((axis) => axis.stroke === "im");
    expect(im?.average).toBe(2.9);
    expect(im?.assessedCount).toBe(3);
    expect(im?.totalCount).toBe(5);
  });

  it("leaves average null when the matching rollup is missing", () => {
    const axes = strokeAxesFromCoachGrades([rollup("freestyle", "Freestyle", 2.5)]);
    expect(axes.find((axis) => axis.stroke === "back")?.average).toBeNull();
    expect(axes.find((axis) => axis.stroke === "im")?.average).toBeNull();
  });
});

describe("strokeAxesFromMeetTimes", () => {
  it("returns a full set of empty axes when the course is null", () => {
    const axes = strokeAxesFromMeetTimes(null, null);
    expect(axes.map((axis) => axis.stroke)).toEqual([...STROKE_ORDER]);
    for (const axis of axes) expect(axis.score).toBeNull();
  });

  it("scores one stroke as reached + fraction toward the next cut", () => {
    // 50 Free, passed BB (level 2), 40% toward A (level 3). Score should
    // sit at 2.4 — not 2.6, not 1.4 — because progressPercent measures
    // distance from the PREVIOUS cut toward the next.
    const block = course([
      event(50, "free", "32.00", 3200, [
        chip({
          reachedLevelName: "BB",
          nextLevelName: "A",
          progressPercent: 40,
          secondsAwayToNext: 1.25,
        }),
      ]),
    ]);
    const axes = strokeAxesFromMeetTimes(block, LEVELS_SET_ID);
    const free = axes.find((axis) => axis.stroke === "free")!;
    expect(free.score).toBeCloseTo(2.4, 5);
    expect(free.reachedLevelName).toBe("BB");
    expect(free.nextLevelName).toBe("A");
    expect(free.secondsToNext).toBe(1.25);
    expect(free.bestEventLabel).toBe("50 Freestyle");
    expect(free.bestTimeString).toBe("32.00");
  });

  it("picks the best event per stroke when multiple exist", () => {
    // 100 free: reached BB (2.5). 50 free: reached A (3.1). The 50 wins.
    const block = course([
      event(100, "free", "1:12.50", 7250, [
        chip({ reachedLevelName: "BB", nextLevelName: "A", progressPercent: 50 }),
      ]),
      event(50, "free", "32.00", 3200, [
        chip({ reachedLevelName: "A", nextLevelName: "AA", progressPercent: 10 }),
      ]),
    ]);
    const free = strokeAxesFromMeetTimes(block, LEVELS_SET_ID).find(
      (axis) => axis.stroke === "free",
    )!;
    expect(free.score).toBeCloseTo(3.1, 5);
    expect(free.reachedLevelName).toBe("A");
    expect(free.bestEventLabel).toBe("50 Freestyle");
  });

  it("scores under-B as 0 + progress (fraction toward the first cut)", () => {
    // Swimmer hasn't reached any cut; progressPercent still reports how
    // close she is to B. Score = 0 + 0.3 → 0.3.
    const block = course([
      event(50, "free", "45.60", 4560, [
        chip({ reachedLevelName: null, nextLevelName: "B", progressPercent: 30 }),
      ]),
    ]);
    const free = strokeAxesFromMeetTimes(block, LEVELS_SET_ID).find(
      (axis) => axis.stroke === "free",
    )!;
    expect(free.score).toBeCloseTo(0.3, 5);
    expect(free.reachedLevelName).toBeNull();
    expect(free.nextLevelName).toBe("B");
  });

  it("leaves score null when the stroke has no meet events", () => {
    const block = course([
      event(50, "free", "32.00", 3200, [chip({ reachedLevelName: "B", progressPercent: 10 })]),
    ]);
    const axes = strokeAxesFromMeetTimes(block, LEVELS_SET_ID);
    for (const stroke of ["back", "breast", "fly", "im"] as const) {
      expect(axes.find((axis) => axis.stroke === stroke)?.score).toBeNull();
    }
  });

  it("skips chips with no cut row for this age bracket", () => {
    const block = course([
      event(50, "free", "32.00", 3200, [
        chip({ hasCut: false }),
      ]),
    ]);
    const free = strokeAxesFromMeetTimes(block, LEVELS_SET_ID).find(
      (axis) => axis.stroke === "free",
    )!;
    expect(free.score).toBeNull();
  });

  it("falls back to the first levels chip when no levelsSetId is supplied", () => {
    const block = course([
      event(50, "free", "32.00", 3200, [
        chip({ setId: QUAL_SET_ID, setKind: "qualifying", reachedLevelName: null }),
        chip({ setId: LEVELS_SET_ID, reachedLevelName: "B", progressPercent: 20 }),
      ]),
    ]);
    const free = strokeAxesFromMeetTimes(block, null).find((axis) => axis.stroke === "free")!;
    expect(free.reachedLevelName).toBe("B");
    expect(free.score).toBeCloseTo(1.2, 5);
  });
});

describe("meetTimesMaxLevel", () => {
  it("defaults to 4 (AA) when nobody has passed AA yet", () => {
    const axes = strokeAxesFromMeetTimes(
      course([event(50, "free", "32.00", 3200, [chip({ reachedLevelName: "B", progressPercent: 20 })])]),
      LEVELS_SET_ID,
    );
    expect(meetTimesMaxLevel(axes)).toBe(4);
  });

  it("extends to the highest level any axis has passed", () => {
    const axes = strokeAxesFromMeetTimes(
      course([event(50, "free", "28.00", 2800, [chip({ reachedLevelName: "AAA", progressPercent: 10 })])]),
      LEVELS_SET_ID,
    );
    expect(meetTimesMaxLevel(axes)).toBe(5);
  });
});

describe("primaryLevelsSetId + chooseMeetCourse", () => {
  it("returns the levels set id when the course has one", () => {
    expect(primaryLevelsSetId(course([]))).toBe(LEVELS_SET_ID);
  });

  it("returns null when there is no course", () => {
    expect(primaryLevelsSetId(null)).toBeNull();
  });

  it("prefers the default course when it has events", () => {
    const scy = course([event(50, "free", "32.00", 3200, [chip({ reachedLevelName: "B" })])]);
    const scm = { ...scy, course: "scm" as const, events: [], swimCount: 0 };
    expect(chooseMeetCourse([scy, scm], "scy")).toBe(scy);
  });

  it("falls back to the first course with events when the default is empty", () => {
    const scy = { ...course([]), events: [], swimCount: 0 };
    const scm = {
      ...course([event(50, "free", "35.00", 3500, [chip({ reachedLevelName: "B" })])]),
      course: "scm" as const,
    };
    expect(chooseMeetCourse([scy, scm], "scy")).toBe(scm);
  });
});

describe("pickStrongest / pickWeakest", () => {
  it("ignores null values and returns the best/worst by score", () => {
    const axes = [
      { stroke: "free", score: 2.4 },
      { stroke: "back", score: null },
      { stroke: "breast", score: 3.1 },
    ];
    expect(pickStrongest(axes)?.stroke).toBe("breast");
    expect(pickWeakest(axes)?.stroke).toBe("free");
  });

  it("works against average-typed axes too", () => {
    const axes = [
      { stroke: "free", average: 1.5 },
      { stroke: "back", average: 4.2 },
    ];
    expect(pickStrongest(axes)?.stroke).toBe("back");
    expect(pickWeakest(axes)?.stroke).toBe("free");
  });

  it("returns null when every value is null", () => {
    expect(pickStrongest([{ score: null }, { score: null }])).toBeNull();
    expect(pickWeakest([{ score: null }])).toBeNull();
  });
});
