import { describe, expect, it } from "vitest";

import {
  bookingBlock,
  buildScheduleRows,
  groupLessons,
  lessonPriceCents,
  shortLessonSwimmerNames,
  swimmerDisplayNames,
} from "../content/BookCalendarContent/bookingRules";
import { addDaysToDateStr, getMondayOfWeek } from "../content/BookCalendarContent/helpers";

describe("swimmerDisplayNames", () => {
  it("uses first names, and adds the last name only where two kids share one", () => {
    const names = swimmerDisplayNames(
      [
        { id: "a", firstName: "Sam", lastName: "Rivera" },
        { id: "b", firstName: "Sam", lastName: "Lopez" },
        { id: "c", firstName: "Lucia", lastName: "Rivera" },
      ],
      "2027-01-04",
    );
    expect([...names.values()]).toEqual(["Sam Rivera", "Sam Lopez", "Lucia"]);
  });

  it("adds the age when the full name is shared too", () => {
    const names = swimmerDisplayNames(
      [
        { id: "a", firstName: "Sam", lastName: "Rivera", birthDate: "2018-01-01" },
        { id: "b", firstName: "Sam", lastName: "Rivera", birthDate: "2021-01-01" },
      ],
      "2027-01-04",
    );
    expect([...names.values()]).toEqual(["Sam Rivera (9)", "Sam Rivera (6)"]);
  });
});

describe("pricing", () => {
  it("charges the one-swimmer price for families on that rate", () => {
    expect(lessonPriceCents(60, 3, true)).toBe(lessonPriceCents(60, 1, false));
    expect(lessonPriceCents(60, 3, false)).toBeGreaterThan(lessonPriceCents(60, 1, false));
  });

  it("counts lessons of the same kind together", () => {
    const lesson = { durationMinutes: 60 as const, swimmerCount: 2 };
    expect(groupLessons([lesson, lesson], false)).toEqual([{ ...lesson, quantity: 2 }]);
    expect(groupLessons([{ durationMinutes: 30, swimmerCount: 0 }], false)).toEqual([]);
  });
});

describe("bookingBlock", () => {
  const base = { allowFourKidLessons: false, shortLessonNames: [] as string[] };

  it("allows 1 to 3 swimmers, and 4 only for families Coach allows", () => {
    expect(bookingBlock({ ...base, swimmerCount: 3 })).toBeNull();
    expect(bookingBlock({ ...base, swimmerCount: 4 })?.message).toMatch(/Contact Coach Jason/);
    expect(bookingBlock({ ...base, swimmerCount: 4, allowFourKidLessons: true })).toBeNull();
  });

  it("never allows 5", () => {
    expect(
      bookingBlock({ ...base, swimmerCount: 5, allowFourKidLessons: true })?.kind,
    ).toBe("group_size");
  });

  it("keeps a swimmer aged 3 or under out of a shared lesson", () => {
    const young = { ...base, shortLessonNames: ["Mateo"] };
    expect(bookingBlock({ ...young, swimmerCount: 1 })).toBeNull();
    expect(bookingBlock({ ...young, swimmerCount: 2 })?.message).toMatch(/Book Mateo separately/);
  });
});

describe("shortLessonSwimmerNames", () => {
  it("goes by the age on the lesson's date", () => {
    const swimmers = [{ name: "Mateo", birthDate: "2023-02-10" }];
    expect(shortLessonSwimmerNames(swimmers, "2027-02-09")).toEqual(["Mateo"]);
    expect(shortLessonSwimmerNames(swimmers, "2027-02-10")).toEqual([]);
  });
});

describe("buildScheduleRows", () => {
  const first = "2027-01-06T00:30:00.000Z";
  const second = "2027-01-13T00:30:00.000Z";

  it("only calls a week open after that exact time was checked", () => {
    const rows = buildScheduleRows({
      plannedStartsAt: [first, second],
      overrides: new Map(),
      skippedIndexes: new Set(),
      previewPicks: [{ index: 0, startsAt: first, state: "available" }],
    });
    expect(rows.map((row) => row.status)).toEqual(["open", "checking"]);
  });

  it("shows unavailable, skipped and swapped weeks", () => {
    const swapped = "2027-01-06T01:00:00.000Z";
    const rows = buildScheduleRows({
      plannedStartsAt: [first, second, "2027-01-20T00:30:00.000Z"],
      overrides: new Map([[0, swapped]]),
      skippedIndexes: new Set([2]),
      previewPicks: [
        { index: 0, startsAt: first, state: "available" },
        { index: 1, startsAt: second, state: "unavailable" },
      ],
    });
    expect(rows).toEqual([
      { startsAt: swapped, status: "checking" },
      { startsAt: second, status: "unavailable", state: "unavailable" },
      { startsAt: "2027-01-20T00:30:00.000Z", status: "skipped" },
    ]);
  });
});

describe("date math in other time zones", () => {
  it("gives the same days east of London and west of it", () => {
    const original = process.env.TZ;
    try {
      for (const zone of ["Pacific/Auckland", "Europe/Madrid", "America/Los_Angeles"]) {
        process.env.TZ = zone;
        expect(addDaysToDateStr("2027-01-31", 1)).toBe("2027-02-01");
        expect(getMondayOfWeek("2027-01-05")).toBe("2027-01-04");
      }
    } finally {
      process.env.TZ = original;
    }
  });
});
