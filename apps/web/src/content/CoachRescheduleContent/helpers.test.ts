import { describe, it, expect } from "vitest";

import { isTimeRejected } from "./helpers";

describe("isTimeRejected", () => {
  it("returns true for codes that mean the picked time cannot be used", () => {
    expect(isTimeRejected("slot_unavailable")).toBe(true);
    expect(isTimeRejected("not_a_lesson_day")).toBe(true);
    expect(isTimeRejected("pool_closed")).toBe(true);
    expect(isTimeRejected("start_in_past")).toBe(true);
    // "occupied" is the coachRescheduleOverride.ts rejection code; the
    // helper drops the pick so the client reloads open times instead of
    // sitting on a stale selection.
    expect(isTimeRejected("occupied")).toBe(true);
  });

  it("returns false for codes that are not time-related rejections", () => {
    expect(isTimeRejected("insufficient_balance")).toBe(false);
    expect(isTimeRejected("warnings_not_acknowledged")).toBe(false);
    expect(isTimeRejected("too_soon")).toBe(false);
    expect(isTimeRejected("too_far")).toBe(false);
    expect(isTimeRejected(undefined)).toBe(false);
  });
});
