import { describe, expect, it } from "vitest";

import type { WeekAvailabilityResponse, WeekDayAvailability } from "@swim-app/shared";

import {
  pickFirstOpenDateForWeekday,
  patternTimeAvailableOnDay,
} from "../content/BookCalendarContent/batchHelpers";

function makeWeek(days: Array<Partial<WeekDayAvailability> & { date: string }>): WeekAvailabilityResponse {
  return {
    needsApproval: false,
    maxDailyLessonMinutes: 240,
    bookingMaxAdvanceWeeks: 52,
    bookingMinAdvanceHours: 16,
    days: days.map((partial) => ({
      dayState: "open",
      openCount: 0,
      totalCount: 0,
      teachingWindows: [],
      slots: [],
      ...partial,
    })) as WeekDayAvailability[],
  };
}

describe("pickFirstOpenDateForWeekday — hop-forward rule", () => {
  it("picks the matching weekday in the first supplied week when it has openings", () => {
    const week = makeWeek([
      { date: "2026-11-02", dayState: "open", openCount: 3 }, // Mon
      { date: "2026-11-04", dayState: "open", openCount: 2 }, // Wed
    ]);
    // Weekday 1 = Monday; from today Nov 2 → the Monday that same week.
    expect(pickFirstOpenDateForWeekday([week], 1, "2026-11-02")).toBe("2026-11-02");
  });

  it("skips the current week when the matching weekday is fully booked, picks the next week", () => {
    const week1 = makeWeek([
      { date: "2026-11-02", dayState: "open", openCount: 0 }, // Mon full
      { date: "2026-11-04", dayState: "open", openCount: 1 }, // Wed open
    ]);
    const week2 = makeWeek([
      { date: "2026-11-09", dayState: "open", openCount: 1 }, // Mon open
    ]);
    expect(
      pickFirstOpenDateForWeekday([week1, week2], 1, "2026-11-02"),
    ).toBe("2026-11-09");
  });

  it("skips the current week when the matching weekday is closed, picks the next week", () => {
    const week1 = makeWeek([
      { date: "2026-11-02", dayState: "closed", openCount: 0 }, // Mon closed
    ]);
    const week2 = makeWeek([
      { date: "2026-11-09", dayState: "open", openCount: 2 }, // Mon open
    ]);
    expect(
      pickFirstOpenDateForWeekday([week1, week2], 1, "2026-11-02"),
    ).toBe("2026-11-09");
  });

  it("ignores dates before fromDate even when they match the weekday and have openings", () => {
    // Deep-link clamp: user asked for a start >= today, so a Monday earlier
    // in the current week shouldn't be the answer.
    const week = makeWeek([
      { date: "2026-10-26", dayState: "open", openCount: 1 }, // Mon last week
      { date: "2026-11-02", dayState: "open", openCount: 1 }, // Mon this week
    ]);
    expect(
      pickFirstOpenDateForWeekday([week], 1, "2026-10-27"),
    ).toBe("2026-11-02");
  });

  it("returns null when none of the supplied weeks hold an open matching day", () => {
    const week1 = makeWeek([
      { date: "2026-11-02", dayState: "open", openCount: 0 }, // Mon full
    ]);
    const week2 = makeWeek([
      { date: "2026-11-09", dayState: "closed", openCount: 0 }, // Mon closed
    ]);
    expect(
      pickFirstOpenDateForWeekday([week1, week2], 1, "2026-11-02"),
    ).toBeNull();
  });

  it("returns the earliest matching date when multiple weeks have openings", () => {
    const week1 = makeWeek([
      { date: "2026-11-02", dayState: "open", openCount: 1 }, // Mon open
    ]);
    const week2 = makeWeek([
      { date: "2026-11-09", dayState: "open", openCount: 1 }, // Mon open
    ]);
    expect(
      pickFirstOpenDateForWeekday([week1, week2], 1, "2026-11-02"),
    ).toBe("2026-11-02");
  });
});

describe("patternTimeAvailableOnDay — clear-on-change rule", () => {
  const day: WeekDayAvailability = {
    date: "2026-11-09",
    dayState: "open",
    openCount: 2,
    totalCount: 3,
    teachingWindows: [{ start: "15:00", end: "17:00" }],
    slots: [
      // 3:00 PM PST = 23:00 UTC on the same date.
      { startsAt: "2026-11-09T23:00:00.000Z", state: "available" },
      // 3:30 PM PST → unavailable on this day.
      { startsAt: "2026-11-09T23:30:00.000Z", state: "unavailable" },
      // 4:00 PM PST → available.
      { startsAt: "2026-11-10T00:00:00.000Z", state: "available" },
    ],
  };

  it("returns true when the pattern's time of day has an available slot on the new day", () => {
    expect(patternTimeAvailableOnDay(day, "15:00")).toBe(true);
    expect(patternTimeAvailableOnDay(day, "16:00")).toBe(true);
  });

  it("returns false when the slot at the pattern's time of day is unavailable", () => {
    // 3:30 PM is unavailable even though a slot exists — must return false
    // so the caller clears the pattern's time and the UI prompts the
    // parent to pick again.
    expect(patternTimeAvailableOnDay(day, "15:30")).toBe(false);
  });

  it("returns false when no slot exists at the pattern's time of day on the new day", () => {
    // 5:00 PM is outside this day's teaching window — no slot at all.
    expect(patternTimeAvailableOnDay(day, "17:00")).toBe(false);
  });

  it("returns false for a day with no slots at all (closed or not loaded)", () => {
    const closed: WeekDayAvailability = {
      date: "2026-11-09",
      dayState: "closed",
      openCount: 0,
      totalCount: 0,
      teachingWindows: [],
      slots: [],
    };
    expect(patternTimeAvailableOnDay(closed, "15:00")).toBe(false);
  });
});
