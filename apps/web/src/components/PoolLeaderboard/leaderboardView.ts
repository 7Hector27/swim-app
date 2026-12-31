import type {
  Course,
  LeaderboardBoardId,
  LeaderboardGroup,
} from "@swim-app/shared";

import { groupKey } from "@/lib/leaderboardLabels";
import { eventKeyOf } from "@/lib/swimLabels";

import type { LeaderboardBoardView, LeaderboardListView } from "./types";

// What a visitor asked to see. Null means they haven't chosen.
export interface LeaderboardChoice {
  boardId: LeaderboardBoardId;
  course: string | null;
  group: string | null;
  event: string | null;
}

// What the boards can show for that choice.
export interface LeaderboardView {
  boardId: LeaderboardBoardId;
  course: Course;
  courses: Course[];
  group: string;
  groups: LeaderboardGroup[];
  events: LeaderboardListView[];
  list: LeaderboardListView | null;
}

const DEFAULT_COURSE = "scy";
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

// Falls back to something that exists when the choice doesn't.
export function resolveLeaderboardView(
  boards: LeaderboardBoardView[],
  choice: LeaderboardChoice,
): LeaderboardView {
  const lists =
    boards.find((board) => board.id === choice.boardId)?.lists ?? [];
  const courses = [...new Set(lists.map((list) => list.course))];
  const course =
    courses.find((option) => option === (choice.course ?? DEFAULT_COURSE)) ??
    courses[0] ??
    DEFAULT_COURSE;

  const courseLists = lists.filter((list) => list.course === course);
  const groups = uniqueGroups(courseLists);
  const group =
    choice.group !== null &&
    groups.some((option) => groupKey(option) === choice.group)
      ? choice.group
      : busiestGroupKey(courseLists);

  const events = courseLists.filter((list) => groupKey(list.group) === group);
  const list =
    events.find(
      (option) => eventKeyOf(option) === (choice.event ?? DEFAULT_EVENT),
    ) ??
    events[0] ??
    null;

  return {
    boardId: choice.boardId,
    course,
    courses,
    group,
    groups,
    events,
    list,
  };
}

// Keys look like "female|9-10" and "50|free". Addresses use a hyphen.
function fromAddress(value: string | null): string | null {
  return value === null ? null : value.replace("-", "|");
}

function toAddress(key: string): string {
  return key.replace("|", "-");
}

export function choiceFromAddress(
  params: Pick<URLSearchParams, "get">,
  boards: LeaderboardBoardView[],
  fallbackBoardId: LeaderboardBoardId,
): LeaderboardChoice {
  const board = boards.find((option) => option.id === params.get("board"));
  return {
    boardId: board?.id ?? fallbackBoardId,
    course: params.get("course"),
    group: fromAddress(params.get("group")),
    event: fromAddress(params.get("event")),
  };
}

// "?board=club&group=female-9-10&event=50-free". The course is only named when
// there is more than one to pick from.
export function viewToAddress(view: LeaderboardView): string {
  const params = new URLSearchParams({ board: view.boardId });
  if (view.courses.length > 1) params.set("course", view.course);
  if (view.group !== "") params.set("group", toAddress(view.group));
  if (view.list !== null) params.set("event", toAddress(eventKeyOf(view.list)));
  return `?${params.toString()}`;
}
