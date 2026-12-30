import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PublicLeaderboardBoardsResponse, PublicLeaderboardRow } from "@swim-app/shared";

const { mockFetchBoards } = vi.hoisted(() => ({ mockFetchBoards: vi.fn() }));
vi.mock("@/lib/api/leaderboard", () => ({ fetchLeaderboardBoards: mockFetchBoards }));

import LeaderboardSection from "../content/HomepageContent/LeaderboardSection";

function row(rank: number, overrides: Partial<PublicLeaderboardRow> = {}): PublicLeaderboardRow {
  return {
    firstName: `Swimmer${rank}`,
    lastInitial: "R",
    sex: "female",
    ageGroup: "9-10",
    rank,
    time: `3${rank}.00`,
    cut: "BB",
    percentPastCut: 1.5,
    percentToFirstCut: null,
    lanePosition: 0.5,
    ...overrides,
  };
}

const RESPONSE: PublicLeaderboardBoardsResponse = {
  boards: [
    {
      id: "master",
      lists: [
        {
          course: "scy",
          eventDistance: 50,
          eventStroke: "free",
          group: null,
          hasFlags: true,
          rows: Array.from({ length: 8 }, (_, index) => row(index + 1)),
        },
      ],
    },
    {
      id: "isl",
      lists: [
        {
          course: "scy",
          eventDistance: 50,
          eventStroke: "free",
          group: { sex: "female", ageGroup: "9-10" },
          hasFlags: true,
          rows: [row(1, { firstName: "Maya" }), row(2), row(3)],
        },
      ],
    },
  ],
};

async function renderSection(): Promise<void> {
  render((await LeaderboardSection())!);
}

beforeEach(() => {
  mockFetchBoards.mockReset();
  mockFetchBoards.mockResolvedValue(RESPONSE);
});

describe("homepage leaderboard", () => {
  it("is hidden when nothing is public or the boards can't load", async () => {
    mockFetchBoards.mockResolvedValue({ boards: [] });
    expect(await LeaderboardSection()).toBeNull();
    mockFetchBoards.mockResolvedValue(null);
    expect(await LeaderboardSection()).toBeNull();
  });

  it("opens on Everyone with how far past the cut, and shows six lanes", async () => {
    await renderSection();
    expect(screen.getByRole("heading", { name: "Who's leading the pool" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Everyone" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getAllByText("1.5% past it")).toHaveLength(3);
    const lanes = within(screen.getByRole("region", { name: "The lanes" }));
    expect(lanes.getAllByRole("listitem")).toHaveLength(6);
    expect(screen.getByRole("link", { name: /see every leaderboard/i })).toHaveAttribute(
      "href",
      "/leaderboard",
    );
    expect(screen.queryByText(/how it's ranked/i)).toBeNull();
  });

  it("shows the age group and no line under the cut on a club board", async () => {
    const user = userEvent.setup();
    await renderSection();
    await user.click(screen.getByRole("button", { name: "Seahawks" }));

    expect(screen.getByRole("combobox", { name: "Age group" })).toHaveDisplayValue("Girls 9-10");
    expect(screen.getAllByText("Maya R.").length).toBeGreaterThan(0);
    expect(screen.queryByText(/past it/)).toBeNull();
    expect(screen.queryByText(/^Age \d/)).toBeNull();
  });
});
