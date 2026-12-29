import { describe, it, expect } from "vitest";
import type { AvailabilitySeason } from "@swim-app/shared";
import {
  isValidDateIso,
  formatMonthDay,
  formatMonthDayYear,
  weekdayShort,
  addDaysIso,
  withIsCurrent,
} from "../content/CoachAvailabilityContent/availabilityFormat";

function season(partial: Partial<AvailabilitySeason>): AvailabilitySeason {
  return {
    id: "s-1",
    name: "Season",
    startDate: "2026-09-01",
    endDate: "2026-12-05",
    teachesDays: [1, 2, 3, 4, 5],
    weekdayStartTime: "16:00",
    weekdayEndTime: "20:00",
    weekendStartTime: null,
    weekendEndTime: null,
    startsAtDst: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

describe("isValidDateIso", () => {
  it("accepts a valid date", () => {
    expect(isValidDateIso("2026-10-15")).toBe(true);
  });
  it("rejects empty string", () => {
    expect(isValidDateIso("")).toBe(false);
  });
  it("rejects partial date", () => {
    expect(isValidDateIso("2026-12")).toBe(false);
  });
  it("rejects non-date string", () => {
    expect(isValidDateIso("not-a-date")).toBe(false);
  });
  it("rejects date with letters", () => {
    expect(isValidDateIso("2026-1x-15")).toBe(false);
  });
  it("rejects an impossible date like 2026-02-31", () => {
    expect(isValidDateIso("2026-02-31")).toBe(false);
  });
  it("rejects month 13", () => {
    expect(isValidDateIso("2026-13-01")).toBe(false);
  });
  it("accepts Feb 29 on a leap year", () => {
    expect(isValidDateIso("2024-02-29")).toBe(true);
  });
  it("rejects Feb 29 on a non-leap year", () => {
    expect(isValidDateIso("2025-02-29")).toBe(false);
  });
});

describe("formatMonthDay", () => {
  it("formats a valid date", () => {
    expect(formatMonthDay("2026-10-15")).toBe("Oct 15");
  });
  it("returns empty string for empty input", () => {
    expect(formatMonthDay("")).toBe("");
  });
  it("returns empty string for partial date", () => {
    expect(formatMonthDay("2026-12")).toBe("");
  });
  it("returns empty string for invalid string", () => {
    expect(formatMonthDay("not-a-date")).toBe("");
  });
});

describe("formatMonthDayYear", () => {
  it("formats a valid date", () => {
    expect(formatMonthDayYear("2026-10-15")).toBe("Oct 15, 2026");
  });
  it("returns empty string for empty input", () => {
    expect(formatMonthDayYear("")).toBe("");
  });
  it("returns empty string for partial date", () => {
    expect(formatMonthDayYear("2026-12")).toBe("");
  });
});

describe("weekdayShort", () => {
  it("returns a weekday label for a valid date", () => {
    expect(weekdayShort("2026-10-15")).toBe("Thu");
  });
  it("returns empty string for empty input", () => {
    expect(weekdayShort("")).toBe("");
  });
  it("returns empty string for invalid input", () => {
    expect(weekdayShort("bad")).toBe("");
  });
});

describe("addDaysIso", () => {
  it("adds days correctly", () => {
    expect(addDaysIso("2026-10-15", 1)).toBe("2026-10-16");
    expect(addDaysIso("2026-10-31", 1)).toBe("2026-11-01");
    expect(addDaysIso("2026-10-15", -1)).toBe("2026-10-14");
  });
  it("returns empty string for empty input", () => {
    expect(addDaysIso("", 1)).toBe("");
  });
  it("returns empty string for invalid input", () => {
    expect(addDaysIso("not-a-date", 1)).toBe("");
  });
});

// A season is Current only when today falls inside [startDate, endDate].
// The server's findActiveSeasonId only compares startDate and leaves an
// already-ended season flagged until the next starts, so withIsCurrent has
// to recompute. These cases pin down the exact boundary behavior the hero
// meta and the Seasons card read from.
describe("withIsCurrent", () => {
  it("flags the season that straddles today as Current", () => {
    const seasons = [
      season({ id: "fall", startDate: "2026-09-01", endDate: "2026-12-05" }),
      season({ id: "spring", startDate: "2027-03-01", endDate: "2027-05-31" }),
    ];
    const out = withIsCurrent(seasons, "2026-10-20");
    expect(out.find((s) => s.id === "fall")?.isCurrent).toBe(true);
    expect(out.find((s) => s.id === "spring")?.isCurrent).toBe(false);
  });

  it("flags an upcoming season as not Current", () => {
    const seasons = [
      season({ id: "spring", startDate: "2027-03-01", endDate: "2027-05-31" }),
    ];
    const out = withIsCurrent(seasons, "2026-12-28");
    expect(out[0]?.isCurrent).toBe(false);
  });

  it("flags an ended season as not Current, even when it's the latest one that started", () => {
    // Regression: the server would mark this season Current because its
    // startDate <= today and nothing started after. withIsCurrent should
    // see that today > endDate and clear the flag.
    const seasons = [
      season({
        id: "nov-early-dec",
        name: "November to early December",
        startDate: "2026-11-08",
        endDate: "2026-12-05",
      }),
    ];
    const out = withIsCurrent(seasons, "2026-12-28");
    expect(out[0]?.isCurrent).toBe(false);
  });

  it("treats the last day of the season as still Current", () => {
    const seasons = [
      season({
        id: "fall",
        startDate: "2026-09-01",
        endDate: "2026-12-05",
      }),
    ];
    const out = withIsCurrent(seasons, "2026-12-05");
    expect(out[0]?.isCurrent).toBe(true);
  });

  it("treats the first day of the season as already Current", () => {
    const seasons = [
      season({
        id: "fall",
        startDate: "2026-09-01",
        endDate: "2026-12-05",
      }),
    ];
    const out = withIsCurrent(seasons, "2026-09-01");
    expect(out[0]?.isCurrent).toBe(true);
  });

  it("never marks more than one season Current when ranges don't overlap", () => {
    const seasons = [
      season({ id: "fall", startDate: "2026-09-01", endDate: "2026-12-05" }),
      season({ id: "winter", startDate: "2026-12-10", endDate: "2027-02-28" }),
    ];
    const out = withIsCurrent(seasons, "2026-12-07");
    expect(out.every((s) => !s.isCurrent)).toBe(true);
  });
});
