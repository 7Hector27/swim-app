import PublicLeaderboards from "@/components/PublicLeaderboards";
import WaveDivider from "@/components/WaveDivider";
import { fetchLeaderboardBoards } from "@/lib/api/leaderboard";

// The homepage shows the top of each list; /leaderboard shows all of it.
const HOMEPAGE_LANES = 6;

// Hidden entirely until a list is public, matching the nav and footer links.
// Its waves live here so they go with it and never leave an empty navy band.
export default async function LeaderboardSection() {
  const data = await fetchLeaderboardBoards();
  const firstBoard = data?.boards[0];
  if (!data || !firstBoard) return null;

  const boards = data.boards.map((board) => ({
    ...board,
    lists: board.lists.map((list) => ({ ...list, rows: list.rows.slice(0, HOMEPAGE_LANES) })),
  }));

  return (
    <>
      <WaveDivider from="background" to="section" />
      <section
        id="leaderboards"
        className="relative scroll-mt-16 overflow-hidden bg-section text-text-on-section"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 400 120"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 top-16 h-[110px] w-full opacity-10"
        >
          <path
            d="M0 20 Q50 0 100 20 T200 20 T300 20 T400 20M0 55 Q50 35 100 55 T200 55 T300 55 T400 55"
            stroke="var(--color-accent-on-section)"
            strokeWidth="1.5"
            fill="none"
          />
        </svg>
        <div className="relative mx-auto max-w-content px-page py-16 tablet:py-24">
          <PublicLeaderboards
            boards={boards}
            initialBoardId={firstBoard.id}
            heading={
              <>
                <h2 className="max-w-56 text-[1.875rem] text-text-on-section tablet:max-w-80 tablet:text-[2.5rem]">
                  Who&apos;s leading the pool
                </h2>
                <p className="mt-3 text-base text-text-secondary-on-section">
                  The best meet swims from my swimmers. Every new personal best moves the board, so
                  check back after each meet.
                </p>
              </>
            }
            action={
              <a
                href="/leaderboard"
                className="inline-flex h-[52px] flex-none items-center gap-3 rounded-button bg-accent-on-section px-7 font-bold text-medal-ink transition-transform duration-150 active:scale-[0.97]"
              >
                See every leaderboard
                <svg width="8" height="12" viewBox="0 0 8 12" fill="none" aria-hidden="true">
                  <path
                    d="M1.5 1l5 5-5 5"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </a>
            }
          />
        </div>
      </section>
      <WaveDivider from="section" to="background" />
    </>
  );
}
