import { describe, expect, it } from "vitest";

import { BatchSubmitBodySchema, CoachBatchSubmitBodySchema } from "../schemas/booking";

const HOUSEHOLD_ID = "11111111-1111-4111-8111-111111111111";
const POOL_ID = "22222222-2222-4222-8222-222222222222";
const LUCIA = "33333333-3333-4333-8333-333333333333";
const ELENA = "44444444-4444-4444-8444-444444444444";

function weekly(pair: Record<string, unknown> = {}, body: Record<string, unknown> = {}) {
  return {
    mode: "weekly",
    householdId: HOUSEHOLD_ID,
    locationId: POOL_ID,
    pattern: [
      { weekday: 2, timeOfDay: "16:30", durationMinutes: 45, swimmerIds: [LUCIA, ELENA], ...pair },
    ],
    startDate: "2027-01-05",
    weeks: 4,
    ...body,
  };
}

function manual(swimmerIds: string[]) {
  return {
    mode: "manual",
    householdId: HOUSEHOLD_ID,
    locationId: POOL_ID,
    picks: [{ startsAt: "2027-01-06T00:30:00.000Z", durationMinutes: 45, swimmerIds }],
  };
}

describe("recurring bodies", () => {
  it("refuses a length the group can't book, for parents only", () => {
    const tooShort = weekly({ durationMinutes: 30 });
    expect(BatchSubmitBodySchema.safeParse(weekly()).success).toBe(true);
    expect(BatchSubmitBodySchema.safeParse(tooShort).success).toBe(false);
    expect(CoachBatchSubmitBodySchema.safeParse(tooShort).success).toBe(true);
  });

  it.each([["2027-13-45"], ["2027-02-30"]])("refuses the impossible date %s", (startDate) => {
    expect(BatchSubmitBodySchema.safeParse(weekly({}, { startDate })).success).toBe(false);
  });

  it.each([["99:99"], ["24:00"], ["16:60"]])("refuses the impossible time %s", (timeOfDay) => {
    expect(BatchSubmitBodySchema.safeParse(weekly({ timeOfDay })).success).toBe(false);
    expect(CoachBatchSubmitBodySchema.safeParse(weekly({ timeOfDay })).success).toBe(false);
  });
});

describe("the same swimmer twice on one lesson", () => {
  it("is refused in both modes", () => {
    expect(BatchSubmitBodySchema.safeParse(manual([LUCIA, ELENA])).success).toBe(true);
    expect(BatchSubmitBodySchema.safeParse(manual([LUCIA, LUCIA])).success).toBe(false);
    expect(
      BatchSubmitBodySchema.safeParse(weekly({ swimmerIds: [LUCIA, LUCIA] })).success,
    ).toBe(false);
  });
});
