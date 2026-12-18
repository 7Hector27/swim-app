import { describe, it, expect } from "vitest";
import { formatDateRange } from "../lib/formatDateRange";

describe("formatDateRange", () => {
  it("same day → single date", () => {
    expect(formatDateRange("2026-12-06", "2026-12-06")).toBe("Dec 6");
  });

  it("same month different days → 'Dec 6 to 7'", () => {
    expect(formatDateRange("2026-12-06", "2026-12-07")).toBe("Dec 6 to 7");
  });

  it("crosses months in the same year → 'Nov 30 to Dec 1'", () => {
    expect(formatDateRange("2026-11-30", "2026-12-01")).toBe("Nov 30 to Dec 1");
  });

  it("crosses years → both dates include the year", () => {
    expect(formatDateRange("2026-12-30", "2027-01-02")).toBe(
      "Dec 30, 2026 to Jan 2, 2027",
    );
  });

  it("drops leading zero from day-of-month", () => {
    expect(formatDateRange("2026-01-05", "2026-01-05")).toBe("Jan 5");
  });
});
