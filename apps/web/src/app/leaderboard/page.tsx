import type { Metadata } from "next";
import { LeaderboardBoardIdSchema } from "@swim-app/shared";

import LeaderboardLandingContent from "@/content/LeaderboardLandingContent";
import { fetchLeaderboardBoards } from "@/lib/api/leaderboard";

export const metadata: Metadata = { title: "Leaderboards · Axiom Aquatics" };

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ board?: string | string[] }>;
}) {
  const [data, { board }] = await Promise.all([fetchLeaderboardBoards(), searchParams]);
  const requestedBoard = LeaderboardBoardIdSchema.safeParse(board);
  return (
    <LeaderboardLandingContent
      boards={data?.boards ?? null}
      requestedBoardId={requestedBoard.success ? requestedBoard.data : null}
    />
  );
}
