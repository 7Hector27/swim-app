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
  // event the current board or course doesn't have, for when the visitor
  // switches back.
  const [picks, setPicks] = useState<Omit<LeaderboardChoice, "boardId">>({
    course: addressChoice.course,
    group: addressChoice.group,
    event: addressChoice.event,
  });

  function handlePick(change: Partial<LeaderboardChoice>) {
    const { boardId = view.boardId, ...picked } = change;
    // A link can change the address without a pick here. Then the remembered
    // picks no longer lead to what is on screen, and the address wins.
    const remembered = resolveLeaderboardView(boards, {
      ...picks,
      boardId: view.boardId,
    });
    const { boardId: _boardId, ...addressPicks } = addressChoice;
    const isCurrent = viewToAddress(remembered) === viewToAddress(view);
    const nextPicks = { ...(isCurrent ? picks : addressPicks), ...picked };
    setPicks(nextPicks);
    const nextView = resolveLeaderboardView(boards, { ...nextPicks, boardId });
    window.history.replaceState(
      null,
      "",
      `${pathname}${viewToAddress(nextView)}`,
    );
  }

  return toSelection(view, handlePick);
}
