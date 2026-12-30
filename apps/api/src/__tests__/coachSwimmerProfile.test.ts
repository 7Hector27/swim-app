import { describe, expect, it } from "vitest";

import { newestMeetWithPersonalBests, type TimedMeetSwim } from "../lib/coachSwimmerProfile";

function swim(overrides: Partial<TimedMeetSwim>): TimedMeetSwim {
  return {
    meetId: "fall",
    meetName: "Fall Splash",
    swumOn: "2026-10-04",
    eventDistance: 50,
    eventStroke: "free",
    course: "scy",
    timeHundredths: 3000,
    ...overrides,
  };
}

const winter = { meetId: "winter", meetName: "Winter Classic", swumOn: "2026-12-06" };

describe("newestMeetWithPersonalBests", () => {
  it("returns null with no timed swims", () => {
    expect(newestMeetWithPersonalBests([])).toBeNull();
  });

  it("counts the current bests set at the newest meet that has any", () => {
    const result = newestMeetWithPersonalBests([
      swim({}),
      swim({ eventStroke: "back", timeHundredths: 3500 }),
      swim({ ...winter, timeHundredths: 2900 }),
      swim({ ...winter, eventStroke: "fly", timeHundredths: 3300 }),
      swim({ ...winter, eventStroke: "back", timeHundredths: 3600 }),
    ]);
    expect(result).toEqual({ count: 2, ...winter });
  });

  it("skips a newer meet with no bests", () => {
    const result = newestMeetWithPersonalBests([swim({}), swim({ ...winter, timeHundredths: 3100 })]);
    expect(result?.meetId).toBe("fall");
  });

  it("does not treat a matched time as a new best", () => {
    const result = newestMeetWithPersonalBests([swim({ ...winter }), swim({})]);
    expect(result?.meetId).toBe("fall");
  });

  it("keeps courses separate", () => {
    const result = newestMeetWithPersonalBests([
      swim({}),
      swim({ ...winter, course: "lcm", timeHundredths: 3400 }),
    ]);
    expect(result).toEqual({ count: 1, ...winter });
  });
});
