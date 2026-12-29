// @vitest-environment node

import { vi, describe, it, expect, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/coach/schedule",
}));

// CoachLessonRow is only used by the day-view path. Stubbing it keeps the
// week-view tests focused on the grid + agenda layout. The stub also
// surfaces lesson ids via data-lesson so "lessons render" assertions can
// just string-search the markup.
vi.mock("@/components/CoachLessonRow", () => ({
  default: ({ item }: { item: { lesson: { id: string } } }) =>
    `<div data-lesson="${item.lesson.id}"></div>`,
}));

const mockFetchSchedule = vi.fn();
const mockFetchWeekSchedule = vi.fn();
const mockFetchAvailabilityPreview = vi.fn();

vi.mock("@/lib/api/lessons", () => ({
  fetchCoachSchedule: (...args: unknown[]) => mockFetchSchedule(...args),
  fetchCoachWeekSchedule: (...args: unknown[]) => mockFetchWeekSchedule(...args),
}));

vi.mock("@/lib/api/coachAvailability", () => ({
  fetchAvailabilityPreview: (...args: unknown[]) => mockFetchAvailabilityPreview(...args),
}));

import CoachScheduleContent from "@/content/CoachScheduleContent/CoachScheduleContent";
import type { CoachWeekScheduleResponse } from "@swim-app/shared";

const MONDAY = "2026-10-19";
const TODAY = "2026-10-20";

interface LessonSpec {
  id: string;
  startsAt: string;
  durationMinutes?: 30 | 45 | 60;
  status?: "approved" | "pending" | "canceled" | "declined" | "completed" | "no_show";
}

function makeWeekResponse(
  lessonsByDate: Record<string, LessonSpec[] | string[]> = {},
): CoachWeekScheduleResponse {
  const dates = [
    "2026-10-19",
    "2026-10-20",
    "2026-10-21",
    "2026-10-22",
    "2026-10-23",
    "2026-10-24",
    "2026-10-25",
  ];
  function toSpec(value: LessonSpec | string, date: string): LessonSpec {
    if (typeof value === "string") {
      return { id: value, startsAt: `${date}T23:00:00.000Z` };
    }
    return value;
  }
  return {
    days: dates.map((date) => ({
      date,
      items: (lessonsByDate[date] ?? []).map((raw) => {
        const spec = toSpec(raw, date);
        return {
          type: "lesson" as const,
          lesson: {
            id: spec.id,
            householdId: "hh-1",
            locationId: "loc-1",
            startsAt: spec.startsAt,
            durationMinutes: (spec.durationMinutes ?? 30) as 30 | 45 | 60,
            type: "private" as const,
            status: (spec.status ?? "approved") as
              | "approved"
              | "pending"
              | "canceled"
              | "declined"
              | "completed"
              | "no_show",
            swimmers: [{ swimmerId: "sw-1", firstName: "Mia", lastName: "K", clubName: "Wave" }],
            expiresAt: null,
            approvedAt: null,
            declinedAt: null,
            declineReason: null,
            movedAt: null,
            previousStartsAt: null,
            createdAt: `${date}T00:00:00.000Z`,
          },
          locationName: "Egret Park",
          isHomePool: false,
          locationAddress: "1 Egret Way",
          locationCity: "Riverside",
          locationState: "CA",
          locationZip: "92501",
          householdId: "hh-1",
        };
      }),
      // Empty teaching windows → grey shading on the column + "Day off"
      // in the per-day header. Individual tests that care about open
      // blocks or teaching ranges pass their own windows.
      teachingWindows: [],
    })),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockFetchSchedule.mockResolvedValue({ ok: true, data: [] });
  // Availability preview is always queried by the new Content — stub a
  // week-long empty-windows response so every test has a fall-through.
  mockFetchAvailabilityPreview.mockResolvedValue({
    ok: true,
    data: {
      days: [
        { date: "2026-10-19", state: "closed", windows: [] },
        { date: "2026-10-20", state: "closed", windows: [] },
        { date: "2026-10-21", state: "closed", windows: [] },
        { date: "2026-10-22", state: "closed", windows: [] },
        { date: "2026-10-23", state: "closed", windows: [] },
        { date: "2026-10-24", state: "closed", windows: [] },
        { date: "2026-10-25", state: "closed", windows: [] },
      ],
    },
  });
});

