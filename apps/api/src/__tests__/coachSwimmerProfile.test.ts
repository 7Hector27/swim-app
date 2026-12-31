import { describe, expect, it } from "vitest";

import { newestMeetWithPersonalBests, type TimedMeetSwim } from "../lib/coachSwimmerProfile";

function swim(overrides: Partial<TimedMeetSwim>): TimedMeetSwim {
  return {
    meetId: "fall",
    meetName: "Fall Splash",
    swumOn: "2026-10-04",
    createdAt: new Date("2026-10-04T18:00:00Z"),
    eventDistance: 50,
    eventStroke: "free",
    course: "scy",
    timeHundredths: 3000,
    ...overrides,
  };
}

const summer = { meetId: "summer", meetName: "Summer Open", swumOn: "2026-07-11" };
const winter = { meetId: "winter", meetName: "Winter Classic", swumOn: "2026-12-06" };

describe("newestMeetWithPersonalBests", () => {
  it("returns null with no timed swims", () => {
    expect(newestMeetWithPersonalBests([])).toBeNull();
  });

  it("returns null when every best is a first swim", () => {
    expect(
      newestMeetWithPersonalBests([swim({}), swim({ ...winter, eventStroke: "fly" })]),
    ).toBeNull();
  });

  it("counts the current bests set at the newest meet that has any", () => {
    const result = newestMeetWithPersonalBests([
      swim({}),
      swim({ eventStroke: "back", timeHundredths: 3500 }),
      swim({ ...winter, timeHundredths: 2900 }),
      swim({ eventStroke: "breast", timeHundredths: 4100 }),
      swim({ ...winter, eventStroke: "breast", timeHundredths: 4000 }),
      swim({ ...winter, eventStroke: "fly", timeHundredths: 3300 }),
      swim({ ...winter, eventStroke: "back", timeHundredths: 3600 }),
    ]);
    expect(result).toEqual({ count: 2, ...winter });
  });

  it("skips a newer meet with no bests", () => {
    const result = newestMeetWithPersonalBests([
      swim({ ...summer, timeHundredths: 3200 }),
      swim({}),
      swim({ ...winter, timeHundredths: 3100 }),
    ]);
    expect(result?.meetId).toBe("fall");
  });

  it("does not treat a matched time as a new best", () => {
    const result = newestMeetWithPersonalBests([
      swim({ ...winter }),
      swim({}),
      swim({ ...summer, timeHundredths: 3200 }),
    ]);
    expect(result?.meetId).toBe("fall");
  });

  it("counts a faster swim later on the same day as the first one", () => {
    const final = swim({ timeHundredths: 2900, createdAt: new Date("2026-10-04T21:00:00Z") });
    expect(newestMeetWithPersonalBests([final, swim({})])?.count).toBe(1);
    const slowerFinal = { ...final, timeHundredths: 3100 };
    expect(newestMeetWithPersonalBests([slowerFinal, swim({})])).toBeNull();
  });

  it("keeps courses separate", () => {
    const result = newestMeetWithPersonalBests([
      swim({ timeHundredths: 2900 }),
      swim({ course: "lcm", timeHundredths: 3500 }),
      swim({ ...winter, course: "lcm", timeHundredths: 3400 }),
    ]);
    expect(result).toEqual({ count: 1, ...winter });
  });
});
