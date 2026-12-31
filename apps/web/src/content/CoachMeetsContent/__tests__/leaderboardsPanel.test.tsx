import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  CoachLeaderboardBoardsResponse,
  CoachLeaderboardRow,
} from "@swim-app/shared";

import LeaderboardsPanel from "../LeaderboardsPanel";

function row(rank: number): CoachLeaderboardRow {
  return {
    firstName: `Swimmer${rank}`,
    lastInitial: "R",
    sex: "female",
    ageGroup: "9-10",
    age: 10,
    meetName: "Winter Invite",
    rank,
    time: `3${rank}.00`,
    cut: null,
    percentPastCut: null,
    percentToFirstCut: null,
    lanePosition: 0.4,
  };
}

const DATA: CoachLeaderboardBoardsResponse = {
  boards: [
    {
      id: "isl",
      lists: [
        {
          course: "scy",
          eventDistance: 50,
          eventStroke: "free",
          group: { sex: "female", ageGroup: "9-10" },
          hasFlags: true,
          rows: [row(1), row(2), row(3)],
        },
      ],
    },
  ],
  notPublic: [
    {
      boardId: "club",
      course: "scy",
      eventDistance: 100,
      eventStroke: "fly",
      group: { sex: "male", ageGroup: "11-12" },
      swimmerCount: 2,
    },
  ],
};

describe("coach leaderboards panel", () => {
  it("says when a board has nothing public, and lists what's close", () => {
    render(<LeaderboardsPanel data={DATA} />);
    expect(
      screen.getByText(/nothing is public on this board yet/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Not public yet" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Club Swim, Boys 11-12, 100 Fly"),
    ).toBeInTheDocument();
    expect(screen.getByText("2 of 3 swimmers")).toBeInTheDocument();
  });

  it("shows the coach the exact age and meet name on a club board", async () => {
    const user = userEvent.setup();
    render(<LeaderboardsPanel data={DATA} />);
    await user.click(screen.getByRole("button", { name: /seahawks/i }));
    expect(
      screen.getByRole("heading", { name: "Seahawks, Girls 9-10, 50 Free" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Public on the homepage")).toBeInTheDocument();
    expect(screen.getAllByText("Winter Invite")).toHaveLength(3);
    expect(screen.getAllByText(/Age 10/)).toHaveLength(3);
  });

  it("explains a failed load", () => {
    render(<LeaderboardsPanel data={null} />);
    expect(screen.getByText(/couldn't load this/i)).toBeInTheDocument();
  });
});
