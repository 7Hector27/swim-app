import type { LeaderboardBoardId, PublicLeaderboardBoardsResponse } from "@swim-app/shared";

import PublicLeaderboards from "@/components/PublicLeaderboards";

interface LeaderboardLandingContentProps {
  // Null when the boards couldn't be loaded.
  boards: PublicLeaderboardBoardsResponse["boards"] | null;
  requestedBoardId: LeaderboardBoardId | null;
}

export default function LeaderboardLandingContent({
  boards,
  requestedBoardId,
}: LeaderboardLandingContentProps) {
  const heading = (
    <>
      <h1 className="text-text-on-section">Leaderboards</h1>
      <p className="mt-3 text-base text-text-secondary-on-section">
        The best meet swims from everyone Jason coaches, in every event.
      </p>
    </>
  );
  const initialBoard =
    boards?.find((board) => board.id === requestedBoardId) ?? boards?.[0] ?? null;

  return (
    <main id="main" className="flex-1 bg-section text-text-on-section">
      <div className="mx-auto max-w-content px-page py-12 tablet:py-20">
        {boards !== null && initialBoard !== null ? (
          <PublicLeaderboards
            boards={boards}
            initialBoardId={initialBoard.id}
            heading={heading}
          />
        ) : (
          <>
            {heading}
            <p className="py-16 text-text-secondary-on-section">
              {boards === null
                ? "Couldn't load the leaderboards. Refresh to try again."
                : "Not enough results yet. Check back after the next meet."}
            </p>
          </>
        )}
      </div>
    </main>
  );
}
