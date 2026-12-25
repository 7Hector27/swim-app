import { describe, expect, it } from "vitest";
import {
  formatSlotTime,
  formatSwimmerListShort,
  groupSlotsForDisplay,
  mapBookingApiResponse,
} from "../content/BookCalendarContent/helpers";

describe("formatSlotTime", () => {
  it("displays 4:30 PM for a 4:30 PM Los Angeles slot regardless of the server's time zone", () => {
    // 4:30 PM PST = 2026-01-26T00:30:00.000Z (UTC date is Jan 27, LA date is Jan 26)
    expect(formatSlotTime("2026-01-27T00:30:00.000Z")).toBe("4:30 PM");
  });

  it("displays 7:00 AM for a 7:00 AM Los Angeles summer slot (PDT)", () => {
    // 7:00 AM PDT = 2026-07-15T14:00:00.000Z
    expect(formatSlotTime("2026-07-15T14:00:00.000Z")).toBe("7:00 AM");
  });
});

describe("mapBookingApiResponse", () => {
  it("maps 422 not_a_lesson_day to friendly message", () => {
    const result = mapBookingApiResponse(422, { error: "not_a_lesson_day" });
    expect(result.status).toBe("error");
    expect("message" in result && result.message).toContain("isn't available for lessons");
  });

  it("maps 422 too_soon to the text Jason message", () => {
    const result = mapBookingApiResponse(422, { error: "too_soon" });
    expect(result.status).toBe("error");
    expect("message" in result && result.message).toContain("text Jason");
  });

  it("maps 422 too_far to advance limit message", () => {
    const result = mapBookingApiResponse(422, { error: "too_far" });
    expect(result.status).toBe("error");
    expect("message" in result && result.message).toContain("10 weeks");
  });

  it("maps 422 slot_unavailable to a neutral unavailability message", () => {
    const result = mapBookingApiResponse(422, { error: "slot_unavailable" });
    expect(result.status).toBe("error");
    expect("message" in result && result.message).toContain("isn't available");
  });

  it("maps 403 to permission denied message", () => {
    const result = mapBookingApiResponse(403, { error: "forbidden" });
    expect(result.status).toBe("error");
    expect("message" in result && result.message).toContain("permission");
  });

  it("maps 500 to generic error", () => {
    const result = mapBookingApiResponse(500, null);
    expect(result.status).toBe("error");
    expect("message" in result && result.message).toContain("Something went wrong");
  });

  it("maps 422 with unknown error code to generic message", () => {
    const result = mapBookingApiResponse(422, { error: "unknown_code" });
    expect(result.status).toBe("error");
    expect("message" in result && result.message).toContain("Something went wrong");
  });

  it("maps 422 with non-string error to generic message", () => {
    const result = mapBookingApiResponse(422, { error: 42 });
    expect(result.status).toBe("error");
    expect("message" in result && result.message).toContain("Something went wrong");
  });
});

describe("groupSlotsForDisplay", () => {
  const slot = (startsAt: string) => ({ startsAt });

  it("returns empty buckets for an empty slot list", () => {
    expect(groupSlotsForDisplay([])).toEqual({ afternoon: [], evening: [] });
  });

  it("puts a 4:00 PM LA slot in afternoon and a 5:00 PM LA slot in evening", () => {
    // 4:00 PM PST = 2026-01-27T00:00:00Z. 5:00 PM PST = 2026-01-27T01:00:00Z.
    const fourPm = slot("2026-01-27T00:00:00.000Z");
    const fivePm = slot("2026-01-27T01:00:00.000Z");
    const result = groupSlotsForDisplay([fourPm, fivePm]);
    expect(result.afternoon).toEqual([fourPm]);
    expect(result.evening).toEqual([fivePm]);
  });

  it("includes a 4:45 PM LA slot in afternoon (boundary is 5:00 PM exact)", () => {
    const fourFortyFive = slot("2026-01-27T00:45:00.000Z");
    const result = groupSlotsForDisplay([fourFortyFive]);
    expect(result.afternoon).toEqual([fourFortyFive]);
    expect(result.evening).toEqual([]);
  });

  it("keeps slots in their input order inside each bucket", () => {
    // Afternoon: 4:00, 4:30, 4:45. Evening: 5:00, 6:00, 7:00.
    const inputs = [
      slot("2026-01-27T00:00:00.000Z"),
      slot("2026-01-27T00:30:00.000Z"),
      slot("2026-01-27T00:45:00.000Z"),
      slot("2026-01-27T01:00:00.000Z"),
      slot("2026-01-27T02:00:00.000Z"),
      slot("2026-01-27T03:00:00.000Z"),
    ];
    const result = groupSlotsForDisplay(inputs);
    expect(result.afternoon.map((s) => s.startsAt)).toEqual([
      "2026-01-27T00:00:00.000Z",
      "2026-01-27T00:30:00.000Z",
      "2026-01-27T00:45:00.000Z",
    ]);
    expect(result.evening.map((s) => s.startsAt)).toEqual([
      "2026-01-27T01:00:00.000Z",
      "2026-01-27T02:00:00.000Z",
      "2026-01-27T03:00:00.000Z",
    ]);
  });

  it("buckets pre-noon LA slots into afternoon (the mock only shows two groups)", () => {
    // 11:00 AM PST = 2026-01-26T19:00:00Z.
    const elevenAm = slot("2026-01-26T19:00:00.000Z");
    const result = groupSlotsForDisplay([elevenAm]);
    expect(result.afternoon).toEqual([elevenAm]);
    expect(result.evening).toEqual([]);
  });
});

describe("formatSwimmerListShort", () => {
  it("returns an empty string for no names (caller decides the fallback)", () => {
    expect(formatSwimmerListShort([])).toBe("");
  });

  it("returns the single name for one swimmer", () => {
    expect(formatSwimmerListShort(["Timmy"])).toBe("Timmy");
  });

  it("joins two names with ' and '", () => {
    expect(formatSwimmerListShort(["Timmy", "Lily"])).toBe("Timmy and Lily");
  });

  it("uses an Oxford-comma list for three names", () => {
    expect(formatSwimmerListShort(["Timmy", "Lily", "Ava"])).toBe(
      "Timmy, Lily, and Ava",
    );
  });

  it("uses an Oxford-comma list for four names", () => {
    expect(formatSwimmerListShort(["Timmy", "Lily", "Ava", "Jo"])).toBe(
      "Timmy, Lily, Ava, and Jo",
    );
  });
});
