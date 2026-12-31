import { describe, expect, it } from "vitest";
import type { CutLookup, ResolvedSet } from "@swim-app/shared";

import { buildMeetList } from "../lib/meetList";
import {
  ageGroupsWithBests,
  agingUpNote,
  boardBests,
  boardResults,
  rangeStart,
  swimmersWithinOneSecond,
  type BoardSwim,
  type BoardSwimmer,
} from "../lib/timesBoard";

const TODAY = "2026-12-30";
const TEN = { id: "ten", key: "10-under", label: "10 & under", minAge: null, maxAge: 10 };
const ELEVEN = { id: "eleven", key: "11-12", label: "11-12", minAge: 11, maxAge: 12 };
const LEVELS: ResolvedSet = {
  id: "usa",
  key: "usa-swimming",
  kind: "levels",
  levels: [
    { id: "b", name: "B", displayOrder: 1 },
    { id: "bb", name: "BB", displayOrder: 2 },
    { id: "a", name: "A", displayOrder: 3 },
  ],
  ageGroups: [TEN, ELEVEN],
};
// 50 Free, girls: B 40.00, BB 36.00, A 34.00, and faster at 11-12.
const FREE_CUTS: Record<string, Record<string, number>> = {
  ten: { b: 4000, bb: 3600, a: 3400 },
  eleven: { b: 3700, bb: 3300, a: 3100 },
};
const LEVEL_CUTS: CutLookup = {
  get: (key) =>
    key.eventStroke === "free" && key.eventDistance === 50
      ? FREE_CUTS[key.ageGroupId]?.[key.levelId]
      : undefined,
};
const QUALIFYING: ResolvedSet = {
  ...LEVELS,
  id: "isl",
  key: "isl",
  kind: "qualifying",
  levels: [{ id: "a", name: "Champs", displayOrder: 1 }],
};
const USA = { set: LEVELS, cuts: LEVEL_CUTS };
const ISL = { set: QUALIFYING, cuts: LEVEL_CUTS };

const NINA: BoardSwimmer = {
  id: "nina",
  firstName: "Nina",
  lastName: "Alvarez",
  birthDate: "2017-07-15",
  sex: "female",
};
const BY_ID = new Map([[NINA.id, NINA]]);

const LATEST = { meetId: "latest", meetName: "Winter Meet", meetStartDate: "2026-12-12", swumOn: "2026-12-12" };
const EARLIER = { meetId: "earlier", meetName: "Fall Splash", meetStartDate: "2026-10-20", swumOn: "2026-10-20" };

let nextSwimId = 0;
function swim(overrides: Partial<BoardSwim> = {}): BoardSwim {
  nextSwimId += 1;
  return {
    swimId: `swim-${nextSwimId}`,
    swimmerId: "nina",
    ...LATEST,
    eventDistance: 50,
    eventStroke: "free",
    course: "scy",
    timeHundredths: 4500,
    ...overrides,
  };
}

function results(swims: BoardSwim[], since: string | null = null) {
  return boardResults({
    swims,
    swimmersById: BY_ID,
    standards: USA,
    since,
    latestMeetId: "latest",
  });
}

function bestOf(timeHundredths: number, standards = USA) {
  return boardBests({
    swims: [swim({ timeHundredths })],
    swimmersById: BY_ID,
    standards,
    today: TODAY,
  })[0]!;
}

describe("rangeStart", () => {
  it.each([
    ["30d", "2026-11-30"],
    ["3m", "2026-09-30"],
    ["12m", "2025-12-30"],
    ["all", null],
  ] as const)("%s starts on %s", (range, expected) => {
    expect(rangeStart(range, TODAY)).toBe(expected);
  });

  it("stops at the end of a shorter month", () => {
    expect(rangeStart("3m", "2026-05-31")).toBe("2026-02-28");
  });
});

describe("PBs at the latest meet", () => {
  it("counts an improvement and leaves out a first swim", () => {
    const { latestMeetPbCount } = results([
      swim({ ...EARLIER, timeHundredths: 4600 }),
      swim(),
      swim({ eventStroke: "back" }),
    ]);
    expect(latestMeetPbCount).toBe(1);
  });

  it("treats the same event in another course as a first swim", () => {
    const { latestMeetPbCount } = results([
      swim({ ...EARLIER, course: "scm", timeHundredths: 4900 }),
      swim(),
    ]);
    expect(latestMeetPbCount).toBe(0);
  });

  it("compares with the best before the meet, not an earlier swim at it", () => {
    const { latestMeetPbCount } = results([
      swim({ timeHundredths: 4600 }),
      swim({ swumOn: "2026-12-13" }),
    ]);
    expect(latestMeetPbCount).toBe(0);
  });

  it("doesn't count a slower swim", () => {
    const { latestMeetPbCount } = results([
      swim({ ...EARLIER, timeHundredths: 4400 }),
      swim(),
    ]);
    expect(latestMeetPbCount).toBe(0);
  });
});

