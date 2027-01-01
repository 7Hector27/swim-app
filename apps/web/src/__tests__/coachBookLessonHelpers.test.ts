import { describe, expect, it } from "vitest";
import type { CoachBatchPreviewPick, CoachHouseholdSearchResult } from "@swim-app/shared";

import { laDateTimeToUtcIso } from "../components/CoachTimePicker/helpers";
import {
  bookButtonLabel,
  computeInitialSwimmerIds,
  effectiveLength,
  familyLabel,
  familyShortName,
  matchedSwimmerId,
  submitErrorCopy,
  togglePick,
  withoutArchivedSwimmers,
} from "../content/CoachBookLessonContent/helpers";
import {
  firstWeeklyDate,
  planWeeks,
  weeklyRuleLine,
} from "../content/CoachBookLessonContent/weeklyPlan";

const HOUSEHOLD: CoachHouseholdSearchResult = {
  householdId: "household",
  householdName: "Smith household",
  memberFullNames: [],
  swimmers: [
    { id: "ann", firstName: "Ann", lastName: "Smith", isArchived: false },
    { id: "anna", firstName: "Anna", lastName: "Smith", isArchived: false },
    { id: "ghost", firstName: "Ghost", lastName: "Smith", isArchived: true },
  ],
  homePoolLocationId: null,
};

describe("matchedSwimmerId", () => {
  it("prefers an exact first name over a partial match", () => {
    expect(matchedSwimmerId(HOUSEHOLD, " ann ")).toBe("ann");
    expect(matchedSwimmerId(HOUSEHOLD, "anna s")).toBe("anna");
  });

  it("picks nobody when the search is unclear, a family name, or an archived swimmer", () => {
    expect(matchedSwimmerId(HOUSEHOLD, "an")).toBeNull();
    expect(matchedSwimmerId(HOUSEHOLD, "smith")).toBeNull();
    expect(matchedSwimmerId(HOUSEHOLD, "ghost")).toBeNull();
  });
});

describe("computeInitialSwimmerIds", () => {
  it("returns the prefilled swimmer only when active and in the family", () => {
    expect(computeInitialSwimmerIds(HOUSEHOLD, "ann")).toEqual(["ann"]);
    expect(computeInitialSwimmerIds(HOUSEHOLD, "ghost")).toEqual([]);
    expect(computeInitialSwimmerIds(HOUSEHOLD, "stranger")).toEqual([]);
    expect(computeInitialSwimmerIds(HOUSEHOLD, undefined)).toEqual([]);
    expect(computeInitialSwimmerIds(null, "ann")).toEqual([]);
  });
});

describe("withoutArchivedSwimmers", () => {
  it("drops archived swimmers before the family leaves the server", () => {
    const swimmers = withoutArchivedSwimmers(HOUSEHOLD).swimmers;
    expect(swimmers.map((swimmer) => swimmer.id)).toEqual(["ann", "anna"]);
  });
});

describe("labels", () => {
  it("names the family once and leaves custom names alone", () => {
    expect(familyLabel("Smith household")).toBe("Smith family");
    expect(familyLabel("The Smiths")).toBe("The Smiths");
    expect(familyShortName("Smith household")).toBe("Smith");
  });

  it("says what the button will do in every mode", () => {
    const start = laDateTimeToUtcIso("2026-12-29", "16:30");
    expect(bookButtonLabel("single", start, 1)).toBe("Book Tue 4:30 PM");
    expect(bookButtonLabel("single", null, 0)).toBe("Pick a time first");
    expect(bookButtonLabel("several", null, 3)).toBe("Book 3 lessons");
    expect(bookButtonLabel("weekly", null, 1)).toBe("Book 1 lesson");
    expect(bookButtonLabel("weekly", null, 0)).toBe("Pick your dates first");
  });

  it("explains a home pool that isn't approved", () => {
    expect(submitErrorCopy("home_pool_not_approved")).toBe(
      "This home pool isn't approved. Pick another pool.",
    );
  });

  it("explains a swimmer who was just removed", () => {
    expect(submitErrorCopy("swimmer_removed")).toMatch(/isn't on this family's account anymore/);
  });

  it("never shows a raw API code", () => {
    expect(submitErrorCopy("location_not_found")).toBe("That didn't go through. Try again.");
    expect(submitErrorCopy("Could not reach the server.")).toBe("Could not reach the server.");
  });
});

describe("togglePick", () => {
  it("holds one time per day, in order, and drops a repeated tap", () => {
    const tuesday = laDateTimeToUtcIso("2026-12-29", "16:30");
    const tuesdayLater = laDateTimeToUtcIso("2026-12-29", "17:00");
    const monday = laDateTimeToUtcIso("2026-12-28", "16:30");
    expect(togglePick([tuesday], monday)).toEqual([monday, tuesday]);
    expect(togglePick([tuesday], tuesdayLater)).toEqual([tuesdayLater]);
    expect(togglePick([tuesday], tuesday)).toEqual([]);
  });
});

describe("effectiveLength", () => {
  it("only holds Several dates to the group-size rule", () => {
    expect(effectiveLength("single", 30, 2)).toBe(30);
    expect(effectiveLength("weekly", 30, 3)).toBe(30);
    expect(effectiveLength("several", 30, 2)).toBe(45);
    expect(effectiveLength("several", 45, 3)).toBe(60);
  });
});

describe("weekly plan", () => {
  it("starts a week later when today's time has passed", () => {
    const nowMs = Date.parse(laDateTimeToUtcIso("2026-12-29", "17:00"));
    const input = { anchorDate: "2026-12-29", weekday: 2, nowMs };
    expect(firstWeeklyDate({ ...input, timeOfDay: "16:30" })).toBe("2027-01-05");
    expect(firstWeeklyDate({ ...input, timeOfDay: "18:00" })).toBe("2026-12-29");
  });

  it("spells out the rule across a year end", () => {
    expect(
      weeklyRuleLine({ weekday: 2, timeOfDay: "16:30", startDate: "2026-12-29", weeks: 8 }),
    ).toBe("Every Tuesday at 4:30 PM, Dec 29 to Feb 16");
  });

  it("applies choices to flagged weeks only", () => {
    const starts = ["2026-12-29", "2027-01-05", "2027-01-12"].map((date) =>
      laDateTimeToUtcIso(date, "16:30"),
    );
    const picks = starts.map((startsAt, index) => ({
      index,
      startsAt,
      state: index === 0 ? "available" : "unavailable",
      priceCents: 6000,
      resolvedLocationId: "pool",
      poolMoved: false,
    })) as unknown as CoachBatchPreviewPick[];
    const moved = laDateTimeToUtcIso("2027-01-06", "17:00");
    const plan = planWeeks(
      picks,
      new Map([
        [starts[0]!, { kind: "skip" as const }],
        [starts[1]!, { kind: "move" as const, startsAt: moved }],
      ]),
    );
    expect(plan.map((week) => week.status)).toEqual(["open", "moved", "flagged"]);
    expect(plan.map((week) => week.bookedStartsAt)).toEqual([starts[0], moved, null]);
  });
});
