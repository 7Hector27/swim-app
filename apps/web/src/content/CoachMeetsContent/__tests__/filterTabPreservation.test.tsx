import { vi, describe, it, expect, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import type { CoachTimesBoardResponse } from "@swim-app/shared";

const { mockPush, searchParamsRef } = vi.hoisted(() => ({
  mockPush: vi.fn(),
  searchParamsRef: { current: new URLSearchParams() },
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/coach/meets",
  useSearchParams: () => searchParamsRef.current,
}));

import TimesPanel from "../TimesPanel";

// The panel's filter pills call router.push through
// `navigateWithFilter`, which rebuilds the URL from the current
// searchParams. If that pattern slips, changing a Times filter would
// drop `?tab=times` and bounce the user back to the Meets tab.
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
      leagues: [
        { key: "all", label: "All swimmers", swimmerCount: 0 },
        { key: "club", label: "Club", swimmerCount: 5 },
      ],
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
        cutCount: 0,
        swimmerCount: 0,
        seasonStart: "2026-09-01",
        seasonLabel: "September 2026",
      },
      withinOneSecondCount: 0,
      mostRecentMeetPbs: null,
    },
    closestToCut: [],
    agingUpSoon: [],
    recentMeets: [],
  };
}

beforeEach(() => {
  mockPush.mockClear();
  searchParamsRef.current = new URLSearchParams();
});

describe("TimesPanel — filter changes keep the current tab", () => {
  it("clicking a league pill preserves ?tab=times", () => {
    searchParamsRef.current = new URLSearchParams("tab=times");
    render(<TimesPanel result={{ ok: true, data: buildBoard() }} />);

    fireEvent.click(screen.getByRole("button", { name: "Club" }));
    const [url] = mockPush.mock.calls[0]!;
    const query = new URLSearchParams((url as string).split("?")[1] ?? "");
    expect(query.get("tab")).toBe("times");
    expect(query.get("league")).toBe("club");
  });

  it("clicking 'All swimmers' drops the league param but keeps ?tab=times", () => {
    searchParamsRef.current = new URLSearchParams("tab=times&league=club");
    render(<TimesPanel result={{ ok: true, data: buildBoard() }} />);

    fireEvent.click(screen.getByRole("button", { name: "All swimmers" }));
    const [url] = mockPush.mock.calls[0]!;
    const query = new URLSearchParams((url as string).split("?")[1] ?? "");
    expect(query.get("tab")).toBe("times");
    expect(query.get("league")).toBeNull();
  });
});
