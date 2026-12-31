import { describe, expect, it, vi } from "vitest";
import type { CutLookup, ResolvedSet } from "@swim-app/shared";

vi.mock("../db/client", () => ({ db: {} }));

import { lastMeetEventsBySwimmer } from "../lib/lastMeetEvents";
import { buildMeetGroups } from "../lib/meetGroups";
import { buildMeetList, type MeetListSwim } from "../lib/meetList";

const SET: ResolvedSet = {
  id: "set",
  key: "usa-swimming",
  kind: "levels",
  levels: [
    { id: "b", name: "B", displayOrder: 1 },
    { id: "bb", name: "BB", displayOrder: 2 },
  ],
  ageGroups: [
    {
      id: "young",
      key: "10-under",
      label: "10 & under",
      minAge: null,
      maxAge: 10,
    },
  ],
};
const CUTS: CutLookup = {
  get: ({ levelId, eventDistance }) =>
    eventDistance === 50 ? (levelId === "b" ? 4000 : 3600) : undefined,
};

function meet(id: string, startDate: string) {
  const stamp = new Date("2026-12-01T00:00:00Z");
  return {
    id,
    name: id,
    startDate,
    endDate: startDate,
    course: "scy" as const,
    standardSetId: "set",
    createdBy: "coach",
    createdAt: stamp,
    updatedAt: stamp,
  };
}

function swim(
  meetId: string,
  swumOn: string,
  time: number | null,
  isDq = false,
): MeetListSwim {
  return {
    meetId,
    swimmerId: "judy",
    swumOn,
    birthDate: "2018-01-01",
    sex: "female",
    eventDistance: 50,
    eventStroke: "free",
    course: "scy",
    timeHundredths: time,
    isDq,
  };
}

describe("buildMeetList", () => {
  const list = buildMeetList({
    meetRows: [meet("first", "2026-11-15"), meet("second", "2026-12-18")],
    swims: [
      swim("first", "2026-11-15", 3900),
      swim("second", "2026-12-18", 3500),
      swim("second", "2026-12-18", 3000, true),
    ],
    entries: [
      { meetId: "second", swimmerId: "judy" },
      { meetId: "second", swimmerId: "nina" },
    ],
    standards: {
      setNameById: new Map([["set", "USA Swimming Motivational"]]),
      resolvedSets: [SET],
      cutsBySet: new Map([["set", CUTS]]),
    },
  });

  it("counts a first swim apart from PBs, and keeps its new cut", () => {
    expect(list[0]).toMatchObject({
      swimCount: 1,
      pbCount: 0,
      firstSwimCount: 1,
      newCutCount: 1,
      dqCount: 0,
    });
  });

  it("never counts a DQ as a PB or a cut", () => {
    expect(list[1]).toMatchObject({
      swimCount: 2,
      pbCount: 1,
      firstSwimCount: 0,
      newCutCount: 1,
      dqCount: 1,
    });
  });

  it("counts who still needs times, including swimmers added on the day", () => {
    expect(list[1]).toMatchObject({ swimmerCount: 2, enteredCount: 1 });
    expect(list[0]).toMatchObject({ swimmerCount: 1, enteredCount: 1 });
  });
});

describe("lastMeetEventsBySwimmer", () => {
  it("returns the newest meet's events once each", () => {
    const row = (
      meetId: string,
      meetStartDate: string,
      eventDistance: number,
    ) => ({
      swimmerId: "judy",
      meetId,
      meetStartDate,
      eventDistance,
      eventStroke: "free" as const,
    });
    const events = lastMeetEventsBySwimmer([
      row("old", "2026-10-01", 100),
      row("new", "2026-11-01", 25),
      row("new", "2026-11-01", 25),
      row("new", "2026-11-01", 50),
    ]);
    expect(events.get("judy")).toEqual([
      { eventDistance: 25, eventStroke: "free" },
      { eventDistance: 50, eventStroke: "free" },
    ]);
  });
});

describe("buildMeetGroups", () => {
  const registrations = [
    {
      swimmerId: "judy",
      league: "summer_league" as const,
      seasonStartYear: 2026,
    },
    { swimmerId: "lily", league: "club" as const, seasonStartYear: 2026 },
  ];

  it("keeps last summer's swimmers in the group after January 1", () => {
    expect(buildMeetGroups(registrations, "2027-01-02")).toEqual([
      { league: "club", swimmerIds: ["lily"] },
      { league: "summer_league", swimmerIds: ["judy"] },
    ]);
  });
});
