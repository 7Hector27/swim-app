"use client";

import type { ReactNode } from "react";
import {
  leaderboardBoardConfig,
  type PublicLeaderboardBoardsResponse,
} from "@swim-app/shared";

import PoolLeaderboard from "@/components/PoolLeaderboard";
import LeaderboardFilters from "@/components/PoolLeaderboard/LeaderboardFilters";
import type { LeaderboardSelection } from "@/components/PoolLeaderboard/useLeaderboardSelection";

interface PublicLeaderboardsProps {
  boards: PublicLeaderboardBoardsResponse["boards"];
  selection: LeaderboardSelection;
  heading: ReactNode;
  action?: ReactNode;
}

// The boards families and visitors see. Sits on the navy section surface.
export default function PublicLeaderboards({
  boards,
  selection,
  heading,
  action,
}: PublicLeaderboardsProps) {
  const { boardId, list } = selection;

  return (
    <div className="flex flex-col gap-6 tablet:gap-8">
      <div className="flex flex-col gap-5 desktop:flex-row desktop:items-end desktop:justify-between desktop:gap-10">
        <div className="max-w-md flex-none">{heading}</div>
        <div className="flex min-w-0 flex-col gap-2 desktop:items-end desktop:[&_[aria-label=Event]]:justify-end">
          <div
            role="group"
            aria-label="Leaderboard"
            className="flex w-fit max-w-full overflow-x-auto rounded-full border border-divider-section p-1"
          >
            {boards.map((board) => (
              <button
                key={board.id}
                type="button"
                aria-pressed={board.id === boardId}
                onClick={() => selection.setBoardId(board.id)}
                className={`h-11 flex-none rounded-full px-4 text-sm font-bold whitespace-nowrap transition-colors duration-150 tablet:px-5 ${
                  board.id === boardId
                    ? "bg-text-on-section text-medal-ink"
                    : "text-text-on-section"
                }`}
              >
                {leaderboardBoardConfig(board.id).name}
              </button>
            ))}
          </div>
          <LeaderboardFilters selection={selection} tone="section" />
        </div>
      </div>

      {list !== null && (
        <PoolLeaderboard
          list={list}
          ranking={leaderboardBoardConfig(boardId).ranking}
        />
      )}

      <div className="flex flex-col items-start gap-4 tablet:flex-row tablet:items-center tablet:justify-between">
        <p className="text-sm text-text-secondary-on-section">
          First name and last initial only. Swimmers appear when their family
          opts in.
        </p>
        {action}
      </div>
    </div>
  );
}
