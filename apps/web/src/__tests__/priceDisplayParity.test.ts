import { describe, expect, it } from "vitest";

import { priceForLesson, type LessonDurationMinutes, type SwimmerCount } from "@swim-app/shared";
import { formatDollars } from "@/lib/formatDollars";

// Guards the "bar must show the exact dollar the server will charge" rule
// from ADR 043: the web app renders prices by passing the server-pricing
// cents through formatDollars, and every duration × swimmer-count should
// render identically on the balance line and in the Stripe session line
// item. Under the new rate card every combination is a whole-dollar
// amount — there is no half-dollar edge case.

describe("displayed lesson price equals the server price", () => {
  const durations: LessonDurationMinutes[] = [30, 45, 60];
  const swimmerCounts: SwimmerCount[] = [1, 2, 3, 4];

  const expected: Record<string, string> = {
    "30-1": "$60.00",
    "30-2": "$80.00",
    "30-3": "$108.00",
    "30-4": "$144.00",
    "45-1": "$90.00",
    "45-2": "$120.00",
    "45-3": "$162.00",
    "45-4": "$216.00",
    "60-1": "$120.00",
    "60-2": "$160.00",
    "60-3": "$216.00",
    "60-4": "$288.00",
  };

  for (const duration of durations) {
    for (const swimmers of swimmerCounts) {
      it(`${duration} min x ${swimmers} swimmer${swimmers === 1 ? "" : "s"} renders ${expected[`${duration}-${swimmers}`]}`, () => {
        const cents = priceForLesson(duration, swimmers);
        expect(formatDollars(cents)).toBe(expected[`${duration}-${swimmers}`]);
      });
    }
  }

  it("every cell is a whole-dollar amount under the new rate card", () => {
    for (const duration of durations) {
      for (const swimmers of swimmerCounts) {
        expect(priceForLesson(duration, swimmers) % 100).toBe(0);
      }
    }
  });
});
