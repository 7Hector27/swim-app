import { describe, expect, it } from "vitest";

import type { CoachSwimmer } from "@swim-app/shared";

import {
  countByFilter,
  groupByRecency,
  matchesFilter,
  matchesSearch,
  sortByAgeYoungestFirst,
  sortByName,
  SEVEN_DAYS_MS,
} from "../content/CoachRosterContent/helpers";

// Fixed "now" for grouping tests. All lesson offsets below are computed
// relative to this instant so Seen-Recently / Coming-Up windows are
// deterministic regardless of wall-clock drift.
const NOW_MS = Date.parse("2026-01-10T20:00:00.000Z");
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function daysFromNow(days: number): string {
  return new Date(NOW_MS + days * ONE_DAY_MS).toISOString();
}

function buildSwimmer(overrides: Partial<CoachSwimmer> & { id: string }): CoachSwimmer {
  return {
    id: overrides.id,
    firstName: overrides.firstName ?? "Test",
    lastName: overrides.lastName ?? "Swimmer",
    age: overrides.age ?? 8,
    sex: overrides.sex ?? "female",
    isPublic: overrides.isPublic ?? false,
    createdAt: overrides.createdAt ?? "2024-01-01T00:00:00.000Z",
    updatedAt: overrides.updatedAt ?? "2024-01-01T00:00:00.000Z",
    clubs: overrides.clubs ?? [],
    currentLeagues: overrides.currentLeagues ?? [],
    memberNames: overrides.memberNames ?? [],
    householdName: "householdName" in overrides ? overrides.householdName ?? null : "Smith",
    birthMonthYear: overrides.birthMonthYear ?? "2017-06",
    lastLesson: overrides.lastLesson ?? null,
    nextLesson: overrides.nextLesson ?? null,
  };
}

describe("groupByRecency", () => {
  it("places a swimmer with a recent lesson in Seen recently", () => {
    const swimmer = buildSwimmer({
      id: "a",
      lastLesson: { id: "l1", startsAt: daysFromNow(-3) },
    });
    const result = groupByRecency([swimmer], NOW_MS);
    expect(result.seenRecently.map((s) => s.id)).toEqual(["a"]);
    expect(result.comingUp).toHaveLength(0);
    expect(result.everyoneElse).toHaveLength(0);
  });

  it("places a swimmer with only a soon upcoming lesson in Coming up", () => {
    const swimmer = buildSwimmer({
      id: "b",
      nextLesson: { id: "l2", startsAt: daysFromNow(3), status: "approved", poolName: null },
    });
    const result = groupByRecency([swimmer], NOW_MS);
    expect(result.comingUp.map((s) => s.id)).toEqual(["b"]);
    expect(result.seenRecently).toHaveLength(0);
    expect(result.everyoneElse).toHaveLength(0);
  });

  it("places a swimmer in BOTH windows under Seen recently only", () => {
    const swimmer = buildSwimmer({
      id: "c",
      lastLesson: { id: "l3", startsAt: daysFromNow(-2) },
      nextLesson: { id: "l4", startsAt: daysFromNow(2), status: "approved", poolName: null },
    });
    const result = groupByRecency([swimmer], NOW_MS);
    expect(result.seenRecently.map((s) => s.id)).toEqual(["c"]);
    expect(result.comingUp).toHaveLength(0);
  });

  it("drops swimmers outside both 7-day windows into Everyone else", () => {
    const stale = buildSwimmer({
      id: "stale",
      firstName: "Zed",
      lastLesson: { id: "l5", startsAt: daysFromNow(-30) },
    });
    const far = buildSwimmer({
      id: "far",
      firstName: "Avery",
      nextLesson: { id: "l6", startsAt: daysFromNow(30), status: "approved", poolName: null },
    });
    const empty = buildSwimmer({ id: "empty", firstName: "Mia" });
    const result = groupByRecency([stale, far, empty], NOW_MS);
    expect(result.seenRecently).toHaveLength(0);
    expect(result.comingUp).toHaveLength(0);
    // Everyone else is alphabetical by first name.
    expect(result.everyoneElse.map((s) => s.firstName)).toEqual(["Avery", "Mia", "Zed"]);
  });

  it("sorts Seen recently by most recent lesson first", () => {
    const earlier = buildSwimmer({
      id: "earlier",
      lastLesson: { id: "l7", startsAt: daysFromNow(-5) },
    });
    const later = buildSwimmer({
      id: "later",
      lastLesson: { id: "l8", startsAt: daysFromNow(-1) },
    });
    const result = groupByRecency([earlier, later], NOW_MS);
    expect(result.seenRecently.map((s) => s.id)).toEqual(["later", "earlier"]);
  });

  it("sorts Coming up by soonest first", () => {
    const soonest = buildSwimmer({
      id: "soonest",
      nextLesson: { id: "l9", startsAt: daysFromNow(1), status: "approved", poolName: null },
    });
    const later = buildSwimmer({
      id: "later",
      nextLesson: { id: "l10", startsAt: daysFromNow(5), status: "approved", poolName: null },
    });
    const result = groupByRecency([later, soonest], NOW_MS);
    expect(result.comingUp.map((s) => s.id)).toEqual(["soonest", "later"]);
  });

  it("treats a lesson exactly 7 days in the past as still Seen recently", () => {
    const swimmer = buildSwimmer({
      id: "edge",
      lastLesson: { id: "l11", startsAt: new Date(NOW_MS - SEVEN_DAYS_MS + 1).toISOString() },
    });
    const result = groupByRecency([swimmer], NOW_MS);
    expect(result.seenRecently.map((s) => s.id)).toEqual(["edge"]);
  });
});

