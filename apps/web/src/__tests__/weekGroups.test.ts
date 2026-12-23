import { describe, it, expect } from "vitest";
import type { UpcomingLesson } from "@swim-app/shared";

import { lessonDateLA, groupUpcoming } from "../content/ParentLessonsContent/weekGroups";

// Fixed anchor: today's Monday is 2026-10-19 (Mon Oct 19, 2026 PDT)
const TODAY_MONDAY = "2026-10-19";

const makeLesson = (id: string, startsAt: string): UpcomingLesson => ({
  id,
  locationId: "loc-1",
  locationName: "Main Pool",
  startsAt,
  durationMinutes: 45,
  type: "private",
  status: "approved",
  swimmers: [],
  expiresAt: null,
  approvedAt: null,
  declinedAt: null,
  declineReason: null,
  movedAt: null,
  previousStartsAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  batchId: null,
  batchMode: null,
});

// ── lessonDateLA ──────────────────────────────────────────────────────────────

describe("lessonDateLA", () => {
  it("returns the LA calendar date for a UTC noon datetime", () => {
    // Oct 20 20:00 UTC = Oct 20 1:00 PM PDT
    expect(lessonDateLA("2026-10-20T20:00:00.000Z")).toBe("2026-10-20");
  });

  it("returns the previous calendar day when UTC midnight is still yesterday in LA (PDT)", () => {
    // Oct 20 06:30 UTC = Oct 19 11:30 PM PDT
    expect(lessonDateLA("2026-10-20T06:30:00.000Z")).toBe("2026-10-19");
  });

  it("returns the correct date across the month boundary", () => {
    // Oct 31 23:00 UTC = Oct 31 4:00 PM PDT
    expect(lessonDateLA("2026-10-31T23:00:00.000Z")).toBe("2026-10-31");
    // Nov 1 20:00 UTC = Nov 1 12:00 PM PST (DST ends Nov 1 at 2am PDT)
    expect(lessonDateLA("2026-11-01T20:00:00.000Z")).toBe("2026-11-01");
  });

  it("handles DST fall-back: Nov 1 at 1 AM appears twice, pick PST side", () => {
    // Nov 1 09:00 UTC = Nov 1 01:00 PST (after fall-back; UTC-8)
    expect(lessonDateLA("2026-11-01T09:00:00.000Z")).toBe("2026-11-01");
  });
});

// ── groupUpcoming ─────────────────────────────────────────────────────────────

describe("groupUpcoming", () => {
  it("places lessons in the current ISO week into thisWeek", () => {
    const lessons = [
      makeLesson("a", "2026-10-19T20:00:00.000Z"), // Mon Oct 19 1PM PDT
      makeLesson("b", "2026-10-23T20:00:00.000Z"), // Fri Oct 23
    ];
    const groups = groupUpcoming(lessons, TODAY_MONDAY);
    expect(groups.thisWeek?.lessons).toHaveLength(2);
    expect(groups.nextWeek).toBeNull();
    expect(groups.months).toHaveLength(0);
  });

  it("places Mon-of-next-week through Sun-of-next-week into nextWeek", () => {
    const lessons = [
      makeLesson("a", "2026-10-26T20:00:00.000Z"), // Mon Oct 26 — next week
      makeLesson("b", "2026-11-01T20:00:00.000Z"), // Sun Nov 1 — next week (still in next-week bucket)
    ];
    const groups = groupUpcoming(lessons, TODAY_MONDAY);
    expect(groups.thisWeek).toBeNull();
    expect(groups.nextWeek?.lessons).toHaveLength(2);
    expect(groups.months).toHaveLength(0);
  });

  it("buckets lessons two or more weeks out by calendar month", () => {
    const lessons = [
      makeLesson("a", "2026-11-02T20:00:00.000Z"), // Mon Nov 2 — November
      makeLesson("b", "2026-11-20T20:00:00.000Z"), // November
      makeLesson("c", "2026-12-05T20:00:00.000Z"), // December
    ];
    const groups = groupUpcoming(lessons, TODAY_MONDAY);
    expect(groups.thisWeek).toBeNull();
    expect(groups.nextWeek).toBeNull();
    expect(groups.months).toHaveLength(2);
    expect(groups.months[0]?.label).toBe("November");
    expect(groups.months[0]?.lessons).toHaveLength(2);
    expect(groups.months[1]?.label).toBe("December");
    expect(groups.months[1]?.lessons).toHaveLength(1);
  });

  it("appends the year to month labels in a later year", () => {
    const lessons = [
      makeLesson("a", "2027-01-05T20:00:00.000Z"), // January next year
      makeLesson("b", "2027-02-02T20:00:00.000Z"), // February next year
    ];
    const groups = groupUpcoming(lessons, TODAY_MONDAY);
    expect(groups.months.map((month) => month.label)).toEqual(["January 2027", "February 2027"]);
  });

  it("returns empty structure when no upcoming lessons exist", () => {
    const groups = groupUpcoming([], TODAY_MONDAY);
    expect(groups.thisWeek).toBeNull();
    expect(groups.nextWeek).toBeNull();
    expect(groups.months).toEqual([]);
  });

  it("preserves input order within each bucket", () => {
    const lessons = [
      makeLesson("early", "2026-10-19T17:00:00.000Z"), // 10 AM PDT
      makeLesson("late", "2026-10-19T23:00:00.000Z"), // 4 PM PDT
    ];
    const groups = groupUpcoming(lessons, TODAY_MONDAY);
    expect(groups.thisWeek?.lessons[0]?.id).toBe("early");
    expect(groups.thisWeek?.lessons[1]?.id).toBe("late");
  });

  it("splits across This week, Next week, and month buckets together", () => {
    const lessons = [
      makeLesson("a", "2026-10-21T20:00:00.000Z"), // this week
      makeLesson("b", "2026-10-28T20:00:00.000Z"), // next week
      makeLesson("c", "2026-11-04T20:00:00.000Z"), // November
      makeLesson("d", "2026-11-11T20:00:00.000Z"), // November
      makeLesson("e", "2026-12-02T20:00:00.000Z"), // December
    ];
    const groups = groupUpcoming(lessons, TODAY_MONDAY);
    expect(groups.thisWeek?.lessons).toHaveLength(1);
    expect(groups.nextWeek?.lessons).toHaveLength(1);
    expect(groups.months.map((month) => `${month.label}:${month.lessons.length}`)).toEqual([
      "November:2",
      "December:1",
    ]);
  });
});
