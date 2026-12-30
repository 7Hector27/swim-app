import type {
  CategoriesResponse,
  CoachNoteType,
  TimelineFocus,
  TimelineItem,
  TimelineResponse,
} from "@swim-app/shared";

import { losAngelesDate } from "../helpers";

export type Audience = "all" | "private" | "family";
export type NoteTypeFilter = "all" | CoachNoteType;

export interface NoteFilters {
  audience: Audience;
  noteType: NoteTypeFilter;
  skillId: string | null;
}

export interface NotesEntry {
  item: TimelineItem;
  // Los Angeles date: the evaluation's for a priority, the day it was written
  // for a note.
  date: string;
  skillId: string | null;
  // The newest priority, the only one the family's page shows.
  isFamilyVisible: boolean;
}

export interface NotesDay {
  date: string;
  entries: NotesEntry[];
}

export const NO_FILTERS: NoteFilters = { audience: "all", noteType: "all", skillId: null };

// The list opens with whole days until it has at least this many entries.
export const MIN_VISIBLE_NOTES = 8;

function mentions(text: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "iu").test(text);
}

// An evaluation keeps its priority as plain text, so its skill is the longest
// skill name in that text. A name used in several strokes counts only when the
// evaluation's group settles which one. Parts of starts have names too general
// to look for ("Distance").
export function prioritySkillId(
  focus: Pick<TimelineFocus, "body" | "groupName">,
  categories: CategoriesResponse,
  skillLabels: ReadonlyMap<string, string>,
): string | null {
  const skills = categories
    .flatMap((category) => category.skills)
    .filter((skill) => skill.parentSkillId === null);
  const mentioned = skills
    .filter((skill) => mentions(focus.body, skill.name))
    .sort((skillA, skillB) => skillB.name.length - skillA.name.length);
  const longest = mentioned[0];
  if (longest === undefined) return null;
  const sameName = mentioned.filter((skill) => skill.name === longest.name);
  if (sameName.length === 1) return longest.id;
  const inGroup = sameName.filter(
    (skill) => skillLabels.get(skill.id) === `${skill.name} (${focus.groupName})`,
  );
  return inGroup.length === 1 ? inGroup[0]!.id : null;
}

// Newest day first. In a day, priorities come before notes, each newest first.
export function buildEntries(
  timeline: TimelineResponse,
  categories: CategoriesResponse,
  skillLabels: ReadonlyMap<string, string>,
): NotesEntry[] {
  const sorted = timeline
    .map((item) =>
      item.type === "note"
        ? { item, date: losAngelesDate(item.createdAt), skillId: item.skillId }
        : {
            item,
            date: item.sessionDate,
            skillId: prioritySkillId(item, categories, skillLabels),
          },
    )
    .sort(
      (entryA, entryB) =>
        entryB.date.localeCompare(entryA.date) ||
        // "focus" sorts before "note".
        entryA.item.type.localeCompare(entryB.item.type) ||
        entryB.item.createdAt.localeCompare(entryA.item.createdAt),
    );
  // Same order the family's page picks by: evaluation date, then when it was saved.
  const newestPriority = sorted.find((entry) => entry.item.type === "focus");
  return sorted.map((entry) => ({ ...entry, isFamilyVisible: entry === newestPriority }));
}

// Priorities have no type, so picking one leaves them out. An earlier priority
// is neither private nor on the family's page, so only "all" lists it.
export function matchesFilters(
  { item, skillId, isFamilyVisible }: NotesEntry,
  filters: NoteFilters,
): boolean {
  const matchesAudience =
    filters.audience === "all" ||
    (filters.audience === "family" ? isFamilyVisible : item.type === "note");
  const matchesType =
    filters.noteType === "all" || (item.type === "note" && item.noteType === filters.noteType);
  return matchesAudience && matchesType && (filters.skillId === null || filters.skillId === skillId);
}

// What each side of the switch would list with the other filters as they are.
export function countByAudience(
  entries: NotesEntry[],
  filters: NoteFilters,
): Record<Audience, number> {
  const countFor = (audience: Audience) =>
    entries.filter((entry) => matchesFilters(entry, { ...filters, audience })).length;
  return { all: countFor("all"), private: countFor("private"), family: countFor("family") };
}

// Expects entries newest day first and keeps that order.
export function groupByDay(entries: NotesEntry[]): NotesDay[] {
  const days: NotesDay[] = [];
  for (const entry of entries) {
    const last = days[days.length - 1];
    if (last?.date === entry.date) last.entries.push(entry);
    else days.push({ date: entry.date, entries: [entry] });
  }
  return days;
}

// Whole days only, so a day is never cut in half.
export function visibleDays(days: NotesDay[], minimum: number): NotesDay[] {
  const visible: NotesDay[] = [];
  let shown = 0;
  for (const day of days) {
    if (shown >= minimum) break;
    visible.push(day);
    shown += day.entries.length;
  }
  return visible;
}
