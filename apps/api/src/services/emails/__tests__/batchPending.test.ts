import { describe, expect, it } from "vitest";

import type { BatchEmailPayload } from "../batchTypes";
import { applySendTimeFilter, buildBatchSubject } from "../sender";

const NOW_MS = Date.parse("2027-01-01T00:00:00Z");
const STARTS_AT = "2027-01-08T01:00:00.000Z";

function payload(statuses: ("pending" | "approved")[]): BatchEmailPayload {
  return {
    batchId: "cccccccc-0000-0000-0000-000000000003",
    mode: "manual",
    location: {
      id: "bbbbbbbb-0000-0000-0000-000000000002",
      name: "Heritage Pool",
      address: "123 Pool Ln",
      city: "Irvine",
      state: "CA",
      zip: "92620",
      isHomePool: false,
    },
    swimmerFirstNames: ["Avery"],
    lessons: statuses.map((status, index) => ({
      lessonId: `lesson-${index}`,
      startsAtUtc: STARTS_AT,
      durationMinutes: 30,
      status,
      swimmerFirstNames: ["Avery"],
      calendarSequence: 0,
    })),
  };
}

function live(...rows: { status: string; calendarSequence: number }[]) {
  return new Map(
    rows.map((row, index) => [`lesson-${index}`, { ...row, startsAt: new Date(STARTS_AT) }]),
  );
}

const WAITING = { status: "pending", calendarSequence: 0 };
const APPROVED = { status: "approved", calendarSequence: 1 };

describe("batch email with lessons waiting for the coach", () => {
  it("still goes out when every lesson is waiting, with no calendar events", () => {
    const row = { event: "batch_booked" as const, payload: payload(["pending", "pending"]) };
    expect(applySendTimeFilter(row, live(WAITING, WAITING), NOW_MS)).toEqual({
      kept: [],
      changedLessonIds: [],
    });
    expect(buildBatchSubject("batch_booked", row.payload, 0)).toBe(
      "Request received: 2 lessons at Heritage Pool",
    );
  });

  it("sends an event only for the confirmed lesson in a mixed batch", () => {
    const row = { event: "batch_booked" as const, payload: payload(["approved", "pending"]) };
    const result = applySendTimeFilter(row, live(APPROVED, WAITING), NOW_MS);
    expect(result.kept.map((lesson) => lesson.lessonId)).toEqual(["lesson-0"]);
    expect(result.changedLessonIds).toEqual([]);
  });

  it("counts a request the coach already answered as changed", () => {
    const row = { event: "batch_booked" as const, payload: payload(["pending", "pending"]) };
    expect(applySendTimeFilter(row, live(APPROVED, WAITING), NOW_MS).changedLessonIds).toEqual([
      "lesson-0",
    ]);
  });

  it("says one lesson is booked and several are", () => {
    expect(buildBatchSubject("batch_booked", payload(["approved"]), 1)).toBe(
      "Your 1 lesson at Heritage Pool is booked",
    );
    expect(buildBatchSubject("batch_booked", payload(["approved", "approved"]), 2)).toBe(
      "Your 2 lessons at Heritage Pool are booked",
    );
  });
});
