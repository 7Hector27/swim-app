import { describe, expect, it } from "vitest";
import type { ResolvedSet } from "@swim-app/shared";

import { scanSwimHistories, type MeetSwimRow, type SwimmerRow } from "../lib/coachTimesBoard";

const SET: ResolvedSet = { id: "usa", key: "usa", kind: "levels", levels: [], ageGroups: [] };
const RECENT = { meetId: "recent", startDate: "2026-12-12" };

function swim(overrides: Partial<MeetSwimRow>): MeetSwimRow {
  return {
    swimId: "swim",
    swimmerId: "nina",
    meetId: "recent",
    meetName: "Winter Open",
    meetStartDate: "2026-12-12",
    swumOn: "2026-12-12",
    eventDistance: 50,
    eventStroke: "free",
    course: "scy",
    timeHundredths: 4000,
    ...overrides,
  } as MeetSwimRow;
}
const EARLIER = {
  meetId: "earlier",
  meetName: "Late Fall",
  meetStartDate: "2026-10-20",
  swumOn: "2026-10-20",
};

function recentPbs(swims: MeetSwimRow[]): number {
  const nina = { id: "nina", birthDate: "2016-07-15", sex: "female" } as SwimmerRow;
  return scanSwimHistories(
    new Map([["nina", swims]]),
    new Map([["nina", nina]]),
    SET,
    { get: () => undefined },
    "2026-09-01",
    RECENT,
  ).recentMeetPbCount;
}

describe("PBs at the most recent meet", () => {
  it("counts an improvement and leaves out a first swim", () => {
    expect(
      recentPbs([
        swim({ ...EARLIER, swimId: "free-before", timeHundredths: 4100 }),
        swim({ swimId: "free-now" }),
        swim({ swimId: "back-first", eventStroke: "back" }),
      ]),
    ).toBe(1);
  });

  it("treats the same event in another course as a first swim", () => {
    expect(
      recentPbs([
        swim({ ...EARLIER, swimId: "meters-before", course: "scm", timeHundredths: 4500 }),
        swim({ swimId: "yards-now" }),
      ]),
    ).toBe(0);
  });

  it("compares with the best before the meet, not an earlier swim at the same meet", () => {
    expect(
      recentPbs([
        swim({ swimId: "day-one", timeHundredths: 4100 }),
        swim({ swimId: "day-two", swumOn: "2026-12-13" }),
      ]),
    ).toBe(0);
  });

  it("doesn't count a slower swim", () => {
    expect(
      recentPbs([
        swim({ ...EARLIER, swimId: "before", timeHundredths: 3900 }),
        swim({ swimId: "now" }),
      ]),
    ).toBe(0);
  });
});
