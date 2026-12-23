import { describe, it, expect } from "vitest";

import type { UpcomingLesson } from "@swim-app/shared";

import { pickNextLesson, dayTagFor } from "../content/ParentLessonsContent/nextLesson";

const TODAY = "2026-10-26";
const NOW_ISO = "2026-10-26T17:00:00.000Z"; // 10:00 AM PDT on TODAY

interface MakeOpts {
  id?: string;
  startsAt: string;
  durationMinutes?: 30 | 45 | 60;
  locationId?: string;
  swimmers?: { swimmerId: string; firstName: string; lastName: string }[];
  status?: UpcomingLesson["status"];
}

function makeLesson({
  id = "l-1",
  startsAt,
  durationMinutes = 30,
  locationId = "loc-A",
  swimmers = [{ swimmerId: "sw-1", firstName: "Aldito", lastName: "R" }],
  status = "approved",
}: MakeOpts): UpcomingLesson {
  return {
    id,
    locationId,
    locationName: "Aldo House Pool",
    startsAt,
    durationMinutes,
    type: "private",
    status,
    swimmers,
    expiresAt: null,
    approvedAt: null,
    declinedAt: null,
    declineReason: null,
    movedAt: null,
    previousStartsAt: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    batchId: null,
    batchMode: null,
  };
}

// ── dayTagFor ─────────────────────────────────────────────────────────────────

describe("dayTagFor", () => {
  it("returns 'Today' when the date matches today", () => {
    expect(dayTagFor("2026-10-26", "2026-10-26")).toBe("Today");
  });
  it("returns 'Tomorrow' for the next calendar day", () => {
    expect(dayTagFor("2026-10-27", "2026-10-26")).toBe("Tomorrow");
  });
  it("returns a short weekday name for a later day", () => {
    expect(dayTagFor("2026-10-30", "2026-10-26")).toBe("Fri");
  });
});

// ── pickNextLesson ────────────────────────────────────────────────────────────

describe("pickNextLesson", () => {
  it("returns null when there are no lessons at or after now", () => {
    const lessons = [makeLesson({ startsAt: "2026-10-25T17:00:00-07:00" })]; // yesterday
    expect(pickNextLesson(lessons, NOW_ISO, TODAY)).toBeNull();
  });

  it("picks the earliest future lesson as the anchor", () => {
    const lessons = [
      makeLesson({ id: "a", startsAt: "2026-10-27T17:00:00-07:00" }), // tomorrow 5 PM
      makeLesson({ id: "b", startsAt: "2026-10-26T16:00:00-07:00" }), // today 4 PM — picked
    ];
    const result = pickNextLesson(lessons, NOW_ISO, TODAY);
    expect(result?.anchor.id).toBe("b");
    expect(result?.dayTag).toBe("Today");
  });

  it("merges zero-gap same-day same-pool same-swimmer lessons into a chain", () => {
    const base = {
      swimmers: [{ swimmerId: "sw-1", firstName: "Aldito", lastName: "R" }],
      locationId: "loc-A",
      durationMinutes: 30,
    } satisfies Partial<MakeOpts>;
    const lessons = [
      makeLesson({ ...base, id: "l1", startsAt: "2026-10-26T16:00:00-07:00" }),
      makeLesson({ ...base, id: "l2", startsAt: "2026-10-26T16:30:00-07:00" }),
      makeLesson({ ...base, id: "l3", startsAt: "2026-10-26T17:00:00-07:00" }),
    ];
    const result = pickNextLesson(lessons, NOW_ISO, TODAY);
    expect(result?.chain.map((lesson) => lesson.id)).toEqual(["l1", "l2", "l3"]);
    // Chain ends 90 min after the 4 PM anchor start → 5:30 PM PDT
    expect(result?.endsAt.toISOString()).toBe("2026-10-27T00:30:00.000Z");
  });

  it("stops chaining when there is any gap between back-to-back lessons", () => {
    const base = {
      swimmers: [{ swimmerId: "sw-1", firstName: "Aldito", lastName: "R" }],
      locationId: "loc-A",
      durationMinutes: 30,
    } satisfies Partial<MakeOpts>;
    const lessons = [
      makeLesson({ ...base, id: "l1", startsAt: "2026-10-26T16:00:00-07:00" }),
      // 5-minute gap breaks the chain
      makeLesson({ ...base, id: "l2", startsAt: "2026-10-26T16:35:00-07:00" }),
    ];
    const result = pickNextLesson(lessons, NOW_ISO, TODAY);
    expect(result?.chain.map((lesson) => lesson.id)).toEqual(["l1"]);
  });

  it("stops chaining when the next lesson is at a different pool", () => {
    const base = {
      swimmers: [{ swimmerId: "sw-1", firstName: "Aldito", lastName: "R" }],
      durationMinutes: 30,
    } satisfies Partial<MakeOpts>;
    const lessons = [
      makeLesson({ ...base, id: "l1", locationId: "loc-A", startsAt: "2026-10-26T16:00:00-07:00" }),
      makeLesson({ ...base, id: "l2", locationId: "loc-B", startsAt: "2026-10-26T16:30:00-07:00" }),
    ];
    const result = pickNextLesson(lessons, NOW_ISO, TODAY);
    expect(result?.chain.map((lesson) => lesson.id)).toEqual(["l1"]);
  });

  it("stops chaining when the swimmer set differs", () => {
    const lessons = [
      makeLesson({
        id: "l1",
        startsAt: "2026-10-26T16:00:00-07:00",
        swimmers: [{ swimmerId: "sw-1", firstName: "Aldito", lastName: "R" }],
      }),
      makeLesson({
        id: "l2",
        startsAt: "2026-10-26T16:30:00-07:00",
        swimmers: [{ swimmerId: "sw-2", firstName: "Maya", lastName: "R" }],
      }),
    ];
    const result = pickNextLesson(lessons, NOW_ISO, TODAY);
    expect(result?.chain.map((lesson) => lesson.id)).toEqual(["l1"]);
  });

  it("stops chaining across LA calendar days", () => {
    const base = {
      swimmers: [{ swimmerId: "sw-1", firstName: "Aldito", lastName: "R" }],
      locationId: "loc-A",
      durationMinutes: 30,
    } satisfies Partial<MakeOpts>;
    const lessons = [
      // Starts at 23:30 PDT Mon Oct 26, ends 00:00 Tue Oct 27 LA.
      makeLesson({ ...base, id: "l1", startsAt: "2026-10-27T06:30:00.000Z" }),
      // Starts at 00:00 Tue Oct 27 LA — different calendar day.
      makeLesson({ ...base, id: "l2", startsAt: "2026-10-27T07:00:00.000Z" }),
    ];
    const result = pickNextLesson(lessons, NOW_ISO, TODAY);
    expect(result?.chain.map((lesson) => lesson.id)).toEqual(["l1"]);
  });

  it("produces 'Tomorrow' for an anchor that falls on tomorrow in LA", () => {
    const lessons = [makeLesson({ startsAt: "2026-10-27T17:00:00-07:00" })];
    const result = pickNextLesson(lessons, NOW_ISO, TODAY);
    expect(result?.dayTag).toBe("Tomorrow");
  });
});
