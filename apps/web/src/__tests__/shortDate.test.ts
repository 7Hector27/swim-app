import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { formatShortMonthDay } from "../lib/shortDate";

describe("formatShortMonthDay", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T20:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("leaves the year out this year and shows it for any other", () => {
    expect(formatShortMonthDay("2026-12-17")).toBe("Dec 17");
    expect(formatShortMonthDay("2025-12-17")).toBe("Dec 17, 2025");
  });
});
