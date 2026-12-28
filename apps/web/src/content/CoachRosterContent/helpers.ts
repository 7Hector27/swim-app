import type { CoachSwimmer, League } from "@swim-app/shared";

export const LA_TIMEZONE = "America/Los_Angeles";
export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export const LEAGUE_LABELS: Record<League, string> = {
  club: "Club",
  summer_league: "Summer League",
};

export type FilterKey = "all" | League | "unlinked";
export type SortKey = "recent" | "name" | "age";

export interface RosterGrouping {
  seenRecently: CoachSwimmer[];
  comingUp: CoachSwimmer[];
  everyoneElse: CoachSwimmer[];
}

export function swimmerClubLabel(clubs: CoachSwimmer["clubs"]): string | null {
  const names = clubs
    .map((club) => club.clubName ?? club.otherClubName)
    .filter((name): name is string => name !== null && name !== "");
  return names.length === 0 ? null : names.join(", ");
}

export function swimmerLeaguesLabel(leagues: readonly League[]): string | null {
  if (leagues.length === 0) return null;
  return leagues.map((league) => LEAGUE_LABELS[league]).join(" · ");
}

export function sexLabel(sex: CoachSwimmer["sex"]): string {
  return sex === "female" ? "Girl" : "Boy";
}

export function getLastLessonMs(swimmer: CoachSwimmer): number | null {
  const iso = swimmer.lastLesson?.startsAt;
  return iso ? new Date(iso).getTime() : null;
}

export function getNextLessonMs(swimmer: CoachSwimmer): number | null {
  const iso = swimmer.nextLesson?.startsAt;
  return iso ? new Date(iso).getTime() : null;
}

// Lowercase substring match across first name, last name, "first last",
// and householdName/memberNames (case-insensitive). Trimmed and empty
// queries match everything.
export function matchesSearch(swimmer: CoachSwimmer, query: string): boolean {
  const trimmed = query.trim().toLowerCase();
  if (trimmed === "") return true;
  const haystack = [
    swimmer.firstName,
    swimmer.lastName,
    `${swimmer.firstName} ${swimmer.lastName}`,
    swimmer.householdName ?? "",
    ...swimmer.memberNames,
  ]
    .join("\n")
    .toLowerCase();
  return haystack.includes(trimmed);
}

export function matchesFilter(swimmer: CoachSwimmer, filter: FilterKey): boolean {
  if (filter === "all") return true;
  if (filter === "unlinked") return swimmer.householdName === null;
  return swimmer.currentLeagues.includes(filter);
}

export function countByFilter(swimmers: readonly CoachSwimmer[]): Record<FilterKey, number> {
  const counts: Record<FilterKey, number> = {
    all: swimmers.length,
    club: 0,
    summer_league: 0,
    unlinked: 0,
  };
  for (const swimmer of swimmers) {
    if (swimmer.currentLeagues.includes("club")) counts.club += 1;
    if (swimmer.currentLeagues.includes("summer_league")) counts.summer_league += 1;
    if (swimmer.householdName === null) counts.unlinked += 1;
  }
  return counts;
}

export function sortByName(swimmers: readonly CoachSwimmer[]): CoachSwimmer[] {
  return [...swimmers].sort((left, right) => {
    const first = left.firstName.localeCompare(right.firstName);
    if (first !== 0) return first;
    return left.lastName.localeCompare(right.lastName);
  });
}

export function sortByAgeYoungestFirst(swimmers: readonly CoachSwimmer[]): CoachSwimmer[] {
  return [...swimmers].sort((left, right) => {
    const byAge = left.age - right.age;
    if (byAge !== 0) return byAge;
    return left.firstName.localeCompare(right.firstName);
  });
}

// Grouping for the default "Recent and upcoming" view.
//
// - Seen recently: lastLesson.startsAt within (now - 7d, now], ordered
//   most recent first.
// - Coming up: nextLesson.startsAt within (now, now + 7d], ordered
//   soonest first. A swimmer with BOTH windows lands in Seen recently
//   only, matching the mock (Timmy Carbajal has a seen-recently date
//   and a next lesson today — appears under Seen recently).
// - Everyone else: everyone not placed above, sorted A to Z by first name.
export function groupByRecency(
  swimmers: readonly CoachSwimmer[],
  nowMs: number,
): RosterGrouping {
  const sevenDaysAgo = nowMs - SEVEN_DAYS_MS;
  const sevenDaysAhead = nowMs + SEVEN_DAYS_MS;

  const seenRecently: CoachSwimmer[] = [];
  const comingUp: CoachSwimmer[] = [];
  const everyoneElse: CoachSwimmer[] = [];

  for (const swimmer of swimmers) {
    const lastMs = getLastLessonMs(swimmer);
    const nextMs = getNextLessonMs(swimmer);
    if (lastMs !== null && lastMs > sevenDaysAgo && lastMs <= nowMs) {
      seenRecently.push(swimmer);
      continue;
    }
    if (nextMs !== null && nextMs > nowMs && nextMs <= sevenDaysAhead) {
      comingUp.push(swimmer);
      continue;
    }
    everyoneElse.push(swimmer);
  }

  seenRecently.sort((left, right) => (getLastLessonMs(right) ?? 0) - (getLastLessonMs(left) ?? 0));
  comingUp.sort((left, right) => (getNextLessonMs(left) ?? 0) - (getNextLessonMs(right) ?? 0));
  const everyoneElseSorted = sortByName(everyoneElse);

  return { seenRecently, comingUp, everyoneElse: everyoneElseSorted };
}

// ── Date formatting (all in LA timezone) ──────────────────────────────────────

function laParts(iso: string): Intl.DateTimeFormatPart[] {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA_TIMEZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    year: "numeric",
  }).formatToParts(new Date(iso));
}

function pick(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  return parts.find((part) => part.type === type)?.value ?? "";
}

// Absolute LA calendar day for the given moment, as "YYYY-MM-DD". Used
// to compare "is this lesson on today?" without timezone drift.
function laDay(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: LA_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "numeric",
  }).formatToParts(new Date(iso));
  return `${pick(parts, "year")}-${pick(parts, "month")}-${pick(parts, "day")}`;
}

// "Sat, Dec 26" — weekday-prefixed date used for the desktop LAST SEEN /
// NEXT stacked cells and the phone Coming-Up key date.
export function formatWeekdayDate(iso: string): string {
  const parts = laParts(iso);
  return `${pick(parts, "weekday")}, ${pick(parts, "month")} ${pick(parts, "day")}`;
}

// "Dec 26" — short date used for the phone Seen-Recently "Seen <date>"
// and Everyone-Else "Last seen <date>" lines.
export function formatShortDate(iso: string): string {
  const parts = laParts(iso);
  return `${pick(parts, "month")} ${pick(parts, "day")}`;
}

// "Fri, Jan 1 · 5:00 PM" — full next-lesson timestamp. Collapses to
// "Today · 5:00 PM" when the lesson is on the current LA day.
export function formatNextLessonDateTime(iso: string, nowIso: string): string {
  const parts = laParts(iso);
  const time = `${pick(parts, "hour")}:${pick(parts, "minute")} ${pick(parts, "dayPeriod")}`;
  if (laDay(iso) === laDay(nowIso)) {
    return `Today · ${time}`;
  }
  return `${pick(parts, "weekday")}, ${pick(parts, "month")} ${pick(parts, "day")} · ${time}`;
}
