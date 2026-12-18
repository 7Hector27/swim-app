import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import type { CoachTimesBoardResponse } from "@swim-app/shared";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/coach/times",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import CoachTimesBoardContent from "../content/CoachTimesBoardContent/CoachTimesBoardContent";

// A full response skeleton the tests clone + tweak per case. Lists are
// empty so the render focuses on the summary tile and the section header
// — the two surfaces the copy toggle touches.
function buildBoard(
  kind: "levels" | "qualifying",
  setName: string,
): CoachTimesBoardResponse {
  return {
    filters: {
      standardSets: [
        {
          id: "00000000-0000-0000-0000-00000000aaaa",
          key: kind === "levels" ? "usa-swimming" : "isl-standards",
          name: setName,
          kind,
          isSelected: true,
        },
      ],
      leagues: [{ key: "all", label: "All swimmers", swimmerCount: 0 }],
      selectedLeague: "all",
    },
    set: {
      id: "00000000-0000-0000-0000-00000000aaaa",
      key: kind === "levels" ? "usa-swimming" : "isl-standards",
      name: setName,
      kind,
      validFrom: "2024-09-01",
      validTo: "2028-08-31",
    },
    summary: {
      newCuts: {
        cutCount: 0,
        swimmerCount: 0,
        seasonStart: "2026-09-01",
        seasonLabel: "September 2026",
      },
      withinOneSecondCount: 2,
      mostRecentMeetPbs: null,
    },
    closestToCut: [],
    agingUpSoon: [],
    recentMeets: [],
  };
}

describe("CoachTimesBoardContent — qualifying-set copy", () => {
  it("uses cut-oriented copy for a levels set (USA Swimming)", () => {
    const board = buildBoard("levels", "USA Swimming");
    render(<CoachTimesBoardContent result={{ ok: true, data: board }} />);

    expect(
      screen.getByRole("heading", { level: 2, name: "Closest to a cut" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/within 1 s of a cut/)).toBeInTheDocument();

    // Guard: the qualifying-set strings must not leak into the levels view.
    expect(screen.queryByText(/Closest to qualifying/)).not.toBeInTheDocument();
    expect(screen.queryByText(/within 1 s of qualifying/)).not.toBeInTheDocument();
  });

  it("uses qualifying copy for a qualifying set (ISL)", () => {
    const board = buildBoard("qualifying", "Irvine Swim League");
    render(<CoachTimesBoardContent result={{ ok: true, data: board }} />);

    expect(
      screen.getByRole("heading", { level: 2, name: "Closest to qualifying" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/within 1 s of qualifying/)).toBeInTheDocument();

    expect(screen.queryByText(/Closest to a cut/)).not.toBeInTheDocument();
    expect(screen.queryByText(/within 1 s of a cut/)).not.toBeInTheDocument();
  });
});
