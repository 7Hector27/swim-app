import { describe, expect, it } from "vitest";

import type { AgeGroup } from "../lib/cuts";
import { swimmerAgeGroupOn, swimmerAgeGroups } from "../lib/swimmerAgeGroups";

const TEN_UNDER: AgeGroup = { id: "ten", key: "10-under", label: "10 & under", minAge: null, maxAge: 10 };
const ELEVEN: AgeGroup = { id: "eleven", key: "11-12", label: "11-12", minAge: 11, maxAge: 12 };
const FIVE: AgeGroup = { id: "five", key: "5-6", label: "5-6", minAge: null, maxAge: 6 };

describe("swimmerAgeGroups", () => {
  it("splits 10 & under into three groups that share its cuts", () => {
    const groups = swimmerAgeGroups([TEN_UNDER, ELEVEN]);
    expect(groups.map((group) => group.label)).toEqual(["5-6", "7-8", "9-10", "11-12"]);
    expect(groups.map((group) => group.standard.id)).toEqual(["ten", "ten", "ten", "eleven"]);
  });

  it("leaves a set's own small groups alone", () => {
    expect(swimmerAgeGroups([FIVE]).map((group) => group.label)).toEqual(["5-6"]);
  });
});

describe("swimmerAgeGroupOn", () => {
  it.each([
    ["2023-01-01", "5-6"],
    ["2019-01-01", "7-8"],
    ["2016-01-01", "9-10"],
    ["2015-12-31", "9-10"],
    ["2015-12-30", "11-12"],
  ])("puts a swimmer born %s in %s", (birthDate, label) => {
    expect(swimmerAgeGroupOn(birthDate, "2026-12-30", [TEN_UNDER, ELEVEN])?.label).toBe(label);
  });

  it("returns null for a swimmer older than every group", () => {
    expect(swimmerAgeGroupOn("2000-01-01", "2026-12-30", [TEN_UNDER, ELEVEN])).toBeNull();
  });
});
