import type { LeaderboardRanking } from "@swim-app/shared";

import Lanes from "./Lanes";
import Podium from "./Podium";
import type { LeaderboardListView } from "./types";

interface PoolLeaderboardProps {
  list: LeaderboardListView;
  ranking: LeaderboardRanking;
}

// One leaderboard list: the podium and the pool. Always sits on the navy
// section surface, on the homepage, /leaderboard and the coach tab.
export default function PoolLeaderboard({
  list,
  ranking,
}: PoolLeaderboardProps) {
  return (
    <div className="grid grid-cols-1 gap-4 desktop:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)] desktop:gap-6">
      <Podium list={list} ranking={ranking} />
      <Lanes list={list} ranking={ranking} />
    </div>
  );
}
