import type { LeaderboardBoardId } from "@swim-app/shared";

export interface LeaderboardBoardCard {
  title: string;
  href: string;
  description: string;
}

export const BOARD_CARDS: Record<LeaderboardBoardId, LeaderboardBoardCard> = {
  club: {
    title: "Club Swim",
    href: "/leaderboard/club",
    description: "Top times from the current club season, age-grouped and ranked.",
  },
  isl: {
    title: "Irvine Summer Swim League",
    href: "/leaderboard/isl",
    description: "Times from league registration, with age calculated at first entry.",
  },
  master: {
    title: "Master Board",
    href: "/leaderboard/master",
    description: "Personal bests across every swimmer whose family opted in.",
  },
};