describe("new cuts", () => {
  it("counts a first swim that reaches a cut, but not repeating the same cut", () => {
    const { newCuts } = results([
      swim({ ...EARLIER, timeHundredths: 3900 }),
      swim({ timeHundredths: 3800 }),
    ]);
    expect(newCuts.map((cut) => [cut.cutName, cut.swumOn])).toEqual([["B", "2026-10-20"]]);
  });

  it("lists the newest first and leaves out cuts before the range", () => {
    const swims = [
      swim({ ...EARLIER, timeHundredths: 3900 }),
      swim({ timeHundredths: 3500 }),
    ];
    expect(results(swims).newCuts.map((cut) => cut.cutName)).toEqual(["BB", "B"]);
    expect(results(swims, "2026-12-01").newCuts.map((cut) => cut.cutName)).toEqual(["BB"]);
  });

  it("adds up to the numbers on the meets list, also across a birthday", () => {
    // Turns 11 between the meets, so 36.50 has to earn its B again.
    const lily = { ...NINA, birthDate: "2015-11-15" };
    const swims = [
      swim({ ...EARLIER, timeHundredths: 3750 }),
      swim({ timeHundredths: 3650 }),
    ];
    const board = boardResults({
      swims,
      swimmersById: new Map([[lily.id, lily]]),
      standards: USA,
      since: null,
      latestMeetId: "latest",
    });
    const meetRow = (id: string, startDate: string) =>
      ({
        id,
        name: id,
        startDate,
        endDate: startDate,
        course: "scy",
        standardSetId: "usa",
        createdAt: new Date(),
        updatedAt: new Date(),
      }) as Parameters<typeof buildMeetList>[0]["meetRows"][number];
    const list = buildMeetList({
      meetRows: [meetRow("earlier", "2026-10-20"), meetRow("latest", "2026-12-12")],
      swims: swims.map((row) => ({ ...row, isDq: false, birthDate: lily.birthDate, sex: lily.sex })),
      entries: [],
      standards: {
        setNameById: new Map([["usa", "USA"]]),
        resolvedSets: [LEVELS],
        cutsBySet: new Map([["usa", LEVEL_CUTS]]),
      },
    });
    expect(list.map((meet) => meet.newCutCount)).toEqual([1, 1]);
    expect(board.newCuts).toHaveLength(2);
    expect(board.latestMeetPbCount).toBe(list[1]!.pbCount);
  });
});

describe("boardBests", () => {
  it("keeps the fastest swim per event and the first day it was swum", () => {
    const bests = boardBests({
      swims: [
        swim({ timeHundredths: 3800 }),
        swim({ ...EARLIER, timeHundredths: 3800 }),
        swim({ timeHundredths: 3900 }),
        swim({ course: "lcm", timeHundredths: 4200 }),
      ],
      swimmersById: BY_ID,
      standards: USA,
      today: TODAY,
    });
    expect(bests).toHaveLength(2);
    expect(bests[0]).toMatchObject({
      lastName: "Alvarez",
      age: 9,
      ageGroup: { key: "female:9-10", label: "Girls 9-10" },
      timeHundredths: 3800,
      meetName: "Fall Splash",
      swumOn: "2026-10-20",
    });
  });

  it("measures progress from the reached cut to the next one", () => {
    const best = bestOf(3700);
    expect(best.cutName).toBe("B");
    expect(best.nextCut).toEqual({ name: "BB", secondsAway: 1, progressPercent: 75 });
  });

  it("tracks toward the first cut when none is reached", () => {
    const best = bestOf(5000);
    expect(best.cutName).toBeNull();
    expect(best.nextCut).toEqual({ name: "B", secondsAway: 10, progressPercent: 80 });
  });

  it("has nothing left to aim for at the top cut", () => {
    expect(bestOf(3400)).toMatchObject({ cutName: "A", nextCut: null });
  });

  it("tracks toward a qualifying set's one cut", () => {
    expect(bestOf(4250, ISL)).toMatchObject({
      cutName: null,
      nextCut: { name: "Champs", secondsAway: 8.5, progressPercent: 80 },
    });
    expect(bestOf(3300, ISL)).toMatchObject({ cutName: "Champs", nextCut: null });
  });

  it("leaves out swimmers too old for the set", () => {
    const adult = { ...NINA, birthDate: "2000-01-01" };
    expect(
      boardBests({
        swims: [swim()],
        swimmersById: new Map([[adult.id, adult]]),
        standards: USA,
        today: TODAY,
      }),
    ).toEqual([]);
  });

  it("lists only the age groups that have a time", () => {
    expect(ageGroupsWithBests(LEVELS, [bestOf(4500)])).toEqual([
      { key: "female:9-10", label: "Girls 9-10" },
    ]);
  });
});

describe("swimmersWithinOneSecond", () => {
  it("counts a swimmer once however many events are close", () => {
    const close = bestOf(3700);
    expect(
      swimmersWithinOneSecond([close, { ...close, course: "lcm" }, { ...bestOf(3800), swimmerId: "maya" }]),
    ).toBe(1);
  });
});

describe("agingUpNote", () => {
  const note = (timeHundredths: number) =>
    agingUpNote({
      swimmer: NINA,
      bests: [bestOf(timeHundredths)],
      standards: USA,
      current: TEN,
      next: ELEVEN,
    });

  it("says how the closest cut moves", () => {
    expect(note(3700)).toBe("50 Free BB cut moves from 36.00 to 33.00");
  });

  it("says nothing when there is no cut to chase", () => {
    expect(note(3300)).toBeNull();
  });
});
