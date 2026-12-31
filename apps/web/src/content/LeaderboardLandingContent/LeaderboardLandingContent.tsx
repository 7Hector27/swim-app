import type { PublicLeaderboardBoardsResponse } from "@swim-app/shared";

import LinkedLeaderboards from "./LinkedLeaderboards";

interface LeaderboardLandingContentProps {
  // Null when the boards couldn't be loaded.
  boards: PublicLeaderboardBoardsResponse["boards"] | null;
}

export default function LeaderboardLandingContent({
  boards,
}: LeaderboardLandingContentProps) {
  const heading = (
    <>
      <h1 className="text-text-on-section">Leaderboards</h1>
      <p className="mt-3 text-base text-text-secondary-on-section">
        The best meet swims from my swimmers, in every event.
      </p>
    </>
  );
  const firstBoard = boards?.[0] ?? null;

  return (
    <main id="main" className="flex-1 bg-section text-text-on-section">
      <div className="mx-auto max-w-content px-page py-12 tablet:py-20">
        {boards !== null && firstBoard !== null ? (
          <LinkedLeaderboards
            boards={boards}
            fallbackBoardId={firstBoard.id}
            heading={
              <>
                {heading}
                <h2 className="sr-only">Results</h2>
              </>
            }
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
