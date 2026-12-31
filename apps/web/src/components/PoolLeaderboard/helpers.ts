import type { LeaderboardRanking } from "@swim-app/shared";

import { groupLabel } from "@/lib/leaderboardLabels";
import { eventName } from "@/lib/swimLabels";

import type { LeaderboardListView, LeaderboardRowView } from "./types";

export type MedalTone = "gold" | "silver" | "bronze";

const MEDAL_BY_RANK: Record<number, MedalTone> = {
  1: "gold",
  2: "silver",
  3: "bronze",
};

export function medalFor(rank: number): MedalTone | null {
  return MEDAL_BY_RANK[rank] ?? null;
}

export function displayName(row: LeaderboardRowView): string {
  return `${row.firstName} ${row.lastInitial}.`;
}

export function initialsOf(row: LeaderboardRowView): string {
  return `${row.firstName.charAt(0)}${row.lastInitial}`.toUpperCase();
}

// Coaches see the exact age; families see the age group.
export function ageLine(row: LeaderboardRowView): string {
  return row.age === undefined ? groupLabel(row) : `Age ${row.age}`;
}

// The line under the cut chip. Public club boards have none.
export function podiumSubline(
  ranking: LeaderboardRanking,
  row: LeaderboardRowView,
): string | null {
  if (ranking === "time") return row.meetName ?? null;
  if (row.percentPastCut !== null)
    return `${row.percentPastCut.toFixed(1)}% past it`;
  if (row.percentToFirstCut !== null)
    return `${row.percentToFirstCut.toFixed(1)}% from B`;
  return null;
}

export function blocksNote(list: LeaderboardListView): string {
  const who = list.group === null ? "all ages" : groupLabel(list.group);
  return `${eventName(list)}, ${who}`;
}

export function lanesNote(
  ranking: LeaderboardRanking,
  list: LeaderboardListView,
): { short: string; long: string } {
  if (ranking === "cuts") {
    return {
      short: "Further = higher cut",
      long: "Further down the pool = a higher cut for their age",
    };
  }
  if (!list.hasFlags || list.group === null) {
    return { short: "Fastest at the top", long: "Fastest at the top" };
  }
  const group = groupLabel(list.group);
  return {
    short: `Flags = ${group} cuts`,
    long: `Fastest at the top. Flags mark the ${group} cuts`,
  };
}

// Share of a phone-width lane one label character takes up.
const LABEL_CHARACTER_WIDTH = 0.022;
const MARKER_CLEARANCE = 0.08;

// Labels sit left of the marker unless the trail is too short to hold them.
export function labelFitsLeft(lanePosition: number, label: string): boolean {
  return (
    lanePosition >= 0.5 ||
    lanePosition >= MARKER_CLEARANCE + label.length * LABEL_CHARACTER_WIDTH
  );
}
