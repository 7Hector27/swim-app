import { describe, expect, it } from "vitest";

import { isLengthAllowedForAges, needsShortLesson } from "../lib/lessonRules";

describe("needsShortLesson", () => {
  it("covers a swimmer until the day before they turn 4", () => {
    expect(needsShortLesson("2023-01-07", "2027-01-06")).toBe(true);
    expect(needsShortLesson("2023-01-07", "2027-01-07")).toBe(false);
  });

  it("covers swimmers younger than 3 too", () => {
    expect(needsShortLesson("2025-01-07", "2027-01-06")).toBe(true);
  });
});

describe("isLengthAllowedForAges", () => {
  it("allows only 30 minutes when any swimmer is 3 on the day", () => {
    const birthDates = ["2015-06-01", "2023-06-01"];
    expect(isLengthAllowedForAges(30, birthDates, "2027-01-06")).toBe(true);
    expect(isLengthAllowedForAges(45, birthDates, "2027-01-06")).toBe(false);
    expect(isLengthAllowedForAges(60, birthDates, "2027-06-01")).toBe(true);
  });
});
