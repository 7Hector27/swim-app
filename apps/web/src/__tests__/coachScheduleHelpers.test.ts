import { describe, expect, it } from "vitest";
import { formatDuration } from "@/content/CoachScheduleContent/helpers";

// formatDuration drives every duration label on /coach/schedule — the
// day card header ("0.5 of 4.5 hrs" style was replaced), the day strip
// sub-label, the week-view column headers + phone agenda, and the hero
// meta. Jason reads schedules as clock durations (hr + min), never as
// decimal hours.

describe("formatDuration", () => {
  it("returns '0 min' for zero", () => {
    expect(formatDuration(0)).toBe("0 min");
  });

  it("returns minutes only for under-an-hour spans", () => {
    expect(formatDuration(5)).toBe("5 min");
    expect(formatDuration(30)).toBe("30 min");
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(59)).toBe("59 min");
  });

  it("singularizes the hour label for exactly one hour", () => {
    expect(formatDuration(60)).toBe("1 hr");
  });

  it("pluralizes the hour label past one hour", () => {
    expect(formatDuration(120)).toBe("2 hrs");
    expect(formatDuration(180)).toBe("3 hrs");
    expect(formatDuration(600)).toBe("10 hrs");
  });

  it("joins hours and minutes with a space (no decimals, no fractions)", () => {
    expect(formatDuration(75)).toBe("1 hr 15 min");
    expect(formatDuration(90)).toBe("1 hr 30 min");
    expect(formatDuration(105)).toBe("1 hr 45 min");
    expect(formatDuration(135)).toBe("2 hrs 15 min");
    expect(formatDuration(270)).toBe("4 hrs 30 min");
  });

  it("drops the minutes slot when the value is a whole number of hours", () => {
    expect(formatDuration(60)).not.toContain("0 min");
    expect(formatDuration(120)).not.toContain("0 min");
    expect(formatDuration(360)).toBe("6 hrs");
  });

  it("rounds non-integer minute inputs to the nearest minute", () => {
    // Non-integer minutes shouldn't appear in practice (lesson durations
    // are 30/45/60 and teaching windows are quarter-hour aligned) but
    // the formatter is defensive.
    expect(formatDuration(44.6)).toBe("45 min");
    expect(formatDuration(59.4)).toBe("59 min");
  });

  it("clamps negative inputs to zero", () => {
    expect(formatDuration(-5)).toBe("0 min");
    expect(formatDuration(-60)).toBe("0 min");
  });

  it("never produces a decimal in the output", () => {
    // Regression guard for the old 'formatHours' + 'hrs.toFixed(1)'
    // behavior that could print "0.5 of 4.5 hrs".
    for (const minutes of [15, 30, 45, 60, 75, 90, 150, 270, 450, 599]) {
      expect(formatDuration(minutes)).not.toMatch(/\d+\.\d+/);
    }
  });
});
