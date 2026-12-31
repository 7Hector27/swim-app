"use client";

import type { ReactNode } from "react";
import type {
  LeaderboardBoardId,
  PublicLeaderboardBoardsResponse,
} from "@swim-app/shared";

import { useLeaderboardSelection } from "@/components/PoolLeaderboard/useLeaderboardSelection";
import PublicLeaderboards from "@/components/PublicLeaderboards";

interface HomepageLeaderboardsProps {
  boards: PublicLeaderboardBoardsResponse["boards"];
  initialBoardId: LeaderboardBoardId;
  heading: ReactNode;
  action: ReactNode;
}

export default function HomepageLeaderboards({
  boards,
  initialBoardId,
  heading,
  action,
}: HomepageLeaderboardsProps) {
  const selection = useLeaderboardSelection(boards, initialBoardId);
  return (
    <PublicLeaderboards
      boards={boards}
      selection={selection}
      heading={heading}
      action={action}
    />
  );
}
