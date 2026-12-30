import {
  leaderboardBoardConfig,
  type AgeGroup,
  type LeaderboardBoardId,
  type LeaderboardGroup,
  type Sex,
  type SwimStroke,
} from "@swim-app/shared";

import { eventName } from "@/lib/swimLabels";

const SEX_LABEL: Record<Sex, string> = { female: "Girls", male: "Boys" };

// The league calls its youngest group 5-6.
function ageGroupLabel(ageGroup: AgeGroup): string {
  return ageGroup === "6-under" ? "5-6" : ageGroup;
}

// "Girls 9-10"
export function groupLabel(group: LeaderboardGroup): string {
  return `${SEX_LABEL[group.sex]} ${ageGroupLabel(group.ageGroup)}`;
}

export function groupKey(group: LeaderboardGroup | null): string {
  return group === null ? "" : `${group.sex}|${group.ageGroup}`;
}

// "Seahawks, Girls 9-10, 50 Free"
export function listTitle(
  boardId: LeaderboardBoardId,
  list: {
    group: LeaderboardGroup | null;
    eventDistance: number;
    eventStroke: SwimStroke;
  },
): string {
  return [
    leaderboardBoardConfig(boardId).name,
    ...(list.group === null ? [] : [groupLabel(list.group)]),
    eventName(list),
  ].join(", ");
}
