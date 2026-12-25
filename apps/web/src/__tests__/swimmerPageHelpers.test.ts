import { describe, it, expect } from "vitest";
import type { ScoreHistoryScreenGroupRollup } from "@swim-app/shared";
import {
  distributionBuckets,
  formatGroupList,
  levelName,
  levelNameForAverage,
  strongestGroup,
  weakestGroups,
} from "../content/SwimmerPageContent/helpers";

describe("distributionBuckets", () => {
  it("collapses five levels into emerging / developing / competent", () => {
    expect(
      distributionBuckets({
        level1: 10,
        level2: 20,
        level3: 15,
        level4: 5,
        level5: 2,
        notLegal: 0,
        noConcept: 0,
      }),
    ).toEqual({ emerging: 30, developing: 15, competent: 7, total: 52 });
  });

  it("excludes not_legal and no_concept from the totals", () => {
    const buckets = distributionBuckets({
      level1: 0,
      level2: 0,
      level3: 0,
      level4: 0,
      level5: 0,
      notLegal: 3,
      noConcept: 4,
    });
    expect(buckets).toEqual({ emerging: 0, developing: 0, competent: 0, total: 0 });
  });
});

describe("levelName", () => {
  it("maps 1..5 to the per-cell legend names", () => {
    expect(levelName(1)).toBe("Emerging");
    expect(levelName(2)).toBe("Developing");
    expect(levelName(3)).toBe("Competent");
    expect(levelName(4)).toBe("Advanced");
    expect(levelName(5)).toBe("Mastery");
  });
});

describe("levelNameForAverage", () => {
  it("floors a fractional average to the matching rubric level", () => {
    expect(levelNameForAverage(3.0)).toBe("Competent");
    expect(levelNameForAverage(3.4)).toBe("Competent");
    expect(levelNameForAverage(2.9)).toBe("Developing");
  });

  it("clamps to Emerging at the bottom and Mastery at the top", () => {
    expect(levelNameForAverage(0)).toBe("Emerging");
    expect(levelNameForAverage(0.9)).toBe("Emerging");
    expect(levelNameForAverage(5.3)).toBe("Mastery");
  });

  it("returns an empty string for non-finite input", () => {
    expect(levelNameForAverage(Number.NaN)).toBe("");
  });
});

describe("strongestGroup", () => {
  function rollup(
    name: string,
    average: number | null,
    assessedCount: number,
  ): ScoreHistoryScreenGroupRollup {
    return {
      screenSlug: name.toLowerCase(),
      name,
      average,
      assessedCount,
      totalCount: Math.max(assessedCount, 1),
    };
  }

  it("returns the group with the highest average", () => {
    const result = strongestGroup([
      rollup("Freestyle", 1.2, 5),
      rollup("Fundamentals", 3.0, 7),
      rollup("Backstroke", 1.7, 4),
    ]);
    expect(result).toEqual({ name: "Fundamentals", average: 3.0 });
  });

  it("ignores unassessed groups", () => {
    const result = strongestGroup([
      rollup("Freestyle", null, 0),
      rollup("Backstroke", 1.7, 4),
    ]);
    expect(result).toEqual({ name: "Backstroke", average: 1.7 });
  });

  it("returns null when no group has any assessment", () => {
    expect(
      strongestGroup([rollup("Freestyle", null, 0), rollup("Backstroke", null, 0)]),
    ).toBeNull();
  });

  it("breaks ties by server-emitted order", () => {
    const result = strongestGroup([
      rollup("Fundamentals", 2.5, 4),
      rollup("Freestyle", 2.5, 4),
    ]);
    expect(result).toEqual({ name: "Fundamentals", average: 2.5 });
  });
});

describe("weakestGroups", () => {
  function rollup(
    name: string,
    average: number | null,
  ): ScoreHistoryScreenGroupRollup {
    return { screenSlug: name.toLowerCase(), name, average, assessedCount: 1, totalCount: 1 };
  }

  it("returns a single group when the lowest average is uncontested", () => {
    const result = weakestGroups([
      rollup("Freestyle", 1.2),
      rollup("Fundamentals", 3.0),
      rollup("Backstroke", 1.7),
    ]);
    expect(result).toEqual([{ name: "Freestyle", average: 1.2 }]);
  });

  it("returns every group tied for the lowest, capped at `max`", () => {
    const result = weakestGroups(
      [
        rollup("Freestyle", 1.2),
        rollup("Butterfly", 1.2),
        rollup("Backstroke", 1.7),
      ],
      2,
    );
    expect(result).toEqual([
      { name: "Freestyle", average: 1.2 },
      { name: "Butterfly", average: 1.2 },
    ]);
  });

  it("never bleeds in a strictly-higher group even when max is larger than the tie", () => {
    const result = weakestGroups(
      [rollup("Freestyle", 1.2), rollup("Butterfly", 1.3), rollup("Backstroke", 1.5)],
      3,
    );
    expect(result).toEqual([{ name: "Freestyle", average: 1.2 }]);
  });

  it("returns an empty list when no group is assessed", () => {
    expect(weakestGroups([rollup("Freestyle", null)])).toEqual([]);
  });
});

describe("formatGroupList", () => {
  it("renders a single name as-is", () => {
    expect(formatGroupList(["Freestyle"])).toBe("Freestyle");
  });

  it("joins two names with 'and', lowercasing the second", () => {
    expect(formatGroupList(["Freestyle", "Butterfly"])).toBe("Freestyle and butterfly");
  });

  it("joins three or more with commas and an Oxford 'and'", () => {
    expect(formatGroupList(["Freestyle", "Butterfly", "Backstroke"])).toBe(
      "Freestyle, butterfly, and backstroke",
    );
  });

  it("returns an empty string for an empty list", () => {
    expect(formatGroupList([])).toBe("");
  });
});
