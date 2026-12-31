import { useState } from "react";
import type { Course, LeaderboardBoardId } from "@swim-app/shared";

import {
  resolveLeaderboardView,
  type LeaderboardChoice,
  type LeaderboardView,
} from "./leaderboardView";
import type { LeaderboardBoardView } from "./types";

export interface LeaderboardSelection extends LeaderboardView {
  setBoardId: (boardId: LeaderboardBoardId) => void;
  setCourse: (course: Course) => void;
  setGroup: (group: string) => void;
  setEvent: (event: string) => void;
}

export function toSelection(
  view: LeaderboardView,
  onPick: (change: Partial<LeaderboardChoice>) => void,
): LeaderboardSelection {
  return {
    ...view,
    setBoardId: (boardId) => onPick({ boardId }),
    setCourse: (course) => onPick({ course }),
    setGroup: (group) => onPick({ group }),
    setEvent: (event) => onPick({ event }),
  };
}

// Choices carry over between boards when the new board has them.
export function useLeaderboardSelection(
  boards: LeaderboardBoardView[],
  initialBoardId: LeaderboardBoardId,
): LeaderboardSelection {
  const [choice, setChoice] = useState<LeaderboardChoice>({
    boardId: initialBoardId,
    course: null,
    group: null,
    event: null,
  });

  return toSelection(resolveLeaderboardView(boards, choice), (change) =>
    setChoice((current) => ({ ...current, ...change })),
  );
}
