import { describe, expect, it } from "vitest";
import type { TimesBoardBest } from "@swim-app/shared";

import {
  ALL,
  closestRows,
  filterRows,
  rankBests,
  resolveBestFilters,
  resolveClosestFilters,
  searchRows,
} from "../timesHelpers";

const GIRLS = { key: "female:9-10", label: "Girls 9-10" };
const BOYS = { key: "male:9-10", label: "Boys 9-10" };
const GROUPS = [GIRLS, BOYS];

function best(overrides: Partial<TimesBoardBest>): TimesBoardBest {
  return {
    swimmerId: "nina",
    firstName: "Nina",
    lastName: "Alvarez",
    age: 9,
    ageGroup: GIRLS,
    eventDistance: 50,
    eventStroke: "free",
    course: "scy",
    timeHundredths: 3384,
    meetName: "Winter Meet",
    swumOn: "2026-12-30",
    cutName: "AAA",
    nextCut: { name: "AAAA", secondsAway: 1.65, progressPercent: 20 },
    ...overrides,
  };
}
const next = (secondsAway: number) => ({ name: "A", secondsAway, progressPercent: 50 });

describe("closestRows", () => {
  it("puts the smallest gap first and leaves out top cuts", () => {
    const rows = closestRows([
      best({ swimmerId: "far", nextCut: next(4) }),
      best({ swimmerId: "top", nextCut: null }),
      best({ swimmerId: "near", nextCut: next(0.33) }),
    ]);
    expect(rows.map((row) => row.swimmerId)).toEqual(["near", "far"]);
  });
});

describe("rankBests", () => {
  it("ranks fastest first and shares a rank for equal times", () => {
    const ranked = rankBests([
      best({ swimmerId: "third", timeHundredths: 3600 }),
      best({ swimmerId: "tied", lastName: "Baker", timeHundredths: 3500 }),
      best({ swimmerId: "first", lastName: "Adams", timeHundredths: 3500 }),
    ]);
    expect(ranked.map((row) => [row.swimmerId, row.rank])).toEqual([
      ["first", 1],
      ["tied", 1],
      ["third", 3],
    ]);
  });
});

describe("resolveBestFilters", () => {
  const bests = [
    best({ ageGroup: GIRLS }),
    best({ ageGroup: GIRLS, eventStroke: "back" }),
    best({ ageGroup: BOYS, swimmerId: "leo", eventStroke: "back" }),
    best({ ageGroup: BOYS, swimmerId: "sam", eventStroke: "back" }),
    best({ ageGroup: BOYS, swimmerId: "sam", eventStroke: "free" }),
    best({ ageGroup: GIRLS, course: "lcm", eventStroke: "fly" }),
  ];

  it("opens on the yards list with the most swimmers", () => {
    expect(
      resolveBestFilters(bests, GROUPS, { ageGroup: "", course: "scy", event: "" }),
    ).toMatchObject({ ageGroup: BOYS.key, course: "scy", event: "50|back" });
  });

  it("falls back when the new group never swam the picked event or course", () => {
    const resolved = resolveBestFilters(bests, GROUPS, {
      ageGroup: BOYS.key,
      course: "lcm",
      event: "50|fly",
    });
    expect(resolved).toMatchObject({ course: "scy", event: "50|back" });
    expect(resolved.events.map((event) => event.label)).toEqual(["50 Free", "50 Back"]);
  });
});

describe("resolveClosestFilters", () => {
  it("starts on yards with every age group and event", () => {
    const rows = closestRows([best({}), best({ course: "lcm" })]);
    const resolved = resolveClosestFilters(rows, GROUPS, {
      ageGroup: "gone",
      course: "scy",
      event: "gone",
    });
    expect(resolved).toMatchObject({ ageGroup: ALL, course: "scy", event: ALL });
    expect(resolved.ageGroups.map((group) => group.label)).toEqual([
      "All age groups",
      "Girls 9-10",
    ]);
    expect(filterRows(rows, resolved)).toHaveLength(1);
  });
});

describe("resolveClosestFilters for one age group", () => {
  it("only offers courses and events that group has rows in", () => {
    const rows = closestRows([
      best({}),
      best({ ageGroup: BOYS, course: "scm", eventStroke: "back" }),
    ]);
    const resolved = resolveClosestFilters(rows, GROUPS, {
      ageGroup: BOYS.key,
      course: "scy",
      event: "50|free",
    });
    expect(resolved).toMatchObject({ course: "scm", event: ALL });
    expect(resolved.events.map((event) => event.label)).toEqual(["All events", "50 Back"]);
    expect(filterRows(rows, resolved)).toHaveLength(1);
  });
});

describe("searchRows", () => {
  it("matches a first name, last name or both", () => {
    const rows = [best({}), best({ firstName: "Judy", lastName: "Huang" })];
    expect(searchRows(rows, " nina alv ")).toHaveLength(1);
    expect(searchRows(rows, "HUANG")).toHaveLength(1);
    expect(searchRows(rows, "")).toHaveLength(2);
  });
});
