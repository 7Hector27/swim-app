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

function makeWeekResponse(
  lessonsByDate: Record<string, string[]> = {},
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
  return {
    days: dates.map((date) => ({
      date,
      items: (lessonsByDate[date] ?? []).map((id) => ({
        type: "lesson" as const,
        lesson: {
          id,
          householdId: "hh-1",
          locationId: "loc-1",
          startsAt: `${date}T23:00:00.000Z`,
          durationMinutes: 30 as const,
          type: "private" as const,
          status: "approved" as const,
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
      })),
      // Empty teaching windows → "Not available" shading + agenda state.
      // Individual tests that care about open blocks pass their own
      // response with populated windows.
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

  it("shows a 'Not available' state on days with no teaching windows", async () => {
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    const html = await renderContent(MONDAY, "week");
    expect(html).toContain("Not available");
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

  it("shows the 'Not available this day.' empty state when there are no items and no teaching windows", async () => {
    mockFetchSchedule.mockResolvedValue({ ok: true, data: [] });
    const html = await renderContent(TODAY, "day");
    expect(html).toContain("Not available this day.");
  });

  it("calls fetchCoachSchedule with the access token and date", async () => {
    mockFetchSchedule.mockResolvedValue({ ok: true, data: [] });
    await renderContent(TODAY, "day");
    expect(mockFetchSchedule).toHaveBeenCalledWith("tok", TODAY);
  });

  it("calls fetchCoachWeekSchedule with the access token and monday in week view", async () => {
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    await renderContent(MONDAY, "week");
    expect(mockFetchWeekSchedule).toHaveBeenCalledWith("tok", MONDAY);
  });

  it("calls fetchAvailabilityPreview with the LA date + 1 day for day view, and with the monday + 7 days for week view", async () => {
    mockFetchSchedule.mockResolvedValue({ ok: true, data: [] });
    await renderContent(TODAY, "day");
    expect(mockFetchAvailabilityPreview).toHaveBeenCalledWith("tok", TODAY, 1);

    mockFetchAvailabilityPreview.mockClear();
    mockFetchWeekSchedule.mockResolvedValue({ ok: true, data: makeWeekResponse() });
    await renderContent(MONDAY, "week");
    expect(mockFetchAvailabilityPreview).toHaveBeenCalledWith("tok", MONDAY, 7);
  });
});
