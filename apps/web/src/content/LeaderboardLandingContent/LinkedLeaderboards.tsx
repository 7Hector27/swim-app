"use client";

import type { ReactNode } from "react";
import type {
  LeaderboardBoardId,
  PublicLeaderboardBoardsResponse,
} from "@swim-app/shared";

import PublicLeaderboards from "@/components/PublicLeaderboards";

import { useAddressSelection } from "./useAddressSelection";

interface LinkedLeaderboardsProps {
  boards: PublicLeaderboardBoardsResponse["boards"];
  fallbackBoardId: LeaderboardBoardId;
  heading: ReactNode;
}

export default function LinkedLeaderboards({
  boards,
  fallbackBoardId,
  heading,
}: LinkedLeaderboardsProps) {
  const selection = useAddressSelection(boards, fallbackBoardId);
  return (
    <PublicLeaderboards
      boards={boards}
      selection={selection}
      heading={heading}
    />
  );
}
