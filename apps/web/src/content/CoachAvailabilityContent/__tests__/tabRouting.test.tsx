import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const { searchParamsRef } = vi.hoisted(() => ({
  searchParamsRef: { current: new URLSearchParams() },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/coach/availability",
  useSearchParams: () => searchParamsRef.current,
}));

// Stub the tab bodies — this test is about the Availability shell wiring,
// not the inner forms. The real tabs pull in server actions that would
// reach Supabase without these stubs.
vi.mock("../HoursTab", () => ({
  default: () => <div data-testid="hours-body">Hours body</div>,
}));
vi.mock("../PoolsTab", () => ({
  default: () => <div data-testid="pools-body">Pools body</div>,
}));

import CoachAvailabilityContent from "../CoachAvailabilityContent";
import type {
  AvailabilityConfig,
  AvailabilityPreviewResponse,
  SeasonWithIsCurrent,
} from "@swim-app/shared";

const TODAY = "2026-12-21";
const WEEK_START = "2026-12-21";

const baseConfig: AvailabilityConfig = {
  id: "00000000-0000-0000-0000-000000000001",
  maxDailyLessonMinutes: 240,
  bookingMinAdvanceHours: 24,
  bookingMaxAdvanceWeeks: 10,
  defaultTeachesDays: [2, 3, 4, 5],
  defaultStartTime: "16:00",
  defaultEndTime: "20:00",
  maxFamilyPoolDriveMinutes: 30,
  driveTimeBufferMinutes: 10,
};

const basePreview: AvailabilityPreviewResponse = { days: [] };

const seasons: SeasonWithIsCurrent[] = [];

function renderShell(tab: string | null = null) {
  searchParamsRef.current = new URLSearchParams(tab === null ? "" : `tab=${tab}`);
  return render(
    <CoachAvailabilityContent
      initialSeasons={seasons}
      initialOverrides={[]}
      initialBlockedTimes={[]}
      initialPreview={basePreview}
      initialWeekStart={WEEK_START}
      initialConfig={baseConfig}
      today={TODAY}
    />,
  );
}

beforeEach(() => {
  searchParamsRef.current = new URLSearchParams();
});

describe("CoachAvailabilityContent — tabs integration", () => {
  it("renders the page header and both tabs", () => {
    renderShell();
    expect(screen.getByRole("heading", { name: "Availability" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Hours" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Pools" })).toBeInTheDocument();
  });

  it("defaults to Hours when no ?tab is present", () => {
    renderShell();
    expect(screen.getByRole("tab", { name: "Hours" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("falls back to Hours for an unknown ?tab value", () => {
    renderShell("xyz");
    expect(screen.getByRole("tab", { name: "Hours" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("selects Pools when ?tab=pools", () => {
    renderShell("pools");
    expect(screen.getByRole("tab", { name: "Pools" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("Pools body is not mounted until the Pools tab is active (lazy mount)", () => {
    renderShell();
    expect(screen.queryByTestId("pools-body")).not.toBeInTheDocument();
    expect(screen.getByTestId("hours-body")).toBeInTheDocument();
  });

  it("Pools body mounts when ?tab=pools on first render", () => {
    renderShell("pools");
    expect(screen.getByTestId("pools-body")).toBeInTheDocument();
  });
});
