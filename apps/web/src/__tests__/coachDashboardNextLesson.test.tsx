// The hero's Next lesson card must only offer lessons that haven't started,
// and must name the day on the LA calendar. The API sends UTC timestamps, so
// an LA evening lesson carries the next day's UTC date.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { CoachScheduleLessonItem } from "@swim-app/shared";

const { mockFetchCoachSchedule, mockFetchCoachWeekSchedule } = vi.hoisted(() => ({
  mockFetchCoachSchedule: vi.fn(),
  mockFetchCoachWeekSchedule: vi.fn(),
}));

vi.mock("@/lib/api/lessons", () => ({
  fetchCoachSchedule: mockFetchCoachSchedule,
  fetchCoachWeekSchedule: mockFetchCoachWeekSchedule,
  coachGetPendingLessons: vi.fn().mockResolvedValue({ ok: true, data: [] }),
}));
vi.mock("@/lib/api/coachSwimmers", () => ({
  fetchCoachSwimmers: vi.fn().mockResolvedValue({ ok: true, data: [] }),
}));
vi.mock("@/lib/api/coachHouseholds", () => ({
  fetchCoachPendingHomePools: vi.fn().mockResolvedValue({ ok: true, data: { items: [] } }),
}));
vi.mock("@/lib/api/coachEvaluationsToFinish", () => ({
  fetchCoachEvaluationsToFinish: vi.fn().mockResolvedValue({ ok: true, data: { items: [] } }),
}));

vi.mock("@/content/CoachDashboardContent/TodayCard", () => ({ default: () => null }));
vi.mock("@/content/CoachDashboardContent/ThisWeekCard", () => ({ default: () => null }));
vi.mock("@/content/CoachDashboardContent/FindSwimmerCard", () => ({ default: () => null }));
vi.mock("@/content/CoachDashboardContent/WaitingOnYouCard", () => ({ default: () => null }));

import CoachDashboardContent from "../content/CoachDashboardContent/CoachDashboardContent";

// Wednesday, Dec 30 2026, 5:00 PM in LA (PST).
const NOW = new Date("2026-12-31T01:00:00.000Z");

const MONDAY_MORNING = "2026-12-28T18:00:00.000Z"; // Mon 10:00 AM
const TODAY_AFTERNOON = "2026-12-30T23:00:00.000Z"; // Wed 3:00 PM, already started
const TODAY_EVENING = "2026-12-31T01:30:00.000Z"; // Wed 5:30 PM, Thursday in UTC
const TOMORROW_EVENING = "2027-01-01T01:30:00.000Z"; // Thu 5:30 PM, Friday in UTC
const FRIDAY_EVENING = "2027-01-02T01:30:00.000Z"; // Fri 5:30 PM, Saturday in UTC

function makeItem(
  startsAt: string,
  status: CoachScheduleLessonItem["lesson"]["status"] = "approved",
): CoachScheduleLessonItem {
  return {
    type: "lesson",
    lesson: {
      id: "11111111-1111-4111-8111-111111111111",
      householdId: null,
      locationId: null,
      startsAt,
      durationMinutes: 30,
      type: "private",
      status,
      swimmers: [],
      expiresAt: null,
      approvedAt: null,
      declinedAt: null,
      declineReason: null,
      movedAt: null,
    } as unknown as CoachScheduleLessonItem["lesson"],
    locationName: "Test Pool",
    isHomePool: false,
    locationAddress: null,
    locationCity: null,
    locationState: null,
    locationZip: null,
    householdId: null,
  };
}

async function renderDashboard(
  todayItems: CoachScheduleLessonItem[],
  weekItems: CoachScheduleLessonItem[],
) {
  mockFetchCoachSchedule.mockResolvedValue({ ok: true, data: todayItems });
  mockFetchCoachWeekSchedule.mockResolvedValue({
    ok: true,
    data: { days: [{ date: "2026-12-28", items: weekItems, teachingWindows: [] }] },
  });
  render(
    await CoachDashboardContent({
      accessToken: "token",
      profile: { email: "coach@example.test", fullName: "Jason", phone: null, role: "coach" },
    }),
  );
}

describe("CoachDashboardContent: next lesson card", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("skips a lesson from earlier this week and shows the upcoming one", async () => {
    await renderDashboard([], [makeItem(MONDAY_MORNING), makeItem(FRIDAY_EVENING)]);
    expect(screen.getByText("Fri at 5:30 PM")).toBeInTheDocument();
    expect(screen.queryByText(/Mon at/)).not.toBeInTheDocument();
    expect(screen.queryByText("starting now")).not.toBeInTheDocument();
  });

  it("hides the card when every lesson this week has already started", async () => {
    await renderDashboard(
      [makeItem(TODAY_AFTERNOON)],
      [makeItem(MONDAY_MORNING), makeItem(TODAY_AFTERNOON)],
    );
    expect(screen.queryByText("Next lesson")).not.toBeInTheDocument();
  });

  it("shows only the time for a lesson later this evening", async () => {
    await renderDashboard([makeItem(TODAY_EVENING)], [makeItem(TODAY_EVENING)]);
    expect(screen.getByText("5:30 PM")).toBeInTheDocument();
    expect(screen.getByText("starts in 30 min")).toBeInTheDocument();
  });

  it("says Tomorrow for an evening lesson tomorrow", async () => {
    await renderDashboard([], [makeItem(TOMORROW_EVENING)]);
    expect(screen.getByText("Tomorrow at 5:30 PM")).toBeInTheDocument();
  });

  it("ignores lessons that aren't approved", async () => {
    await renderDashboard([makeItem(TODAY_EVENING, "canceled")], [makeItem(FRIDAY_EVENING)]);
    expect(screen.getByText("Fri at 5:30 PM")).toBeInTheDocument();
  });

  it("still shows today's lesson when the week failed to load", async () => {
    mockFetchCoachSchedule.mockResolvedValue({ ok: true, data: [makeItem(TODAY_EVENING)] });
    mockFetchCoachWeekSchedule.mockResolvedValue({ ok: false, reason: "server" });
    render(
      await CoachDashboardContent({
        accessToken: "token",
        profile: { email: "coach@example.test", fullName: "Jason", phone: null, role: "coach" },
      }),
    );
    expect(screen.getByText("5:30 PM")).toBeInTheDocument();
  });
});
