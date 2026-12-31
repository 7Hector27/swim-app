import { useState } from "react";
import type {
  Course,
  LeaderboardBoardId,
  LeaderboardGroup,
} from "@swim-app/shared";

import { groupKey } from "@/lib/leaderboardLabels";
import { eventKeyOf } from "@/lib/swimLabels";

import type { LeaderboardBoardView, LeaderboardListView } from "./types";

const DEFAULT_EVENT = "50|free";

function uniqueGroups(lists: LeaderboardListView[]): LeaderboardGroup[] {
  const groups = new Map<string, LeaderboardGroup>();
  for (const list of lists) {
    if (list.group !== null) groups.set(groupKey(list.group), list.group);
  }
  return [...groups.values()];
}

// The group with the most lists has the most to look at, so it opens first.
function busiestGroupKey(lists: LeaderboardListView[]): string {
  const counts = new Map<string, number>();
  for (const list of lists) {
    const key = groupKey(list.group);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].sort((left, right) => right[1] - left[1])[0]?.[0] ?? "";
}

// Choices carry over between boards when the new board has them, and fall
// back to something that exists when it doesn't.
export function useLeaderboardSelection(
  boards: LeaderboardBoardView[],
  initialBoardId: LeaderboardBoardId,
) {
  const [boardId, setBoardId] = useState(initialBoardId);
  const [chosenCourse, setCourse] = useState<Course>("scy");
  const [chosenGroup, setGroup] = useState<string | null>(null);
  const [chosenEvent, setEvent] = useState(DEFAULT_EVENT);

  const lists = boards.find((board) => board.id === boardId)?.lists ?? [];
  const courses = [...new Set(lists.map((list) => list.course))];
  const course = courses.includes(chosenCourse)
    ? chosenCourse
    : (courses[0] ?? "scy");

  const courseLists = lists.filter((list) => list.course === course);
  const groups = uniqueGroups(courseLists);
  const group =
    chosenGroup !== null &&
    groups.some((option) => groupKey(option) === chosenGroup)
      ? chosenGroup
      : busiestGroupKey(courseLists);

  const events = courseLists.filter((list) => groupKey(list.group) === group);
  const list =
    events.find((option) => eventKeyOf(option) === chosenEvent) ??
    events[0] ??
    null;

  return {
    boardId,
    setBoardId,
    course,
    courses,
    setCourse,
    group,
    groups,
    setGroup,
    events,
    list,
    setEvent,
  };
}

export type LeaderboardSelection = ReturnType<typeof useLeaderboardSelection>;
