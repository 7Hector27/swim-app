import { describe, expect, it } from "vitest";

import { priceForLesson, type LessonDurationMinutes, type SwimmerCount } from "@swim-app/shared";
import { formatDollars } from "@/lib/formatDollars";

// Guards the fix for the "bar shows $149, server charges $148.50" bug. The
// web app renders prices by passing the server-pricing cents through
// formatDollars; this verifies that every duration x swimmer-count renders
// the exact same string the user would see on their balance line, with the
// 45 min x 3 case called out explicitly because it is the only half-dollar
// combination in the rate card.

describe("displayed lesson price equals the server price", () => {
  const durations: LessonDurationMinutes[] = [30, 45, 60];
  const swimmerCounts: SwimmerCount[] = [1, 2, 3, 4];

  const expected: Record<string, string> = {
    "30-1": "$60.00",
    "30-2": "$90.00",
    "30-3": "$99.00",
    "30-4": "$108.00",
    "45-1": "$90.00",
    "45-2": "$135.00",
    "45-3": "$148.50",
    "45-4": "$162.00",
    "60-1": "$120.00",
    "60-2": "$180.00",
    "60-3": "$198.00",
    "60-4": "$216.00",
  };

  for (const duration of durations) {
    for (const swimmers of swimmerCounts) {
      it(`${duration} min x ${swimmers} swimmer${swimmers === 1 ? "" : "s"} renders ${expected[`${duration}-${swimmers}`]}`, () => {
        const cents = priceForLesson(duration, swimmers);
        expect(formatDollars(cents)).toBe(expected[`${duration}-${swimmers}`]);
      });
    }
  }

  it("45 min x 3 swimmers renders $148.50 (the only half-dollar price)", () => {
    expect(formatDollars(priceForLesson(45, 3))).toBe("$148.50");
  });
});
