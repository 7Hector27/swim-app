import { describe, expect, it } from "vitest";
import type { CutLookup, ResolvedSet } from "@swim-app/shared";

import { closestToCut, type ClosestCutCandidate } from "../lib/closestToCut";
import { countOutcomes, meetSwimOutcome } from "../lib/meetSwimOutcome";

const AGE_GROUP = {
  id: "young",
  key: "10-under",
  label: "10 & under",
  minAge: null,
  maxAge: 10,
};
const LEVELS: ResolvedSet = {
  id: "usa",
  key: "usa-swimming",
  kind: "levels",
  levels: [
    { id: "b", name: "B", displayOrder: 1 },
    { id: "bb", name: "BB", displayOrder: 2 },
  ],
  ageGroups: [AGE_GROUP],
};
const QUALIFYING: ResolvedSet = {
  ...LEVELS,
  id: "isl",
  kind: "qualifying",
  levels: [{ id: "champs", name: "ISL Champs", displayOrder: 1 }],
};
const TIMES: Record<string, number> = { b: 4000, bb: 3600, champs: 3800 };
const CUTS: CutLookup = {
  get: ({ levelId, eventDistance }) =>
    eventDistance === 50 ? TIMES[levelId] : undefined,
};

function outcome(
  timeHundredths: number | null,
  bestBeforeHundredths: number | null,
  options: { set?: ResolvedSet; isDq?: boolean; eventDistance?: number } = {},
) {
  return meetSwimOutcome({
    swim: {
      eventDistance: options.eventDistance ?? 50,
      eventStroke: "free",
      course: "scy",
      timeHundredths,
      isDq: options.isDq ?? false,
    },
    bestBeforeHundredths,
    ageGroup: AGE_GROUP,
    sex: "female",
    set: options.set ?? LEVELS,
    cuts: CUTS,
  });
}

describe("meetSwimOutcome", () => {
  it("treats a first swim as its own thing, never a PB, but it can earn a cut", () => {
    expect(outcome(3900, null)).toMatchObject({
      isFirstSwim: true,
      isPb: false,
      isNewCut: true,
      cutName: "B",
      nextCutName: "BB",
      nextCutSecondsAway: 3,
    });
  });

  it("only counts a PB when the swim beats the best before the meet", () => {
    expect(outcome(3900, 3950)).toMatchObject({
      isPb: true,
      isFirstSwim: false,
      isNewCut: false,
    });
    expect(outcome(3950, 3950).isPb).toBe(false);
    expect(outcome(3960, 3950).isPb).toBe(false);
  });

  it("gives a DQ nothing", () => {
    expect(outcome(3000, null, { isDq: true })).toMatchObject({
      isFirstSwim: false,
      isPb: false,
      isNewCut: false,
      cutName: null,
      nextCutName: null,
    });
  });

  it("has no cut and no next cut in an event the set doesn't cover", () => {
    expect(outcome(3000, null, { eventDistance: 25 })).toMatchObject({
      cutName: null,
      nextCutName: null,
    });
  });

  it("remembers when the next cut was already reached before the meet", () => {
    expect(outcome(3700, 3500)).toMatchObject({
      nextCutName: "BB",
      hadNextCutBefore: true,
    });
    expect(outcome(3700, 3750)).toMatchObject({
      nextCutName: "BB",
      hadNextCutBefore: false,
    });
  });

  it("handles a set with one qualifying cut", () => {
    expect(outcome(3900, null, { set: QUALIFYING })).toMatchObject({
      cutName: null,
      nextCutName: "ISL Champs",
      nextCutSecondsAway: 1,
    });
    expect(outcome(3700, 3900, { set: QUALIFYING })).toMatchObject({
      cutName: "ISL Champs",
      isNewCut: true,
      nextCutName: null,
    });
  });

  it("counts each kind once", () => {
    expect(
      countOutcomes([
        outcome(3900, null),
        outcome(3900, 3950),
        outcome(3960, 3950),
      ]),
    ).toEqual({
      pbCount: 1,
      newCutCount: 1,
      firstSwimCount: 1,
    });
  });
});

describe("closestToCut", () => {
  function candidate(
    swimmerId: string,
    secondsAway: number,
    hadNextCutBefore = false,
  ): ClosestCutCandidate {
    return {
      swimmerId,
      firstName: swimmerId,
      lastName: "Test",
      eventDistance: 50,
      eventStroke: "free",
      cutName: "BB",
      secondsAway,
      hadNextCutBefore,
    };
  }

  it("shows each swimmer's nearest event, nearest first, three at most", () => {
    const list = closestToCut([
      candidate("nina", 1.65),
      candidate("nina", 1.41),
      candidate("judy", 0.33),
      candidate("lily", 3.75),
      candidate("timmy", 2.1),
    ]);
    expect(list.map((row) => [row.swimmerId, row.secondsAway])).toEqual([
      ["judy", 0.33],
      ["nina", 1.41],
      ["timmy", 2.1],
    ]);
  });

  it("skips a cut the swimmer already had", () => {
    expect(closestToCut([candidate("judy", 0.33, true)])).toEqual([]);
  });
});