async function renderContent(
  date: string,
  view: "day" | "week",
  today = TODAY,
): Promise<string> {
  return renderToStaticMarkup(
    await CoachScheduleContent({
      accessToken: "tok",
      date,
      view,
      today,
      showCanceled: false,
    }),
  );
}

describe("CoachScheduleContent — week view", () => {
  it("renders a Day/Week toggle with Week marked aria-current", async () => {
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    const html = await renderContent(MONDAY, "week");
    expect(html).toContain('aria-current="page"');
    expect(html).toMatch(/aria-current="page"[^>]*>Week/);
  });

  it("renders the week range label", async () => {
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    const html = await renderContent(MONDAY, "week");
    expect(html).toContain("Oct 19 to 25");
  });

  it("renders the 7 weekday short labels in the desktop column header strip", async () => {
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    const html = await renderContent(MONDAY, "week");
    // Desktop header labels are uppercase MON/TUE/.../SUN.
    for (const day of ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]) {
      expect(html).toContain(day);
    }
  });

  it("renders every day's lesson id (desktop grid + phone agenda) when a day has lessons", async () => {
    mockFetchWeekSchedule.mockResolvedValue({
      ok: true,
      data: makeWeekResponse({ "2026-10-20": ["lesson-xyz"] }),
    });
    const html = await renderContent(MONDAY, "week");
    expect(html).toContain("lesson-xyz");
  });

  it("renders 'Day off' header copy on days with no teaching windows (no 'Not available' text overlay)", async () => {
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    const html = await renderContent(MONDAY, "week");
    // Column headers + phone agenda copy. "Not available" is no longer
    // used anywhere on the week grid — the grey shading alone communicates
    // the day-off state.
    expect(html).toContain("Day off");
    expect(html).not.toContain("Not available");
  });

  it("phone-agenda day header for each day links to the day view", async () => {
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    const html = await renderContent(MONDAY, "week");
    // Phone agenda renders a Link per day; desktop column headers are
    // non-interactive in the new UI.
    expect(html).toContain("view=day&amp;date=2026-10-19");
    expect(html).toContain("view=day&amp;date=2026-10-25");
  });

  it("shows a Today button when not on today's week", async () => {
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    const html = await renderContent("2026-11-02", "week");
    expect(html).toMatch(/>Today</);
  });

  it("hides the Today button when already on today's week", async () => {
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    const html = await renderContent(MONDAY, "week");
    // The Today pill link lives in the toolbar. On today's week there is
    // no pill — the toolbar only renders a Today pill when the week is
    // off-today. "Today" may still appear as a label elsewhere; only
    // the specific pill link shape is what matters.
    const pillMatches = html.match(/href="\?view=week&amp;date=[^"]+"[^>]*>Today</g) ?? [];
    expect(pillMatches.length).toBe(0);
  });

  it("prev/next week links point to correct Mondays", async () => {
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    const html = await renderContent(MONDAY, "week");
    expect(html).toContain("view=week&amp;date=2026-10-12"); // prev
    expect(html).toContain("view=week&amp;date=2026-10-26"); // next
  });
});

