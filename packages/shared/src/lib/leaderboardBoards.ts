import type { LeaderboardBoardId } from "../schemas/leaderboard";
import type { League } from "../schemas/registration";

// "cuts": all ages mixed, ranked by the swimmer's own motivational cut.
// "time": one list per age group, fastest first.
export type LeaderboardRanking = "cuts" | "time";

export interface LeaderboardBoardConfig {
  id: LeaderboardBoardId;
  name: string;
  description: string;
  ranking: LeaderboardRanking;
  // Null means every active swimmer; otherwise a registration is required.
  league: League | null;
  // Summer registrations restart each January. When true, the board keeps
  // showing the previous year until the new year fills at least one list.
  keepsPreviousYear: boolean;
}

// The one place that decides which boards exist, their order and their names.
// Jason still has to confirm the club names.
export const LEADERBOARD_BOARDS: readonly LeaderboardBoardConfig[] = [
  {
    id: "master",
    name: "Everyone",
    description: "All ages, ranked by cuts",
    ranking: "cuts",
    league: null,
    keepsPreviousYear: false,
  },
  {
    id: "club",
    name: "Club Swim",
    description: "By age group, fastest first",
    ranking: "time",
    league: "club",
    keepsPreviousYear: false,
  },
  {
    id: "isl",
    name: "Seahawks",
    description: "By age group, fastest first",
    ranking: "time",
    league: "summer_league",
    keepsPreviousYear: true,
  },
];

export function leaderboardBoardConfig(
  boardId: LeaderboardBoardId,
): LeaderboardBoardConfig {
  const config = LEADERBOARD_BOARDS.find((board) => board.id === boardId);
  if (!config) throw new Error(`Unknown leaderboard board: ${boardId}`);
  return config;
}

export function leagueDisplayName(league: League): string {
  return (
    LEADERBOARD_BOARDS.find((board) => board.league === league)?.name ?? league
  );
}
