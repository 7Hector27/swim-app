import { describe, expect, it } from "vitest";
import type { PersonalBest, StandardSetDetail } from "@swim-app/shared";

import { buildSaveChanges, nextSwimmerId } from "./eventRows";
import {
  buildCutLookup,
  eventTags,
  resolveSet,
  type SwimmerCutContext,
} from "./eventTags";

const FREE_50 = { eventDistance: 50, eventStroke: "free" as const };
const AGE_GROUP = {
  id: "group",
  key: "9-10",
  label: "9-10",
  minAge: 9,
  maxAge: 10,
};

const SET: StandardSetDetail = {
  id: "set",
  key: "usa-swimming",
  name: "USA Swimming Motivational",
  kind: "levels",
  validFrom: "2024-09-01",
  validTo: null,
  levels: [
    { id: "b", name: "B", displayOrder: 1 },
    { id: "bb", name: "BB", displayOrder: 2 },
  ],
  ageGroups: [AGE_GROUP],
  cuts: [
    {
      ...FREE_50,
      ageGroupId: "group",
      course: "scy",
      sex: "female",
      levelId: "b",
      cutTimeHundredths: 4000,
    },
    {
      ...FREE_50,
      ageGroupId: "group",
      course: "scy",
      sex: "female",
      levelId: "bb",
      cutTimeHundredths: 3600,
    },
  ],
} as unknown as StandardSetDetail;

const CONTEXT: SwimmerCutContext = {
  course: "scy",
  sex: "female",
  ageGroup: resolveSet(SET).ageGroups[0]!,
  set: resolveSet(SET),
  cuts: buildCutLookup(SET),
};

function best(timeHundredths: number, timeString: string): PersonalBest {
  return {
    ...FREE_50,
    course: "scy",
    timeHundredths,
    timeString,
    swimId: "swim",
  };
}

function labels(
  timeHundredths: number | null,
  before: PersonalBest | null,
  isDq = false,
) {
  return eventTags(
    { event: FREE_50, timeHundredths, isDq },
    before,
    CONTEXT,
  ).map((tag) => tag.label);
}

describe("eventTags", () => {
  it("shows a PB with the gain and the cut it newly reaches", () => {
    expect(labels(3950, best(4082, "40.82"))).toEqual([
      "PB, 1.32 faster",
      "New B cut",
    ]);
  });

  it("shows the distance to the next cut when no new one is reached", () => {
    expect(labels(3646, best(3900, "39.00"))).toEqual([
      "PB, 2.54 faster",
      "0.46 to BB",
    ]);
    expect(labels(4100, null)).toEqual(["PB, first time swum", "1.00 to B"]);
  });

  it("says how far off the PB a slower swim is", () => {
    expect(labels(3950, best(3900, "39.00"))[0]).toBe("0.50 off PB 39.00");
    expect(labels(3900, best(3900, "39.00"))[0]).toBe("Matches PB 39.00");
  });

  it("never credits a DQ, and says nothing without a time", () => {
    expect(labels(3000, null, true)).toEqual(["DQ, doesn't count"]);
    expect(labels(null, null)).toEqual([]);
  });
});

describe("nextSwimmerId", () => {
  const needsTimes = (swimmerId: string) => swimmerId !== "done";

  it("moves down the list, then wraps to the top", () => {
    expect(nextSwimmerId(["a", "done", "c"], needsTimes, "a")).toBe("c");
    expect(nextSwimmerId(["a", "done", "c"], needsTimes, "c")).toBe("a");
  });

  it("is null when the current swimmer is the last one left", () => {
    expect(nextSwimmerId(["a", "done"], needsTimes, "a")).toBeNull();
  });
});

describe("buildSaveChanges", () => {
  it("replaces a saved DQ whose time was cleared", () => {
    const result = buildSaveChanges(
      {
        rows: [
          {
            clientId: "row",
            event: FREE_50,
            timeHundredths: null,
            isDq: true,
            saved: {
              ...FREE_50,
              swimId: "swim",
              timeHundredths: 3400,
              isDq: true,
            },
          },
        ],
        removedSwimIds: [],
      },
      "scy",
    );
    expect(result).toEqual({
      ok: true,
      changes: {
        creates: [
          { ...FREE_50, course: "scy", timeString: undefined, isDq: true },
        ],
        patches: [],
        deletes: ["swim"],
      },
    });
  });
});
