import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import type { LeaderboardBoardId } from "@swim-app/shared";

import {
  choiceFromAddress,
  resolveLeaderboardView,
  viewToAddress,
  type LeaderboardChoice,
} from "@/components/PoolLeaderboard/leaderboardView";
import type { LeaderboardBoardView } from "@/components/PoolLeaderboard/types";
import {
  toSelection,
  type LeaderboardSelection,
} from "@/components/PoolLeaderboard/useLeaderboardSelection";

// The address holds the view, so a copied link or a refresh opens the same one.
export function useAddressSelection(
  boards: LeaderboardBoardView[],
  fallbackBoardId: LeaderboardBoardId,
): LeaderboardSelection {
  const pathname = usePathname();
  const addressChoice = choiceFromAddress(
    useSearchParams(),
    boards,
    fallbackBoardId,
  );
  const view = resolveLeaderboardView(boards, addressChoice);
  // The address only names what is on screen. This remembers an age group or
  // event the current board doesn't have, for when the visitor switches back.
  const [picks, setPicks] = useState<Omit<LeaderboardChoice, "boardId">>({
    course: addressChoice.course,
    group: addressChoice.group,
    event: addressChoice.event,
  });

  function handlePick(change: Partial<LeaderboardChoice>) {
    const { boardId = view.boardId, ...picked } = change;
    const nextPicks = { ...picks, ...picked };
    setPicks(nextPicks);
    const base = change.boardId === undefined ? addressChoice : nextPicks;
    const nextView = resolveLeaderboardView(boards, {
      ...base,
      ...picked,
      boardId,
    });
    window.history.replaceState(
      null,
      "",
      `${pathname}${viewToAddress(nextView)}`,
    );
  }

  return toSelection(view, handlePick);
}
