import { describe, it, expect } from "vitest";
import type { ScoreHistoryScreenGroupRollup } from "@swim-app/shared";
import {
  capitalizeFirstLetter,
  currentSkillGrade,
  firstSkillGrade,
  formatGroupList,
  levelName,
  levelNameForAverage,
  levelShares,
  progressToNextCut,
  skillGradeLabel,
  spacedLabels,
  strongestGroup,
  timeWithUnit,
  weakestGroups,
} from "../content/SwimmerPageContent/helpers";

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

describe("capitalizeFirstLetter", () => {
  it("uppercases the first letter when the note starts lowercase", () => {
    expect(capitalizeFirstLetter("great kick drill")).toBe("Great kick drill");
  });

  it("leaves the rest of the sentence as typed", () => {
    expect(capitalizeFirstLetter("great kick drill — more arms")).toBe(
      "Great kick drill — more arms",
    );
  });

  it("is a no-op when the first letter is already uppercase", () => {
    expect(capitalizeFirstLetter("Already capital")).toBe("Already capital");
  });

  it("skips leading whitespace before capitalizing", () => {
    expect(capitalizeFirstLetter("   padded start")).toBe("   Padded start");
  });

  it("skips a leading straight quote, then capitalizes", () => {
    expect(capitalizeFirstLetter("'tight streamline'")).toBe("'Tight streamline'");
    expect(capitalizeFirstLetter('"tight streamline"')).toBe('"Tight streamline"');
  });

  it("skips curly quotes and other opening-quote glyphs", () => {
    expect(capitalizeFirstLetter("\u2018worked on breath timing\u2019")).toBe(
      "\u2018Worked on breath timing\u2019",
    );
    expect(capitalizeFirstLetter("\u201Cwalled fast\u201D")).toBe("\u201CWalled fast\u201D");
  });

  it("skips a combination of whitespace and quotes", () => {
    expect(capitalizeFirstLetter("  \u201Cnice reach\u201D")).toBe("  \u201CNice reach\u201D");
  });

  it("returns the original when there is no letter to capitalize", () => {
    expect(capitalizeFirstLetter("")).toBe("");
    expect(capitalizeFirstLetter("   ")).toBe("   ");
    expect(capitalizeFirstLetter("'''")).toBe("'''");
    // Numbers and punctuation don't have a cased form; leave them alone
    // once the scan reaches them.
    expect(capitalizeFirstLetter("3 x 50")).toBe("3 x 50");
  });
});

describe("weakestGroups with nothing to contrast", () => {
  it("is empty when every rated group has the same average", () => {
    const only = { screenSlug: "freestyle", name: "Freestyle", average: 3, assessedCount: 1, totalCount: 1 };
    expect(weakestGroups([only])).toEqual([]);
    expect(weakestGroups([only, { ...only, name: "Butterfly" }])).toEqual([]);
  });
});

describe("levelShares", () => {
  it("keeps all five levels apart and leaves out not legal and no concept", () => {
    const shares = levelShares({
      level1: 1,
      level2: 2,
      level3: 3,
      level4: 4,
      level5: 5,
      notLegal: 6,
      noConcept: 7,
    });
    expect(shares.map((share) => share.count)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("skill grades", () => {
  const level = (grade: number | null, notLegal = false) => ({
    grade,
    notLegal,
    noConcept: false,
    capacityValue: null,
    capacityUnit: null,
    measurementValue: null,
    measurementUnit: null,
  });
  const point = (grade: number, side: "left" | "right" | null) => ({
    ...level(grade),
    id: "id",
    side,
    context: "practice" as const,
    ratedAt: "2026-12-01T00:00:00.000Z",
    sessionDate: "2026-12-01",
  });
  const skill = {
    skillId: "id",
    slug: "slug",
    name: "Name",
    categoryId: "id",
    categoryName: "Freestyle",
    type: "rubric" as const,
    unit: null,
    ratedPerSide: false,
    parentSkillId: null,
    current: null,
    currentLeft: null,
    currentRight: null,
    history: [],
  };

  it("says Not legal instead of Not rated", () => {
    expect(skillGradeLabel(currentSkillGrade({ ...skill, current: level(null, true) }))).toBe("Not legal");
    expect(skillGradeLabel(currentSkillGrade(skill))).toBe("Not rated");
  });

  it("uses the weaker side of a skill rated per side", () => {
    const sided = {
      ...skill,
      ratedPerSide: true,
      currentLeft: level(4),
      currentRight: level(3),
      // Newest first.
      history: [point(4, "left"), point(3, "right"), point(2, "left"), point(1, "right")],
    };
    expect(currentSkillGrade(sided)).toBe(3);
    expect(firstSkillGrade(sided)).toBe(1);
  });
});

describe("progressToNextCut", () => {
  const cut = (levelName: string, cutHundredths: number) => ({ levelName, cutHundredths, cutString: "" });

  it("measures from the last cut reached", () => {
    expect(progressToNextCut(3122, cut("B", 3279), cut("BB", 3049), 3392)).toBe(68);
  });

  it("measures from the first swim before any cut is reached", () => {
    expect(progressToNextCut(3800, null, cut("B", 3700), 3900)).toBe(50);
  });

  it("is never full before the cut is reached", () => {
    expect(progressToNextCut(3001, cut("B", 3500), cut("BB", 3000), 3600)).toBe(99);
  });

  it("has nothing to measure after a single swim", () => {
    expect(progressToNextCut(3744, null, cut("B", 3709), 3744)).toBeNull();
  });
});

describe("timeWithUnit", () => {
  it("adds the unit only to times under a minute", () => {
    expect(timeWithUnit("31.22", "seconds")).toBe("31.22 seconds");
    expect(timeWithUnit("1:10.45", "seconds")).toBe("1:10.45");
  });
});

describe("spacedLabels", () => {
  it("drops labels that would touch and always keeps the last", () => {
    const labels = [0, 20, 60, 110, 120].map((x) => ({ x }));
    expect(spacedLabels(labels, 50).map((label) => label.x)).toEqual([0, 60, 120]);
  });
});