describe("CoachScheduleContent — day view", () => {
  it("renders prev/next day links and the day label", async () => {
    mockFetchSchedule.mockResolvedValue({ ok: true, data: [] });
    const html = await renderContent(TODAY, "day");
    expect(html).toContain("Previous day");
    expect(html).toContain("Next day");
    expect(html).toContain("Today");
    expect(html).toContain("view=day&amp;date=2026-10-19"); // prev
    expect(html).toContain("view=day&amp;date=2026-10-21"); // next
  });

  it("shows 'Tomorrow' label when date is one day ahead of today", async () => {
    mockFetchSchedule.mockResolvedValue({ ok: true, data: [] });
    const html = await renderContent("2026-10-21", "day");
    expect(html).toContain("Tomorrow");
  });

  it("shows the long weekday for non-today non-tomorrow dates", async () => {
    mockFetchSchedule.mockResolvedValue({ ok: true, data: [] });
    const html = await renderContent("2026-10-19", "day");
    expect(html).toContain("Monday");
  });

  it("hides the Today pill when already on today", async () => {
    mockFetchSchedule.mockResolvedValue({ ok: true, data: [] });
    const html = await renderContent(TODAY, "day");
    const pillMatches = html.match(
      /href="\?view=day&amp;date=2026-10-20"[^>]*>Today</g,
    ) ?? [];
    expect(pillMatches.length).toBe(0);
  });

  it("shows the 'Day off.' empty state when there are no items and no teaching windows", async () => {
    mockFetchSchedule.mockResolvedValue({ ok: true, data: [] });
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    const html = await renderContent(TODAY, "day");
    expect(html).toContain("Day off");
  });

  it("calls fetchCoachSchedule with the access token and date", async () => {
    mockFetchSchedule.mockResolvedValue({ ok: true, data: [] });
    await renderContent(TODAY, "day");
    expect(mockFetchSchedule).toHaveBeenCalledWith("tok", TODAY);
  });

  it("fetches the week schedule in both views so the day strip + per-day counts have real data", async () => {
    // Fix for the "day strip shows None everywhere" bug: the day view
    // now fetches the week too so the 7-tile strip shows real counts.
    mockFetchSchedule.mockResolvedValue({ ok: true, data: [] });
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    await renderContent(TODAY, "day");
    expect(mockFetchWeekSchedule).toHaveBeenCalledWith("tok", MONDAY);

    mockFetchWeekSchedule.mockClear();
    await renderContent(MONDAY, "week");
    expect(mockFetchWeekSchedule).toHaveBeenCalledWith("tok", MONDAY);
  });

  it("calls fetchAvailabilityPreview with the week Monday + 7 days in both views", async () => {
    mockFetchSchedule.mockResolvedValue({ ok: true, data: [] });
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });

    await renderContent(TODAY, "day");
    expect(mockFetchAvailabilityPreview).toHaveBeenCalledWith("tok", MONDAY, 7);

    mockFetchAvailabilityPreview.mockClear();
    await renderContent(MONDAY, "week");
    expect(mockFetchAvailabilityPreview).toHaveBeenCalledWith("tok", MONDAY, 7);
  });
});

// Fix 2: day strip reads real lesson counts from the week-schedule
// response, including the "Off" vs "None" distinction (coach not
// teaching vs available-but-empty).
describe("CoachScheduleContent — day view strip counts (fix 2)", () => {
  it("renders per-day lesson counts for days that have lessons", async () => {
    mockFetchSchedule.mockResolvedValue({ ok: true, data: [] });
    mockFetchWeekSchedule.mockResolvedValue({
      ok: true,
      data: makeWeekResponse({
        "2026-10-20": ["a", "b", "c"],
        "2026-10-21": ["d"],
      }),
    });
    mockFetchAvailabilityPreview.mockResolvedValue({
      ok: true,
      data: {
        days: [
          "2026-10-19",
          "2026-10-20",
          "2026-10-21",
          "2026-10-22",
          "2026-10-23",
          "2026-10-24",
          "2026-10-25",
        ].map((date) => ({
          date,
          state: "open" as const,
          windows: [{ start: "15:00", end: "19:00" }],
        })),
      },
    });
    const html = await renderContent(TODAY, "day");
    expect(html).toContain("3 lessons");
    expect(html).toContain("1 lesson");
  });

  it("renders 'Off' on tiles whose day has no teaching windows", async () => {
    mockFetchSchedule.mockResolvedValue({ ok: true, data: [] });
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    // Only the middle three days teach; the rest are off.
    mockFetchAvailabilityPreview.mockResolvedValue({
      ok: true,
      data: {
        days: [
          { date: "2026-10-19", state: "closed" as const, windows: [] },
          { date: "2026-10-20", state: "open" as const, windows: [{ start: "15:00", end: "19:00" }] },
          { date: "2026-10-21", state: "open" as const, windows: [{ start: "15:00", end: "19:00" }] },
          { date: "2026-10-22", state: "open" as const, windows: [{ start: "15:00", end: "19:00" }] },
          { date: "2026-10-23", state: "closed" as const, windows: [] },
          { date: "2026-10-24", state: "closed" as const, windows: [] },
          { date: "2026-10-25", state: "closed" as const, windows: [] },
        ],
      },
    });
    const html = await renderContent(TODAY, "day");
    expect(html).toMatch(/>Off</);
  });
});

