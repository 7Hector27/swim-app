// The coach dashboard never throws on a data load. A roster outage or
// a schedule outage must not hide the other cards — each surface
// renders its own InlineError when its fetch failed.

import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/dashboard",
}));

vi.mock("@swim-app/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@swim-app/shared")>();
  return { ...actual, todayLA: vi.fn().mockReturnValue("2026-06-01") };
});

const {
  mockFetchCoachSwimmers,
  mockFetchCoachSchedule,
  mockFetchCoachWeekSchedule,
  mockCoachGetPendingLessons,
  mockFetchCoachPendingHomePools,
  mockFetchCoachEvaluationsToFinish,
} = vi.hoisted(() => ({
  mockFetchCoachSwimmers: vi.fn(),
  mockFetchCoachSchedule: vi.fn(),
  mockFetchCoachWeekSchedule: vi.fn(),
  mockCoachGetPendingLessons: vi.fn(),
  mockFetchCoachPendingHomePools: vi.fn(),
  mockFetchCoachEvaluationsToFinish: vi.fn(),
}));

vi.mock("@/lib/api/lessons", () => ({
  fetchCoachSchedule: mockFetchCoachSchedule,
  coachGetPendingLessons: mockCoachGetPendingLessons,
  fetchCoachWeekSchedule: mockFetchCoachWeekSchedule,
}));
vi.mock("@/lib/api/coachSwimmers", () => ({
  fetchCoachSwimmers: mockFetchCoachSwimmers,
}));
vi.mock("@/lib/api/coachHouseholds", () => ({
  fetchCoachPendingHomePools: mockFetchCoachPendingHomePools,
}));
vi.mock("@/lib/api/coachEvaluationsToFinish", () => ({
  fetchCoachEvaluationsToFinish: mockFetchCoachEvaluationsToFinish,
}));

vi.mock("@/content/CoachDashboardContent/NextLessonCard", () => ({
  default: () => <div data-testid="next-lesson-card" />,
}));

import CoachDashboardContent from "../content/CoachDashboardContent/CoachDashboardContent";

beforeEach(() => {
  mockFetchCoachSwimmers.mockReset();
  mockFetchCoachSchedule.mockReset();
  mockFetchCoachWeekSchedule.mockReset();
  mockCoachGetPendingLessons.mockReset();
  mockFetchCoachPendingHomePools.mockReset();
  mockFetchCoachEvaluationsToFinish.mockReset();

  // Healthy defaults; individual tests override via mockResolvedValueOnce.
  mockFetchCoachSwimmers.mockResolvedValue({ ok: true, data: [] });
  mockFetchCoachSchedule.mockResolvedValue({ ok: true, data: [] });
  mockFetchCoachWeekSchedule.mockResolvedValue({ ok: true, data: { days: [] } });
  mockCoachGetPendingLessons.mockResolvedValue({ ok: true, data: [] });
  mockFetchCoachPendingHomePools.mockResolvedValue({ ok: true, data: { items: [] } });
  mockFetchCoachEvaluationsToFinish.mockResolvedValue({ ok: true, data: { items: [] } });
});

async function renderDashboard() {
  const node = await CoachDashboardContent({
    accessToken: "token",
    profile: {
      email: "jason@example.test",
      fullName: "Jason Gates",
      phone: null,
      role: "coach",
    },
  });
  render(node as React.ReactElement);
}

describe("CoachDashboardContent — hub never throws on data failures", () => {
  it("renders the Today and ThisWeek cards when the roster failed to load", async () => {
    mockFetchCoachSwimmers.mockResolvedValueOnce({ ok: false, reason: "server" });

    await renderDashboard();

    expect(screen.getByTestId("today-card")).toBeInTheDocument();
    expect(screen.getByTestId("this-week-card")).toBeInTheDocument();
    // Find-a-swimmer surfaces its own inline error.
    expect(screen.getByTestId("find-swimmer-card")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/couldn't load the roster/i);
  });

  it("shows the booking-requests inline error when pending lessons failed to load", async () => {
    mockCoachGetPendingLessons.mockResolvedValueOnce({ ok: false, reason: "server" });

    await renderDashboard();

    expect(
      screen.getByTestId("waiting-on-you-bookings-error"),
    ).toBeInTheDocument();
    // Other surfaces still mount.
    expect(screen.getByTestId("today-card")).toBeInTheDocument();
  });

  it("shows the pool-requests inline error when pending pools failed to load", async () => {
    mockFetchCoachPendingHomePools.mockResolvedValueOnce({ ok: false, reason: "server" });

    await renderDashboard();

    expect(
      screen.getByTestId("waiting-on-you-pools-error"),
    ).toBeInTheDocument();
  });

  it("hides the Waiting on you card entirely when every fetch is empty", async () => {
    // The hero's "Nothing waiting on you" line covers the empty state,
    // so the card hides. A failure path still renders the card (see
    // the two preceding tests) so the inline errors can be seen.
    await renderDashboard();

    expect(screen.queryByTestId("waiting-on-you")).not.toBeInTheDocument();
    expect(
      screen.queryByText(/No booking requests, pool requests or evaluations waiting\./i),
    ).not.toBeInTheDocument();
    // Hero line still surfaces the empty state.
    expect(screen.getByText(/Nothing waiting on you\./i)).toBeInTheDocument();
  });
});
