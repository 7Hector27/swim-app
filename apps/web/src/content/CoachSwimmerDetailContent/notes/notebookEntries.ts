import type {
  CoachSwimmerNextLesson,
  TimelineFocus,
  TimelineNote,
  TimelineResponse,
} from "@swim-app/shared";

import { addDays } from "@/lib/calendarDate";
import { formatWeekdayDate, losAngelesDate } from "../helpers";

export interface NotebookDay {
  // Los Angeles date.
  date: string;
  // Focuses that changed that day, newest first.
  focuses: TimelineFocus[];
  // Newest first.
  notes: TimelineNote[];
}

export interface NotebookMonth {
  // "2026-12"
  month: string;
  days: NotebookDay[];
}

export interface SplitTimeline {
  // Newest first, the order the family's page picks the current one by.
  focuses: TimelineFocus[];
  // Newest first.
  notes: TimelineNote[];
}

export function splitTimeline(items: TimelineResponse): SplitTimeline {
  const focuses = items
    .flatMap((item) => (item.type === "focus" ? [item] : []))
    .sort(
      (focusA, focusB) =>
        focusB.sessionDate.localeCompare(focusA.sessionDate) ||
        focusB.createdAt.localeCompare(focusA.createdAt),
    );
  const notes = items
    .flatMap((item) => (item.type === "note" ? [item] : []))
    .sort((noteA, noteB) => noteB.createdAt.localeCompare(noteA.createdAt));
  return { focuses, notes };
}

function normalized(text: string): string {
  return text.trim().toLowerCase();
}

// Drops a focus that only repeats the one before it. Expects newest first.
export function changedFocuses(focuses: TimelineFocus[]): TimelineFocus[] {
  return focuses.filter((focus, index) => {
    const previous = focuses[index + 1];
    return previous === undefined || normalized(previous.body) !== normalized(focus.body);
  });
}

// One list by day, grouped by month, newest first. A focus sits on the day of
// its evaluation, a note on the day it was written.
export function buildNotebook(focuses: TimelineFocus[], notes: TimelineNote[]): NotebookMonth[] {
  const dayByDate = new Map<string, NotebookDay>();
  function dayFor(date: string): NotebookDay {
    const existing = dayByDate.get(date);
    if (existing) return existing;
    const created: NotebookDay = { date, focuses: [], notes: [] };
    dayByDate.set(date, created);
    return created;
  }
  for (const focus of focuses) dayFor(focus.sessionDate).focuses.push(focus);
  for (const note of notes) dayFor(losAngelesDate(note.createdAt)).notes.push(note);

  const days = [...dayByDate.values()].sort((dayA, dayB) => dayB.date.localeCompare(dayA.date));
  const months: NotebookMonth[] = [];
  for (const day of days) {
    const month = day.date.slice(0, 7);
    const last = months[months.length - 1];
    if (last?.month === month) last.days.push(day);
    else months.push({ month, days: [day] });
  }
  return months;
}

// Looks through the text and the linked skill's name.
export function matchesSearch(
  item: TimelineNote | TimelineFocus,
  search: string,
  skillLabels: ReadonlyMap<string, string>,
): boolean {
  const skillLabel =
    item.type === "note" && item.skillId !== null ? (skillLabels.get(item.skillId) ?? "") : "";
  return normalized(`${item.body} ${skillLabel}`).includes(normalized(search));
}

// "Before today's lesson", "Before Thursday's lesson", or the full date once a
// weekday alone could mean the wrong week.
export function beforeLessonTitle(nextLesson: CoachSwimmerNextLesson | null, today: string): string {
  if (nextLesson === null) return "Where things stand";
  const lessonDate = losAngelesDate(nextLesson.startsAt);
  if (lessonDate <= today) return "Before today's lesson";
  if (lessonDate < addDays(today, 7)) {
    const weekday = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      weekday: "long",
    }).format(new Date(nextLesson.startsAt));
    return `Before ${weekday}'s lesson`;
  }
  return `Before the lesson on ${formatWeekdayDate(nextLesson.startsAt)}`;
}
