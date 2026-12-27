import { describe, it, expect } from "vitest";

import {
  buildMapHref,
  formatCountdown,
  heroStatusPresentation,
  swimmerRowInfo,
} from "../content/LessonDetailContent/helpers";
import type { LessonLocation } from "@swim-app/shared";

describe("formatCountdown", () => {
  // All comparisons are LA-local calendar day diffs so DST transitions
  // and UTC-offset boundaries don't bleed across midnight.
  const nowIso = "2025-01-15T20:00:00.000Z"; // noon in LA on 2025-01-15

  it("returns TODAY on the same LA day", () => {
    expect(formatCountdown("2025-01-15T22:00:00.000Z", nowIso)).toBe("TODAY");
  });

  it("returns TOMORROW on the next LA day", () => {
    expect(formatCountdown("2025-01-16T22:00:00.000Z", nowIso)).toBe("TOMORROW");
  });

  it("returns IN N DAYS for future lessons", () => {
    expect(formatCountdown("2025-01-20T22:00:00.000Z", nowIso)).toBe("IN 5 DAYS");
  });

  it("returns 1 DAY AGO for yesterday", () => {
    expect(formatCountdown("2025-01-14T22:00:00.000Z", nowIso)).toBe("1 DAY AGO");
  });

  it("returns N DAYS AGO for older past lessons", () => {
    expect(formatCountdown("2025-01-11T22:00:00.000Z", nowIso)).toBe("4 DAYS AGO");
  });

  it("uses LA midnight boundaries (UTC early-morning stays on same LA day)", () => {
    // 2025-01-16T04:00:00Z = 2025-01-15 20:00 LA (same LA day as noon LA on 2025-01-15)
    expect(formatCountdown("2025-01-16T04:00:00.000Z", nowIso)).toBe("TODAY");
  });
});

describe("heroStatusPresentation", () => {
  it("maps each lesson status to a tone + icon + label", () => {
    expect(heroStatusPresentation("approved").label).toBe("Confirmed");
    expect(heroStatusPresentation("approved").tone).toBe("success");
    expect(heroStatusPresentation("pending").label).toBe("Waiting for Coach Jason");
    expect(heroStatusPresentation("pending").tone).toBe("warning");
    expect(heroStatusPresentation("completed").label).toBe("Completed");
    expect(heroStatusPresentation("completed").tone).toBe("muted");
    expect(heroStatusPresentation("canceled").label).toBe("Canceled");
    expect(heroStatusPresentation("canceled").tone).toBe("muted");
    expect(heroStatusPresentation("declined").label).toBe("Declined");
    expect(heroStatusPresentation("declined").tone).toBe("danger");
    expect(heroStatusPresentation("no_show").label).toBe("Missed");
    expect(heroStatusPresentation("no_show").tone).toBe("danger");
    expect(heroStatusPresentation("expired").label).toBe("Expired");
    expect(heroStatusPresentation("expired").tone).toBe("muted");
  });
});

describe("swimmerRowInfo", () => {
  const household = [
    { id: "a", ageYears: 7 },
    { id: "b", ageYears: 9 },
  ];

  it("returns the index and age for a swimmer in the household", () => {
    expect(swimmerRowInfo("b", household)).toEqual({ colorIndex: 1, age: 9 });
  });

  it("falls back to colorIndex 0 and null age for swimmers missing from the list", () => {
    expect(swimmerRowInfo("c", household)).toEqual({ colorIndex: 0, age: null });
  });

  it("returns null age when ageYears is null even for a matched swimmer", () => {
    expect(swimmerRowInfo("a", [{ id: "a", ageYears: null }])).toEqual({
      colorIndex: 0,
      age: null,
    });
  });
});

describe("buildMapHref", () => {
  const location: LessonLocation = {
    id: "00000000-0000-0000-0000-000000000000",
    name: "Egret Park",
    address: "123 Palm Street",
    city: "Palos Verdes",
    state: "CA",
    zip: "90274",
    isHomePool: true,
    isActive: true,
    priority: 1,
    isDefaultHomePool: false,
    approvalStatus: "approved",
    approvalReason: null,
    driveTimeFailedAt: null,
  };

  it("returns a Google Maps URL for the full address", () => {
    expect(buildMapHref(location, "Egret Park")).toBe(
      "https://www.google.com/maps/search/?api=1&query=123%20Palm%20Street%2C%20Palos%20Verdes%2C%20CA%2090274",
    );
  });

  it("returns null when the pool is a scrubbed stub (empty address)", () => {
    expect(buildMapHref({ ...location, address: "" }, "Egret Park")).toBeNull();
  });

  it("falls back to the pool name when no location record is found", () => {
    expect(buildMapHref(null, "Egret Park")).toBe(
      "https://www.google.com/maps/search/?api=1&query=Egret%20Park",
    );
  });
});