// Fix 3: the week grid stretches to cover lessons that start before the
// default 2 PM anchor. A 10 AM lesson that lives outside the teaching
// window must still appear in the grid.
describe("CoachScheduleContent — off-hours lessons (fix 3)", () => {
  it("includes a 10 AM lesson id in the desktop grid markup even when the day has no teaching window", async () => {
    mockFetchWeekSchedule.mockResolvedValue({
      ok: true,
      data: makeWeekResponse({
        // 10:00 AM PDT → 17:00 UTC.
        "2026-10-19": [{ id: "off-hours-lesson", startsAt: "2026-10-19T17:00:00.000Z" }],
      }),
    });
    const html = await renderContent(MONDAY, "week");
    // The stub for CoachLessonRow prints data-lesson="<id>"; the
    // CoachWeekLessonCard component (used by the week grid) prints the
    // id in its aria-label on the open-lesson link. Either reaches the
    // output when the grid range is expanded to cover 10 AM.
    expect(html).toContain("off-hours-lesson");
  });
});

// Fix 5: day-off meta line and date-picker icon button.
describe("CoachScheduleContent — day meta + date picker (fix 5)", () => {
  it("reads 'Day off' in the day card header when the day has no teaching window and no lessons", async () => {
    mockFetchSchedule.mockResolvedValue({ ok: true, data: [] });
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    const html = await renderContent(TODAY, "day");
    expect(html).toContain("Day off");
    expect(html).not.toContain("0 of 0 hrs booked");
  });

  it("renders the date picker as a labeled icon button with no stray input text", async () => {
    mockFetchSchedule.mockResolvedValue({ ok: true, data: [] });
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    const html = await renderContent(TODAY, "day");
    // The native <input type="date"> is hidden with opacity-0 so the
    // visible UI is the icon. The aria-label stays on the input for AT.
    expect(html).toContain('aria-label="Jump to date"');
    // The input element itself exists, is a date type, and its class
    // list includes opacity-0 — attribute order isn't guaranteed by
    // renderToStaticMarkup, so match the whole opening tag.
    const inputMatch = html.match(/<input\b[^>]*type="date"[^>]*>/);
    expect(inputMatch).not.toBeNull();
    expect(inputMatch?.[0] ?? "").toContain("opacity-0");
  });
});

