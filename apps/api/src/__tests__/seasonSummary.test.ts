import { describe, it, expect } from "vitest";
import type { GradeMap } from "@swim-app/shared";
import {
  computeSeasonSummary,
  schoolYearStartIso,
} from "../lib/seasonSummary";

describe("schoolYearStartIso", () => {
  it("returns Sept 1 of the same calendar year when today is on or after September", () => {
    expect(schoolYearStartIso("2026-09-01")).toBe("2026-09-01");
    expect(schoolYearStartIso("2026-11-14")).toBe("2026-09-01");
    expect(schoolYearStartIso("2026-12-31")).toBe("2026-09-01");
  });

  it("returns Sept 1 of the prior calendar year before September", () => {
    expect(schoolYearStartIso("2026-01-15")).toBe("2025-09-01");
    expect(schoolYearStartIso("2026-08-31")).toBe("2025-09-01");
  });
});

describe("computeSeasonSummary", () => {
  function makeInput(
    collapsedByDate: Record<string, GradeMap>,
    countingSlugs: string[],
    todayLAIso: string,
  ) {
    const sortedDates = Object.keys(collapsedByDate).sort();
    const map = new Map<string, GradeMap>();
    for (const [date, grades] of Object.entries(collapsedByDate)) {
      map.set(date, grades);
    }
    return {
      sortedDates,
      collapsedByDate: map,
      countingSlugs: new Set(countingSlugs),
      todayLAIso,
    };
  }

  it("returns null when the swimmer has no sessions", () => {
    const summary = computeSeasonSummary({
      sortedDates: [],
      collapsedByDate: new Map(),
      countingSlugs: new Set(["skill-a"]),
      todayLAIso: "2026-12-25",
    });
    expect(summary).toBeNull();
  });

  it("uses the Sept 1 boundary when the swimmer had sessions before this school year", () => {
    const input = makeInput(
      {
        // Before school year
        "2026-07-10": { "skill-a": 1, "skill-b": 1, "skill-c": 2 },
        // After school year start
        "2026-10-05": { "skill-a": 2, "skill-b": 1, "skill-c": 2 },
        "2026-11-21": { "skill-a": 3, "skill-b": 1, "skill-c": 4 },
      },
      ["skill-a", "skill-b", "skill-c"],
      "2026-12-25",
    );
    const summary = computeSeasonSummary(input);
    // Baseline = 2026-07-10 (last date BEFORE 2026-09-01): a=1, b=1, c=2.
    // Current = 2026-11-21: a=3, b=1, c=4. Moved up: a and c → 2.
    expect(summary).toEqual({
      startDate: "2026-09-01",
      startDateLabel: "September",
      skillsMovedUpCount: 2,
      skillsFirstRatedCount: 0,
    });
  });

  it("uses the swimmer's first session date when they started mid-season", () => {
    const input = makeInput(
      {
        "2026-11-03": { "skill-a": 1, "skill-b": 2 },
        "2026-12-10": { "skill-a": 3, "skill-b": 2 },
      },
      ["skill-a", "skill-b"],
      "2026-12-25",
    );
    const summary = computeSeasonSummary(input);
    // First session is after Sept 1, so startDate = first session date.
    // No earlier session, so each skill is compared with its first rating:
    // a went 1 to 3 and moved up, b has stayed at 2 since it was first rated.
    expect(summary).toEqual({
      startDate: "2026-11-03",
      startDateLabel: "November",
      skillsMovedUpCount: 1,
      skillsFirstRatedCount: 1,
    });
  });

  it("treats not_legal and no_concept as 0 at both ends", () => {
    const input = makeInput(
      {
        "2026-07-10": { "skill-a": "not_legal", "skill-b": 3 },
        "2026-10-05": { "skill-a": 1, "skill-b": "no_concept" },
      },
      ["skill-a", "skill-b"],
      "2026-12-25",
    );
    const summary = computeSeasonSummary(input);
    // Baseline (2026-07-10, before Sept 1): a=0 (not_legal), b=3.
    // Current (2026-10-05): a=1, b=0 (no_concept). a moved up (0→1), b did not.
    expect(summary?.skillsMovedUpCount).toBe(1);
  });

  it("never counts a first rating as moved up, however high", () => {
    const summary = computeSeasonSummary(
      makeInput(
        {
          "2026-07-10": { "skill-a": 2 },
          "2026-10-05": { "skill-a": 2, "skill-b": 5 },
        },
        ["skill-a", "skill-b"],
        "2026-12-25",
      ),
    );
    expect(summary).toMatchObject({ skillsMovedUpCount: 0, skillsFirstRatedCount: 1 });
  });

  it("compares with the first rating even when it came partway through the season", () => {
    const summary = computeSeasonSummary(
      makeInput(
        {
          "2026-09-10": { "skill-a": 3 },
          "2026-10-05": { "skill-a": 3, "skill-b": 1 },
          "2026-11-05": { "skill-a": 2, "skill-b": 2 },
        },
        ["skill-a", "skill-b"],
        "2026-12-25",
      ),
    );
    // b moved up from its first rating. a dropped, so it was only first rated.
    expect(summary).toMatchObject({ skillsMovedUpCount: 1, skillsFirstRatedCount: 1 });
  });

  it("doesn't count a skill still at no concept as rated", () => {
    const summary = computeSeasonSummary(
      makeInput({ "2026-10-05": { "skill-a": "no_concept" } }, ["skill-a"], "2026-12-25"),
    );
    expect(summary).toMatchObject({ skillsMovedUpCount: 0, skillsFirstRatedCount: 0 });
  });

  it("ignores slugs outside countingSlugs (rollup display-only skills)", () => {
    const input = makeInput(
      {
        "2026-07-10": { "skill-a": 1, "head-position-overall": 1 },
        "2026-10-05": { "skill-a": 3, "head-position-overall": 5 },
      },
      ["skill-a"],
      "2026-12-25",
    );
    const summary = computeSeasonSummary(input);
    // head-position-overall is excluded even though it looks like it moved up.
    expect(summary?.skillsMovedUpCount).toBe(1);
  });

  it("counts a skill only once even if it appears at both baseline and current", () => {
    const input = makeInput(
      {
        "2026-07-10": { "skill-a": 1 },
        "2026-10-05": { "skill-a": 2 },
      },
      ["skill-a"],
      "2026-12-25",
    );
    const summary = computeSeasonSummary(input);
    expect(summary?.skillsMovedUpCount).toBe(1);
  });

  it("falls back to todayLA() when todayLAIso is not provided", () => {
    const collapsedByDate: Map<string, GradeMap> = new Map([
      ["2026-11-03", { "skill-a": 1 }],
    ]);
    // Just assert shape — the actual month depends on when the test runs.
    const summary = computeSeasonSummary({
      sortedDates: ["2026-11-03"],
      collapsedByDate,
      countingSlugs: new Set(["skill-a"]),
    });
    expect(summary).not.toBeNull();
    expect(summary?.skillsMovedUpCount).toBeGreaterThanOrEqual(0);
  });
});
