"use client";

import {
  LEADERBOARD_BOARDS,
  MIN_SWIMMERS_PER_EVENT_LIST,
  leaderboardBoardConfig,
  type CoachLeaderboardBoardsResponse,
} from "@swim-app/shared";

import PoolLeaderboard from "@/components/PoolLeaderboard";
import LeaderboardFilters from "@/components/PoolLeaderboard/LeaderboardFilters";
import { useLeaderboardSelection } from "@/components/PoolLeaderboard/useLeaderboardSelection";
import { listTitle } from "@/lib/leaderboardLabels";

import NotPublicCard from "./NotPublicCard";

interface LeaderboardsPanelProps {
  // Null when the boards couldn't be loaded.
  data: CoachLeaderboardBoardsResponse | null;
}

function BoardsView({ data }: { data: CoachLeaderboardBoardsResponse }) {
  const selection = useLeaderboardSelection(data.boards, LEADERBOARD_BOARDS[0]!.id);
  const { boardId, list } = selection;

  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="Leaderboard" className="flex flex-wrap gap-2">
        {LEADERBOARD_BOARDS.map((board) => {
          const isActive = board.id === boardId;
          return (
            <button
              key={board.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => selection.setBoardId(board.id)}
              className={`rounded-xl border px-4 py-2.5 text-left transition-transform duration-150 active:scale-[0.98] ${
                isActive
                  ? "border-pill-owner-background bg-pill-owner-background text-pill-owner-text"
                  : "border-border bg-surface-raised text-text"
              }`}
            >
              <span className="block text-sm font-bold">{board.name}</span>
              <span
                className={`mt-0.5 block text-xs ${isActive ? "opacity-80" : "text-text-secondary"}`}
              >
                {board.description}
              </span>
            </button>
          );
        })}
      </div>

      <LeaderboardFilters selection={selection} tone="page" alwaysShowCourse />

      <section className="rounded-media bg-section p-4 text-text-on-section tablet:p-7">
        {list === null ? (
          <p className="py-8 text-center text-sm text-text-secondary-on-section">
            Nothing is public on this board yet. A list goes public once{" "}
            {MIN_SWIMMERS_PER_EVENT_LIST} opted-in swimmers have a time in the same event.
          </p>
        ) : (
          <>
            <div className="mb-5 flex flex-col items-start gap-3 tablet:flex-row tablet:items-center tablet:justify-between">
              <h2 className="text-xl text-text-on-section tablet:text-[1.75rem]">
                {listTitle(boardId, list)}
              </h2>
              <p className="flex flex-none items-center gap-2 rounded-full border border-divider-section px-3.5 py-1.5 text-xs font-bold">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-cut-chip-background" />
                Public on the homepage
              </p>
            </div>
            <PoolLeaderboard list={list} ranking={leaderboardBoardConfig(boardId).ranking} />
          </>
        )}
        <p className="mt-4 text-xs text-text-secondary-on-section">
          Families see first name and last initial only, and only swimmers whose family opted in.
        </p>
      </section>

      {data.notPublic.length > 0 && <NotPublicCard lists={data.notPublic} />}
    </div>
  );
}

export default function LeaderboardsPanel({ data }: LeaderboardsPanelProps) {
  if (data === null) {
    return (
      <p className="text-sm text-text-secondary">
        Couldn&apos;t load this. Refresh to try again.
      </p>
    );
  }
  return <BoardsView data={data} />;
}
