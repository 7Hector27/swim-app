import { vi, describe, it, expect, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const { mockReplace, searchParamsRef } = vi.hoisted(() => ({
  mockReplace: vi.fn(),
  searchParamsRef: { current: new URLSearchParams() },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/coach/availability",
  useSearchParams: () => searchParamsRef.current,
}));

// Stub the tab bodies — this test is about the shell (URL state, aria,
// keyboard), not the inner forms. The real tabs pull in server actions
// that would reach Supabase without these stubs.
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
  mockReplace.mockClear();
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
  mockReplace.mockClear();
});

describe("CoachAvailabilityContent — tab shell", () => {
  it("renders the page header and both tabs", () => {
    renderShell();
    expect(screen.getByRole("heading", { name: "Availability" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Hours" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Pools" })).toBeInTheDocument();
  });

  it("defaults to the Hours tab when no ?tab is present", () => {
    renderShell();
    expect(screen.getByRole("tab", { name: "Hours" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: "Pools" })).toHaveAttribute(
      "aria-selected",
      "false",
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
    expect(screen.getByRole("tab", { name: "Hours" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
  });

  it("clicking Pools calls router.replace with ?tab=pools, scroll:false", () => {
    renderShell();
    fireEvent.click(screen.getByRole("tab", { name: "Pools" }));
    expect(mockReplace).toHaveBeenCalledWith("/coach/availability?tab=pools", {
      scroll: false,
    });
  });

  it("clicking Hours from Pools drops the tab param (clean URL for default)", () => {
    renderShell("pools");
    fireEvent.click(screen.getByRole("tab", { name: "Hours" }));
    expect(mockReplace).toHaveBeenCalledWith("/coach/availability", {
      scroll: false,
    });
  });

  it("the inactive tab panel has the `hidden` attribute set", () => {
    renderShell();
    const hoursPanel = document.getElementById("panel-hours");
    const poolsPanel = document.getElementById("panel-pools");
    expect(hoursPanel).not.toBeNull();
    expect(poolsPanel).not.toBeNull();
    expect(hoursPanel!.hasAttribute("hidden")).toBe(false);
    expect(poolsPanel!.hasAttribute("hidden")).toBe(true);
  });

  it("Pools tab body is not mounted until the Pools tab is selected (lazy mount)", () => {
    renderShell();
    expect(screen.queryByTestId("pools-body")).not.toBeInTheDocument();
    expect(screen.getByTestId("hours-body")).toBeInTheDocument();
  });

  it("Pools tab body mounts when ?tab=pools on first render", () => {
    renderShell("pools");
    expect(screen.getByTestId("pools-body")).toBeInTheDocument();
  });

  it("tab buttons are wired with role, aria-controls, aria-labelledby, roving tabindex", () => {
    renderShell();
    const hoursTab = screen.getByRole("tab", { name: "Hours" });
    const poolsTab = screen.getByRole("tab", { name: "Pools" });
    expect(hoursTab).toHaveAttribute("id", "tab-hours");
    expect(hoursTab).toHaveAttribute("aria-controls", "panel-hours");
    expect(hoursTab).toHaveAttribute("tabindex", "0");
    expect(poolsTab).toHaveAttribute("id", "tab-pools");
    expect(poolsTab).toHaveAttribute("aria-controls", "panel-pools");
    expect(poolsTab).toHaveAttribute("tabindex", "-1");

    const hoursPanel = document.getElementById("panel-hours")!;
    const poolsPanel = document.getElementById("panel-pools")!;
    expect(hoursPanel.getAttribute("role")).toBe("tabpanel");
    expect(hoursPanel.getAttribute("aria-labelledby")).toBe("tab-hours");
    expect(poolsPanel.getAttribute("role")).toBe("tabpanel");
    expect(poolsPanel.getAttribute("aria-labelledby")).toBe("tab-pools");
  });

  it("ArrowRight on the active tab selects the next tab", () => {
    renderShell();
    const hoursTab = screen.getByRole("tab", { name: "Hours" });
    fireEvent.keyDown(hoursTab, { key: "ArrowRight" });
    expect(mockReplace).toHaveBeenCalledWith("/coach/availability?tab=pools", {
      scroll: false,
    });
  });

  it("ArrowLeft wraps from the first tab to the last", () => {
    renderShell();
    const hoursTab = screen.getByRole("tab", { name: "Hours" });
    fireEvent.keyDown(hoursTab, { key: "ArrowLeft" });
    expect(mockReplace).toHaveBeenCalledWith("/coach/availability?tab=pools", {
      scroll: false,
    });
  });

  it("End jumps to the last tab", () => {
    renderShell();
    const hoursTab = screen.getByRole("tab", { name: "Hours" });
    fireEvent.keyDown(hoursTab, { key: "End" });
    expect(mockReplace).toHaveBeenLastCalledWith(
      "/coach/availability?tab=pools",
      { scroll: false },
    );
  });

  it("Home jumps back to the first tab", () => {
    renderShell("pools");
    const poolsTab = screen.getByRole("tab", { name: "Pools" });
    fireEvent.keyDown(poolsTab, { key: "Home" });
    expect(mockReplace).toHaveBeenLastCalledWith("/coach/availability", {
      scroll: false,
    });
  });
});