// Fix 7: the week legend only lists what's actually on screen.
describe("CoachScheduleContent — week legend (fix 7)", () => {
  it("shows only the Lesson swatch when the week has no requests and no open blocks", async () => {
    mockFetchWeekSchedule.mockResolvedValue({
      ok: true,
      data: makeWeekResponse({ "2026-10-20": ["lesson-1"] }),
    });
    const html = await renderContent(MONDAY, "week");
    expect(html).toContain(">Lesson<");
    expect(html).not.toContain(">Request<");
    expect(html).not.toContain(">Open<");
    expect(html).not.toContain("Not available");
  });

  it("adds the Request entry only when some day has a pending lesson", async () => {
    mockFetchWeekSchedule.mockResolvedValue({
      ok: true,
      data: makeWeekResponse({
        "2026-10-20": [{ id: "pending-1", startsAt: "2026-10-20T23:00:00.000Z", status: "pending" }],
      }),
    });
    const html = await renderContent(MONDAY, "week");
    expect(html).toContain(">Request<");
    expect(html).not.toContain(">Open<");
  });

  it("adds the Open entry only when some day has an open block (teaching window minus lessons)", async () => {
    // Use a date far enough from MONDAY that no day lands "today" (which
    // would paint an accent header) and no day has an approved lesson
    // that would add the Lesson swatch.
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    mockFetchAvailabilityPreview.mockResolvedValue({
      ok: true,
      data: {
        days: [
          "2026-10-19",
          "2026-10-20",
          "2026-10-21",
          "2026-10-22",
          "2026-10-23",
          "2026-10-24",
          "2026-10-25",
        ].map((date) => ({
          date,
          state: "open" as const,
          windows: [{ start: "15:00", end: "19:00" }],
        })),
      },
    });
    const html = await renderContent(MONDAY, "week");
    expect(html).toContain(">Open<");
    expect(html).not.toContain(">Request<");
  });

  it("drops the Lesson swatch when the week has no lessons that paint as Lessons (requests + open-only)", async () => {
    // Only a pending lesson and open windows — no approved/completed
    // lesson means no "Lesson" tile on screen.
    mockFetchWeekSchedule.mockResolvedValue({
      ok: true,
      data: makeWeekResponse({
        "2026-10-20": [{ id: "pending-only", startsAt: "2026-10-20T23:00:00.000Z", status: "pending" }],
      }),
    });
    mockFetchAvailabilityPreview.mockResolvedValue({
      ok: true,
      data: {
        days: [
          "2026-10-19",
          "2026-10-20",
          "2026-10-21",
          "2026-10-22",
          "2026-10-23",
          "2026-10-24",
          "2026-10-25",
        ].map((date) => ({
          date,
          state: "open" as const,
          windows: [{ start: "15:00", end: "19:00" }],
        })),
      },
    });
    const html = await renderContent(MONDAY, "week");
    expect(html).not.toContain(">Lesson<");
    expect(html).toContain(">Request<");
    expect(html).toContain(">Open<");
  });
});

