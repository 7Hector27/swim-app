import { describe, expect, it } from "vitest";

import { yearlyClosureCoversDate } from "../lib/yearlyClosureCoversDate";

describe("yearlyClosureCoversDate — non-wrap window", () => {
  const summer = { startMonth: 6, startDay: 1, endMonth: 9, endDay: 30 };

  it("covers the start boundary", () => {
    expect(yearlyClosureCoversDate(summer, "2026-06-01")).toBe(true);
  });

  it("covers the end boundary", () => {
    expect(yearlyClosureCoversDate(summer, "2026-09-30")).toBe(true);
  });

  it("covers a date inside the window", () => {
    expect(yearlyClosureCoversDate(summer, "2026-07-15")).toBe(true);
  });

  it("excludes a date one day before the start", () => {
    expect(yearlyClosureCoversDate(summer, "2026-05-31")).toBe(false);
  });

  it("excludes a date one day after the end", () => {
    expect(yearlyClosureCoversDate(summer, "2026-10-01")).toBe(false);
  });

  it("excludes a date in a different month far outside the window", () => {
    expect(yearlyClosureCoversDate(summer, "2026-12-15")).toBe(false);
  });
});

describe("yearlyClosureCoversDate — wrap window (crosses year)", () => {
  // Egret's winter rule: Nov 1 to Feb 28.
  const winter = { startMonth: 11, startDay: 1, endMonth: 2, endDay: 28 };

  it("covers the start boundary in November", () => {
    expect(yearlyClosureCoversDate(winter, "2026-11-01")).toBe(true);
  });

  it("covers the end boundary in February", () => {
    expect(yearlyClosureCoversDate(winter, "2027-02-28")).toBe(true);
  });

  it("covers a date between start and year-end", () => {
    expect(yearlyClosureCoversDate(winter, "2026-11-26")).toBe(true);
    expect(yearlyClosureCoversDate(winter, "2026-12-31")).toBe(true);
  });

  it("covers a date between year-start and end", () => {
    expect(yearlyClosureCoversDate(winter, "2027-01-01")).toBe(true);
    expect(yearlyClosureCoversDate(winter, "2027-01-15")).toBe(true);
  });

  it("excludes a date one day before the start", () => {
    expect(yearlyClosureCoversDate(winter, "2026-10-31")).toBe(false);
  });

  it("excludes a date one day after the end", () => {
    expect(yearlyClosureCoversDate(winter, "2027-03-01")).toBe(false);
  });

  it("excludes a mid-year date well outside the wrap", () => {
    expect(yearlyClosureCoversDate(winter, "2026-07-04")).toBe(false);
  });
});

describe("yearlyClosureCoversDate — leap year Feb 29", () => {
  // Rule that ends on Feb 28 should still cover Feb 29 in a leap year.
  const winter = { startMonth: 11, startDay: 1, endMonth: 2, endDay: 28 };

  it("covers Feb 29 2028 (leap) even though Feb 29 > Feb 28", () => {
    expect(yearlyClosureCoversDate(winter, "2028-02-29")).toBe(true);
  });

  it("covers Feb 29 2024 (leap) for a wrap closure", () => {
    expect(yearlyClosureCoversDate(winter, "2024-02-29")).toBe(true);
  });

  // 2100 is divisible by 100 but not by 400 — not a leap year. Feb 29
  // shouldn't exist, so the function must treat the string as outside
  // the window (the helper also has to parse it without crashing).
  it("excludes Feb 29 2100 (not a leap year)", () => {
    expect(yearlyClosureCoversDate(winter, "2100-02-29")).toBe(false);
  });

  // 2000 IS a leap year (divisible by 400). Confirm the 400-year rule.
  it("covers Feb 29 2000 (leap year by the 400 rule)", () => {
    expect(yearlyClosureCoversDate(winter, "2000-02-29")).toBe(true);
  });

  // A non-wrap summer rule ending in September should NOT pick up
  // Feb 29 — the leap-year clamp only extends the Feb 28 boundary.
  it("does not accidentally cover Feb 29 for a summer rule", () => {
    const summer = { startMonth: 6, startDay: 1, endMonth: 9, endDay: 30 };
    expect(yearlyClosureCoversDate(summer, "2024-02-29")).toBe(false);
  });
});

describe("yearlyClosureCoversDate — single-day rule", () => {
  // Start == End picks out exactly one calendar day each year.
  const holiday = { startMonth: 7, startDay: 4, endMonth: 7, endDay: 4 };

  it("covers exactly that day", () => {
    expect(yearlyClosureCoversDate(holiday, "2026-07-04")).toBe(true);
  });

  it("excludes the day before and after", () => {
    expect(yearlyClosureCoversDate(holiday, "2026-07-03")).toBe(false);
    expect(yearlyClosureCoversDate(holiday, "2026-07-05")).toBe(false);
  });
});

describe("yearlyClosureCoversDate — malformed input", () => {
  const rule = { startMonth: 11, startDay: 1, endMonth: 2, endDay: 28 };

  it("returns false on a non-ISO string", () => {
    expect(yearlyClosureCoversDate(rule, "nope")).toBe(false);
  });

  it("returns false on a truncated string", () => {
    expect(yearlyClosureCoversDate(rule, "2026-11")).toBe(false);
  });
});
