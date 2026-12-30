import {
  ageOnDate,
  ageToGroup,
  formatDateRange,
  type CoachSwimmer,
} from "@swim-app/shared";

import { groupLabel } from "@/lib/leaderboardLabels";

function formatUtc(
  dateIso: string,
  options: Intl.DateTimeFormatOptions,
): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    ...options,
  }).format(new Date(`${dateIso}T12:00:00Z`));
}

// "Wed, Dec 30", or "Dec 18 to 20" for a longer meet.
export function meetDatesLabel(startDate: string, endDate: string): string {
  if (startDate !== endDate) return formatDateRange(startDate, endDate);
  return formatUtc(startDate, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

// "Aug 31, 2028"
export function longDateLabel(dateIso: string): string {
  return formatUtc(dateIso, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function dateBlockParts(dateIso: string): {
  month: string;
  day: string;
} {
  return {
    month: formatUtc(dateIso, { month: "short" }),
    day: formatUtc(dateIso, { day: "numeric" }),
  };
}

// "USA Swimming Motivational" reads as "USA Swimming cuts".
export function cutSetLabel(setName: string): string {
  return `${setName.replace(/ (Motivational|Qualifying)$/, "")} cuts`;
}

// "Girls 9-10" on the meet's first day; null for adults. Coaches only get a
// birth month, so mid-month stands in for the birthday.
export function meetGroupLabel(
  swimmer: Pick<CoachSwimmer, "birthMonthYear" | "sex">,
  startDate: string,
): string | null {
  const ageGroup = ageToGroup(
    ageOnDate(`${swimmer.birthMonthYear}-15`, startDate),
  );
  return ageGroup === null ? null : groupLabel({ sex: swimmer.sex, ageGroup });
}
