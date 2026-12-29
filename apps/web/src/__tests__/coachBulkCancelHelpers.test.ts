import { describe, expect, it } from "vitest";
import {
  blockPhrase,
  cancelButtonLabel,
  dateError,
  formatLessonTime,
  formatWindow,
  outcomeSentences,
  previewBodyFor,
  quickRangeForDates,
  rangeForQuickRange,
  timeError,
  type CancelForm,
} from "../content/CoachBulkCancelContent/helpers";

const TODAY = "2026-12-29"; // Tuesday

const FORM: CancelForm = {
  quickRange: "tomorrow",
  startDate: "2026-12-30",
  endDate: "2026-12-30",
  locationId: "",
  timeMode: "between",
  startTime: "16:00",
  endTime: "18:00",
  message: "",
  blockRange: true,
  blockScope: "window",
};

describe("quick ranges", () => {
  it("fills today, tomorrow, and the rest of this week", () => {
    expect(rangeForQuickRange("today", TODAY)).toEqual({ startDate: TODAY, endDate: TODAY });
    expect(rangeForQuickRange("tomorrow", TODAY)).toEqual({
      startDate: "2026-12-30",
      endDate: "2026-12-30",
    });
    expect(rangeForQuickRange("week", TODAY)).toEqual({
      startDate: TODAY,
      endDate: "2027-01-03",
    });
  });

  it("recognizes a matching range and calls anything else custom", () => {
    expect(quickRangeForDates({ startDate: TODAY, endDate: TODAY }, TODAY)).toBe("today");
    expect(quickRangeForDates({ startDate: TODAY, endDate: "2027-01-03" }, TODAY)).toBe("week");
    expect(quickRangeForDates({ startDate: TODAY, endDate: "2027-01-02" }, TODAY)).toBe("custom");
  });
});

describe("validation", () => {
  it("rejects past, reversed, and over-90-day ranges", () => {
    expect(dateError({ startDate: "2026-12-28", endDate: TODAY }, TODAY)).toMatch(/today or a later/);
    expect(dateError({ startDate: "2026-12-31", endDate: TODAY }, TODAY)).toMatch(/on or after/);
    expect(dateError({ startDate: TODAY, endDate: "2027-03-28" }, TODAY)).toBeNull();
    expect(dateError({ startDate: TODAY, endDate: "2027-03-29" }, TODAY)).toMatch(/90 days/);
  });

  it("needs the end time after the start time, only for Between", () => {
    expect(timeError({ ...FORM, endTime: "16:00" })).toMatch(/after the start/);
    expect(timeError({ ...FORM, timeMode: "all_day", endTime: "16:00" })).toBeNull();
  });

  it("sends times only for Between and nothing while invalid", () => {
    expect(previewBodyFor(FORM, TODAY)).toEqual({
      startDate: "2026-12-30",
      endDate: "2026-12-30",
      startTime: "16:00",
      endTime: "18:00",
    });
    expect(previewBodyFor({ ...FORM, timeMode: "all_day", locationId: "pool" }, TODAY)).toEqual({
      startDate: "2026-12-30",
      endDate: "2026-12-30",
      locationId: "pool",
    });
    expect(previewBodyFor({ ...FORM, endTime: "15:00" }, TODAY)).toBeNull();
  });
});

describe("blockPhrase", () => {
  it("names the window or the whole day for one day", () => {
    expect(blockPhrase(FORM, TODAY, null)).toBe("4 to 6 PM on Wed, Dec 30");
    expect(blockPhrase({ ...FORM, blockScope: "whole_day" }, TODAY, null)).toBe("all of Wed, Dec 30");
    expect(blockPhrase({ ...FORM, timeMode: "all_day" }, TODAY, null)).toBe("all of Wed, Dec 30");
  });

  it("names the date range for several days", () => {
    const range = { ...FORM, startDate: "2026-12-29", endDate: "2026-12-31" };
    expect(blockPhrase(range, TODAY, null)).toBe("4 to 6 PM each day, Dec 29 to 31");
    expect(blockPhrase({ ...range, blockScope: "whole_day" }, TODAY, null)).toBe(
      "all day, Dec 29 to 31",
    );
  });

  it("names a picked pool, since only that pool is blocked", () => {
    expect(blockPhrase({ ...FORM, blockScope: "whole_day" }, TODAY, "Egret Park")).toBe(
      "all of Wed, Dec 30 at Egret Park",
    );
  });

  it("is null when blocking is off or the form is invalid", () => {
    expect(blockPhrase({ ...FORM, blockRange: false }, TODAY, null)).toBeNull();
    expect(blockPhrase({ ...FORM, endTime: "15:00" }, TODAY, null)).toBeNull();
  });
});

describe("labels", () => {
  it("formats windows and lesson times", () => {
    expect(formatWindow("16:00", "18:00")).toBe("4 to 6 PM");
    expect(formatWindow("11:30", "13:00")).toBe("11:30 AM to 1 PM");
    expect(formatWindow("00:00", "12:00")).toBe("12 AM to 12 PM");
    expect(formatLessonTime("2026-12-31T00:00:00.000Z", 30)).toBe("4:00 to 4:30 PM");
    expect(formatLessonTime("2026-12-30T19:45:00.000Z", 30)).toBe("11:45 AM to 12:15 PM");
  });

  it("states the action on the button", () => {
    expect(cancelButtonLabel(2, 1)).toBe("Cancel 2 lessons, decline 1 request");
    expect(cancelButtonLabel(1, 0)).toBe("Cancel 1 lesson");
    expect(cancelButtonLabel(0, 2)).toBe("Decline 2 requests");
    expect(cancelButtonLabel(0, 0)).toBe("Nothing to cancel");
  });

  it("only mentions the message, refunds, and block when they apply", () => {
    expect(
      outcomeSentences({
        familyCount: 3,
        hasMessage: true,
        refundCents: 12000,
        blocked: "all of Wed, Dec 30",
      }),
    ).toBe(
      "3 families get one email each, with your message. Refunds go back to their balance. All of Wed, Dec 30 gets blocked.",
    );
    expect(
      outcomeSentences({ familyCount: 1, hasMessage: false, refundCents: 0, blocked: null }),
    ).toBe("1 family gets one email.");
  });
});
