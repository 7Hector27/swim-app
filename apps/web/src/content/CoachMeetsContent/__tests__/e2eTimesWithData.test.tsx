// Smoke test for the Times tab end-to-end: CoachMeetsContent + Tabs +
// TimesPanel with a real ok:true board response. Catches the "pills
// render but summary/section rows don't" class of regression.
import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

import type { CoachTimesBoardResponse } from "@swim-app/shared";

const { searchParamsRef } = vi.hoisted(() => ({
  searchParamsRef: { current: new URLSearchParams("tab=times") },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/coach/meets",
  useSearchParams: () => searchParamsRef.current,
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import CoachMeetsContent from "../CoachMeetsContent";

function buildBoard(): CoachTimesBoardResponse {
  return {
    filters: {
      standardSets: [
        {
          id: "00000000-0000-0000-0000-00000000aaaa",
          key: "usa-swimming",
          name: "USA Swimming",
          kind: "levels",
          isSelected: true,
        },
      ],
      leagues: [{ key: "all", label: "All swimmers", swimmerCount: 5 }],
      selectedLeague: "all",
    },
    set: {
      id: "00000000-0000-0000-0000-00000000aaaa",
      key: "usa-swimming",
      name: "USA Swimming",
      kind: "levels",
      validFrom: "2024-09-01",
      validTo: "2028-08-31",
    },
    summary: {
      newCuts: {
        cutCount: 2,
        swimmerCount: 1,
        seasonStart: "2026-09-01",
        seasonLabel: "September 2026",
      },
      withinOneSecondCount: 3,
      mostRecentMeetPbs: null,
    },
    closestToCut: [],
    agingUpSoon: [],
    recentMeets: [],
  };
}

const props = {
  meets: [],
  times: { result: { ok: true as const, data: buildBoard() } },
  cuts: {
    setsResult: { ok: false as const, status: 500 },
    gridResult: null,
    activeSetId: null,
    activeCourse: "scy" as const,
    activeAgeGroupId: null,
    activeSex: "female" as const,
  },
  todayIso: "2026-12-30",
  leaderboards: null,
};

beforeEach(() => {
  searchParamsRef.current = new URLSearchParams("tab=times");
});

describe("CoachMeetsContent — Times tab renders full panel with real data", () => {
  it("shows summary tiles and section headings when ?tab=times and result.ok", () => {
    render(<CoachMeetsContent {...props} />);
    // Everything the panel should render top-to-bottom.
    expect(screen.getByRole("button", { name: "All swimmers" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "USA Swimming" })).toBeInTheDocument();
    // Summary tiles.
    expect(screen.getByText("2 new cuts")).toBeInTheDocument();
    expect(screen.getByText(/Hit since September/)).toBeInTheDocument();
    // Section headings.
    expect(
      screen.getByRole("heading", { level: 2, name: "Closest to a cut" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Aging up soon" }),
    ).toBeInTheDocument();
  });
});
