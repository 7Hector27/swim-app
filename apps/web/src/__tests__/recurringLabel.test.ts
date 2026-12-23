import { describe, it, expect } from "vitest";

import type { UpcomingLesson } from "@swim-app/shared";

import { recurringLabel } from "../content/ParentLessonsContent/recurrence";

function makeLesson(overrides: Partial<UpcomingLesson> & Pick<UpcomingLesson, "id" | "startsAt">): UpcomingLesson {
  return {
    locationId: "loc-A",
    locationName: "Aldo House Pool",
    durationMinutes: 30,
    type: "private",
    status: "approved",
    swimmers: [{ swimmerId: "sw-1", firstName: "Aldito", lastName: "R" }],
    expiresAt: null,
    approvedAt: null,
    declinedAt: null,
    declineReason: null,
    movedAt: null,
    previousStartsAt: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    batchId: null,
    batchMode: null,
    ...overrides,
  };
}

describe("recurringLabel", () => {
  it("returns null when the lesson is not part of a weekly batch", () => {
    const lesson = makeLesson({ id: "l1", startsAt: "2026-10-27T17:00:00-07:00" });
    expect(recurringLabel(lesson, [lesson])).toBeNull();
  });

  it("returns null for a manual-batch lesson (multi-booking, not weekly)", () => {
    const lesson = makeLesson({
      id: "l1",
      startsAt: "2026-10-27T17:00:00-07:00",
      batchId: "b1",
      batchMode: "manual",
    });
    expect(recurringLabel(lesson, [lesson])).toBeNull();
  });

  it("returns null when the weekly batch has no surviving siblings on the list", () => {
    const lesson = makeLesson({
      id: "l1",
      startsAt: "2026-10-27T17:00:00-07:00",
      batchId: "b1",
      batchMode: "weekly",
    });
    expect(recurringLabel(lesson, [lesson])).toBeNull();
  });

  it("returns 'Every <weekday>' when another weekly-batch sibling is present", () => {
    const sibling = makeLesson({
      id: "l2",
      startsAt: "2026-11-03T17:00:00-07:00",
      batchId: "b1",
      batchMode: "weekly",
    });
    const lesson = makeLesson({
      id: "l1",
      startsAt: "2026-10-27T17:00:00-07:00", // Tue in LA
      batchId: "b1",
      batchMode: "weekly",
    });
    expect(recurringLabel(lesson, [lesson, sibling])).toBe("Every Tuesday");
  });

  it("derives the weekday from the lesson's own LA weekday, not the batch rule", () => {
    const sibling = makeLesson({
      id: "l2",
      startsAt: "2026-11-06T17:00:00-07:00",
      batchId: "b1",
      batchMode: "weekly",
    });
    // Oct 30 2026 is a Friday in LA.
    const lesson = makeLesson({
      id: "l1",
      startsAt: "2026-10-30T17:00:00-07:00",
      batchId: "b1",
      batchMode: "weekly",
    });
    expect(recurringLabel(lesson, [lesson, sibling])).toBe("Every Friday");
  });
});