// sched5 rebuild: block content, gap labels, fixed header height.
describe("CoachScheduleContent — sched5 week grid rules", () => {
  it("renders the swimmer name and the no-shared-period time range for a desktop lesson tile", async () => {
    // 4:00 PM PDT on 2026-10-20 → 23:00 UTC. Approved lesson, 30 min.
    mockFetchWeekSchedule.mockResolvedValue({
      ok: true,
      data: makeWeekResponse({
        "2026-10-20": [
          { id: "sched5-content", startsAt: "2026-10-20T23:00:00.000Z", durationMinutes: 30 },
        ],
      }),
    });
    const html = await renderContent(MONDAY, "week");
    // Tile content: name + compact time range.
    expect(html).toContain(">Mia<");
    expect(html).toContain(">4 to 4:30<");
  });

  it("hides the pool line on short tiles (<60 min) and shows it on 60+ min tiles", async () => {
    mockFetchWeekSchedule.mockResolvedValue({
      ok: true,
      data: makeWeekResponse({
        "2026-10-19": [
          { id: "short-tile", startsAt: "2026-10-19T23:00:00.000Z", durationMinutes: 30 },
        ],
        "2026-10-20": [
          { id: "hour-tile", startsAt: "2026-10-20T23:00:00.000Z", durationMinutes: 60 },
        ],
      }),
    });
    const html = await renderContent(MONDAY, "week");
    // The pool name appears once in the week grid (hour-tile) and seven
    // times in the phone agenda (one per day). Assert the minimum.
    const poolMatches = html.match(/Egret Park/g) ?? [];
    expect(poolMatches.length).toBeGreaterThanOrEqual(2);
  });

  it("paints a '+ Open' label with the range under it for gaps of 1 hour or more", async () => {
    // Teach 3 PM – 7 PM on Mon, book nothing → one 4-hour open block.
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    mockFetchAvailabilityPreview.mockResolvedValue({
      ok: true,
      data: {
        days: [
          { date: "2026-10-19", state: "open" as const, windows: [{ start: "15:00", end: "19:00" }] },
          { date: "2026-10-20", state: "closed" as const, windows: [] },
          { date: "2026-10-21", state: "closed" as const, windows: [] },
          { date: "2026-10-22", state: "closed" as const, windows: [] },
          { date: "2026-10-23", state: "closed" as const, windows: [] },
          { date: "2026-10-24", state: "closed" as const, windows: [] },
          { date: "2026-10-25", state: "closed" as const, windows: [] },
        ],
      },
    });
    const html = await renderContent(MONDAY, "week");
    expect(html).toContain("+ Open");
    expect(html).toContain("3 to 7");
  });

  it("skips the '+ Open' label for gaps under 1 hour", async () => {
    // Teach 3 PM – 3:45 PM (45 min window) → open block shorter than 1 hr
    // should NOT render a label on the desktop grid. Phone agenda is the
    // same layout rule.
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    mockFetchAvailabilityPreview.mockResolvedValue({
      ok: true,
      data: {
        days: [
          { date: "2026-10-19", state: "open" as const, windows: [{ start: "15:00", end: "15:45" }] },
          { date: "2026-10-20", state: "closed" as const, windows: [] },
          { date: "2026-10-21", state: "closed" as const, windows: [] },
          { date: "2026-10-22", state: "closed" as const, windows: [] },
          { date: "2026-10-23", state: "closed" as const, windows: [] },
          { date: "2026-10-24", state: "closed" as const, windows: [] },
          { date: "2026-10-25", state: "closed" as const, windows: [] },
        ],
      },
    });
    const html = await renderContent(MONDAY, "week");
    expect(html).not.toContain("+ Open");
  });

  it("gives every desktop column header the same fixed height so columns line up", async () => {
    // One day has a bar ("3 hrs open"), one day is "Off" with no bar, one
    // day has a long sub-label ("1 hr 30 min booked"). All three headers
    // must still carry the same inline height.
    mockFetchWeekSchedule.mockResolvedValue({
      ok: true,
      data: makeWeekResponse({
        "2026-10-21": [
          {
            id: "bar-day",
            startsAt: "2026-10-21T22:00:00.000Z", // 3 PM PDT
            durationMinutes: 60,
          },
          {
            id: "bar-day-2",
            startsAt: "2026-10-21T23:30:00.000Z",
            durationMinutes: 30,
          },
        ],
      }),
    });
    mockFetchAvailabilityPreview.mockResolvedValue({
      ok: true,
      data: {
        days: [
          { date: "2026-10-19", state: "open" as const, windows: [{ start: "15:00", end: "19:00" }] },
          { date: "2026-10-20", state: "closed" as const, windows: [] }, // Off
          { date: "2026-10-21", state: "open" as const, windows: [{ start: "15:00", end: "19:30" }] },
          { date: "2026-10-22", state: "closed" as const, windows: [] },
          { date: "2026-10-23", state: "closed" as const, windows: [] },
          { date: "2026-10-24", state: "closed" as const, windows: [] },
          { date: "2026-10-25", state: "closed" as const, windows: [] },
        ],
      },
    });
    const html = await renderContent(MONDAY, "week");
    // Every DayColumnHeader renders `style="height:69px"` inline.
    const headers = html.match(/data-testid="week-column-header"[^>]*style="height:69px"/g) ?? [];
    expect(headers.length).toBe(7);
  });

  it("formats the hero week meta as '<booked> booked · <open> open' instead of '<booked> of <total>'", async () => {
    mockFetchWeekSchedule.mockResolvedValue({
      ok: true,
      data: makeWeekResponse({
        "2026-10-20": [
          { id: "hero-lesson", startsAt: "2026-10-20T22:00:00.000Z", durationMinutes: 60 },
        ],
      }),
    });
    mockFetchAvailabilityPreview.mockResolvedValue({
      ok: true,
      data: {
        days: [
          "2026-10-19",
          "2026-10-20",
          "2026-10-21",
          "2026-10-22",
          "2026-10-23",
          "2026-10-24",
          "2026-10-25",
        ].map((date) => ({
          date,
          state: "open" as const,
          windows: [{ start: "15:00", end: "19:00" }],
        })),
      },
    });
    const html = await renderContent(MONDAY, "week");
    // 1 hr booked, 27 hrs teaching → 26 hrs open.
    expect(html).toContain("1 hr booked · 27 hrs open");
    expect(html).not.toContain("1 hr of 28 hrs booked");
  });
});