describe("matchesSearch", () => {
  const swimmer = buildSwimmer({
    id: "x",
    firstName: "Lily",
    lastName: "Carbajal",
    memberNames: ["Jane Carbajal", "Hector Carbajal"],
    householdName: "Carbajal",
  });

  it("returns true for an empty query", () => {
    expect(matchesSearch(swimmer, "")).toBe(true);
    expect(matchesSearch(swimmer, "   ")).toBe(true);
  });

  it("matches on first name case-insensitively", () => {
    expect(matchesSearch(swimmer, "lil")).toBe(true);
  });

  it("matches on the first name + last name combined", () => {
    expect(matchesSearch(swimmer, "lily carb")).toBe(true);
  });

  it("matches on a household member's name", () => {
    expect(matchesSearch(swimmer, "hector")).toBe(true);
  });

  it("returns false when nothing contains the query", () => {
    expect(matchesSearch(swimmer, "zzz")).toBe(false);
  });
});

describe("matchesFilter", () => {
  const clubbed = buildSwimmer({ id: "a", currentLeagues: ["club"] });
  const summered = buildSwimmer({ id: "b", currentLeagues: ["summer_league"] });
  const unlinked = buildSwimmer({ id: "c", householdName: null });

  it("All matches every swimmer", () => {
    expect(matchesFilter(clubbed, "all")).toBe(true);
    expect(matchesFilter(summered, "all")).toBe(true);
    expect(matchesFilter(unlinked, "all")).toBe(true);
  });

  it("club matches only club swimmers", () => {
    expect(matchesFilter(clubbed, "club")).toBe(true);
    expect(matchesFilter(summered, "club")).toBe(false);
  });

  it("summer_league matches only summer-league swimmers", () => {
    expect(matchesFilter(summered, "summer_league")).toBe(true);
    expect(matchesFilter(clubbed, "summer_league")).toBe(false);
  });

  it("unlinked matches only swimmers with no household name", () => {
    expect(matchesFilter(unlinked, "unlinked")).toBe(true);
    expect(matchesFilter(clubbed, "unlinked")).toBe(false);
  });
});

describe("countByFilter", () => {
  it("returns per-filter counts over the full set", () => {
    const list = [
      buildSwimmer({ id: "1", currentLeagues: ["club"] }),
      buildSwimmer({ id: "2", currentLeagues: ["club", "summer_league"] }),
      buildSwimmer({ id: "3", currentLeagues: ["summer_league"] }),
      buildSwimmer({ id: "4", householdName: null }),
    ];
    expect(countByFilter(list)).toEqual({
      all: 4,
      club: 2,
      summer_league: 2,
      unlinked: 1,
    });
  });
});

describe("sort helpers", () => {
  it("sortByName is alphabetical by first name, then last name", () => {
    const list = [
      buildSwimmer({ id: "a", firstName: "Zed", lastName: "Jones" }),
      buildSwimmer({ id: "b", firstName: "Avery", lastName: "Jones" }),
      buildSwimmer({ id: "c", firstName: "Avery", lastName: "Adams" }),
    ];
    expect(sortByName(list).map((s) => s.id)).toEqual(["c", "b", "a"]);
  });

  it("sortByAgeYoungestFirst puts smaller ages first, A-Z within age", () => {
    const list = [
      buildSwimmer({ id: "a", age: 10, firstName: "Adam" }),
      buildSwimmer({ id: "b", age: 6, firstName: "Mia" }),
      buildSwimmer({ id: "c", age: 6, firstName: "Alice" }),
    ];
    expect(sortByAgeYoungestFirst(list).map((s) => s.id)).toEqual(["c", "b", "a"]);
  });
});
