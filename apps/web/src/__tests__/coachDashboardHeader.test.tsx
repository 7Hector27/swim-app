import { vi, describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/dashboard",
}));

vi.mock("@swim-app/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@swim-app/shared")>();
  return { ...actual, todayLA: vi.fn().mockReturnValue("2026-06-01") };
});

vi.mock("@/lib/api/lessons", () => ({
  fetchCoachSchedule: vi.fn().mockResolvedValue({ ok: true, data: [] }),
  coachGetPendingLessons: vi.fn().mockResolvedValue({ ok: true, data: [] }),
  fetchCoachWeekSchedule: vi.fn().mockResolvedValue({ ok: true, data: { days: [] } }),
}));

vi.mock("@/lib/api/coachSwimmers", () => ({
  fetchCoachSwimmers: vi.fn().mockResolvedValue({ ok: true, data: [] }),
}));

vi.mock("@/lib/api/coachHouseholds", () => ({
  fetchCoachPendingHomePools: vi
    .fn()
    .mockResolvedValue({ ok: true, data: { items: [] } }),
}));

vi.mock("@/lib/api/coachEvaluationsToFinish", () => ({
  fetchCoachEvaluationsToFinish: vi
    .fn()
    .mockResolvedValue({ ok: true, data: { items: [] } }),
}));

vi.mock("@/content/CoachDashboardContent/TodayCard", () => ({
  default: () => <div data-testid="today-card" />,
}));
vi.mock("@/content/CoachDashboardContent/ThisWeekCard", () => ({
  default: () => <div data-testid="this-week-card" />,
}));
vi.mock("@/content/CoachDashboardContent/FindSwimmerCard", () => ({
  default: () => <div data-testid="find-swimmer-card" />,
}));
vi.mock("@/content/CoachDashboardContent/WaitingOnYouCard", () => ({
  default: () => <div data-testid="waiting-on-you-stub" />,
}));
vi.mock("@/content/CoachDashboardContent/NextLessonCard", () => ({
  default: () => <div data-testid="next-lesson-card" />,
}));

import CoachDashboardContent from "../content/CoachDashboardContent/CoachDashboardContent";

const coachProfile = {
  email: "jason@example.test",
  fullName: "Jason Gates",
  phone: null,
  role: "coach" as const,
};

describe("CoachDashboardContent — hero", () => {
  async function renderDashboard() {
    render(
      await CoachDashboardContent({
        accessToken: "test-token",
        profile: coachProfile,
      }),
    );
  }

  it("renders a greeting addressed to the coach's first name", async () => {
    await renderDashboard();
    // Any of morning / afternoon / evening depending on the host's
    // local clock; we don't pin the time, just the name.
    expect(screen.getByRole("heading", { level: 1, name: /Jason\./ })).toBeInTheDocument();
  });

  it("drops the name when the profile has no fullName", async () => {
    render(
      await CoachDashboardContent({
        accessToken: "test-token",
        profile: { ...coachProfile, fullName: null },
      }),
    );
    // "Good <period>, <first>." becomes "Good <period>." — no comma.
    expect(
      screen.getByRole("heading", { level: 1 }).textContent,
    ).toMatch(/^Good (morning|afternoon|evening)\.$/);
  });

  it("shows the all-caught-up meta line when there are no bookings and no pool requests", async () => {
    await renderDashboard();
    expect(screen.getByText(/Nothing waiting on you\./i)).toBeInTheDocument();
  });

  it("links the Full schedule hero action to /coach/schedule", async () => {
    await renderDashboard();
    const link = screen.getByRole("link", { name: "Full schedule" });
    expect(link).toHaveAttribute("href", "/coach/schedule");
  });

  it("mounts the Today card, This week card, and Find a swimmer card", async () => {
    await renderDashboard();
    expect(screen.getByTestId("today-card")).toBeInTheDocument();
    expect(screen.getByTestId("this-week-card")).toBeInTheDocument();
    expect(screen.getByTestId("find-swimmer-card")).toBeInTheDocument();
  });

  it("does not render a Log a time or Book lesson button in the hero", async () => {
    await renderDashboard();
    expect(screen.queryByText("Log a time")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Book lesson/i })).not.toBeInTheDocument();
  });
});
