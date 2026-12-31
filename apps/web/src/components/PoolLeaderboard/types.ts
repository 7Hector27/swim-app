import type {
  CoachLeaderboardRow,
  LeaderboardBoardId,
  PublicLeaderboardList,
  PublicLeaderboardRow,
} from "@swim-app/shared";

// Age and meet name only arrive on coach responses.
export type LeaderboardRowView = PublicLeaderboardRow &
  Partial<Pick<CoachLeaderboardRow, "age" | "meetName">>;

export type LeaderboardListView = Omit<PublicLeaderboardList, "rows"> & {
  rows: LeaderboardRowView[];
};

export interface LeaderboardBoardView {
  id: LeaderboardBoardId;
  lists: LeaderboardListView[];
}
