import { describe, expect, it } from "vitest";
import { checkCoachRescheduleOverride } from "../lib/coachRescheduleOverride";

type OverrideInput = Parameters<typeof checkCoachRescheduleOverride>[0];

const POOL_ID = "aaaaaaaa-0000-0000-0000-000000000001";
const OTHER_POOL_ID = "aaaaaaaa-0000-0000-0000-000000000002";
const NOW = new Date("2026-07-15T20:00:00.000Z"); // 1:00 PM LA
const INSIDE_HOURS = new Date("2026-07-15T23:00:00.000Z"); // 4:00 PM LA
const BEFORE_HOURS = new Date("2026-07-15T21:00:00.000Z"); // 2:00 PM LA

function baseInput(overrides: Partial<OverrideInput> = {}): OverrideInput {
  return {
    startsAt: INSIDE_HOURS,
    durationMinutes: 30,
    locationId: POOL_ID,
    laDateStr: "2026-07-15",
    nowUtc: NOW,
    config: {
      id: "11111111-1111-1111-1111-111111111111",
      maxDailyLessonMinutes: 240,
      bookingMinAdvanceHours: 16,
      bookingMaxAdvanceWeeks: 10,
      defaultTeachesDays: [1, 2, 3, 4, 5, 6, 7],
      defaultStartTime: "16:00:00",
      defaultEndTime: "20:00:00",
      maxFamilyPoolDriveMinutes: 30,
      driveTimeBufferMinutes: 10,
      createdAt: NOW,
      updatedAt: NOW,
    },
    seasons: [],
    overrides: [],
    blocked: [],
    driveTimes: [],
    existingLessons: [],
    isPoolClosed: false,
    acknowledgedWarnings: {},
    ...overrides,
  };
}

describe("checkCoachRescheduleOverride", () => {
  it("lets a time through with nothing to record when no limit is broken", () => {
    expect(checkCoachRescheduleOverride(baseInput())).toEqual({ kind: "ok", override: null });
  });

  it("returns every warning until each one that fired is accepted", () => {
    const input = baseInput({
      startsAt: BEFORE_HOURS,
      config: { ...baseInput().config, maxDailyLessonMinutes: 15 },
    });
    const expected = expect.objectContaining({ outsideHours: true, dailyCapExceeded: true });
    expect(checkCoachRescheduleOverride(input)).toEqual({ kind: "warnings", warnings: expected });
    expect(
      checkCoachRescheduleOverride({ ...input, acknowledgedWarnings: { outsideHours: true } }),
    ).toEqual({ kind: "warnings", warnings: expected });
    expect(
      checkCoachRescheduleOverride({
        ...input,
        acknowledgedWarnings: { outsideHours: true, dailyCapExceeded: true },
      }),
    ).toEqual({ kind: "ok", override: expected });
  });

  it("records what the server found, not extra boxes the client claims", () => {
    expect(
      checkCoachRescheduleOverride(
        baseInput({ acknowledgedWarnings: { outsideHours: true, travelBufferViolated: true } }),
      ),
    ).toEqual({ kind: "ok", override: null });
  });

  it("rejects an overlap at any pool, whatever was accepted", () => {
    const overlapping = {
      startsAt: new Date(INSIDE_HOURS.getTime() + 15 * 60_000),
      durationMinutes: 30,
      locationId: OTHER_POOL_ID,
    };
    expect(
      checkCoachRescheduleOverride(
        baseInput({
          existingLessons: [overlapping],
          acknowledgedWarnings: { travelBufferViolated: true },
        }),
      ),
    ).toEqual({ kind: "rejected", reason: "occupied" });
  });

  it("allows a lesson that starts right as another ends at the same pool", () => {
    const backToBack = {
      startsAt: new Date(INSIDE_HOURS.getTime() - 30 * 60_000),
      durationMinutes: 30,
      locationId: POOL_ID,
    };
    expect(checkCoachRescheduleOverride(baseInput({ existingLessons: [backToBack] })).kind).toBe(
      "ok",
    );
  });

  it("rejects a closed pool", () => {
    expect(checkCoachRescheduleOverride(baseInput({ isPoolClosed: true }))).toEqual({
      kind: "rejected",
      reason: "pool_closed",
    });
  });
});
