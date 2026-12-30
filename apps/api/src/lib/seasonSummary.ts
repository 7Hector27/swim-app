import {
  CLUB_SEASON_START_MONTH,
  currentSeasonStartYear,
  gradeRank,
  isRatedGrade,
  todayLA,
} from "@swim-app/shared";
import type { GradeMap, SeasonSummary } from "@swim-app/shared";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function monthLabel(iso: string): string {
  const monthNum = Number.parseInt(iso.slice(5, 7), 10);
  return MONTH_NAMES[monthNum - 1] ?? "";
}

// School-year start ISO (always month `CLUB_SEASON_START_MONTH`, day 01) for
// an LA-local date string. Shared with the rest of the app via
// `currentSeasonStartYear` so the Overview headline window stays consistent
// with the rest of the season-aware surfaces (league registration, etc).
export function schoolYearStartIso(todayLAIso: string): string {
  const year = currentSeasonStartYear("club", todayLAIso);
  const monthStr = String(CLUB_SEASON_START_MONTH).padStart(2, "0");
  return `${year}-${monthStr}-01`;
}

export interface SeasonSummaryInput {
  // Ascending-sorted list of dates the swimmer has non-voided ratings on.
  // Empty array means the swimmer has never been evaluated.
  sortedDates: string[];
  // Side-collapsed GradeMap at each date, newest wins per slug. Keys are
  // plain slugs (no `:left` / `:right`). Must contain an entry for every
  // string in `sortedDates`.
  collapsedByDate: Map<string, GradeMap>;
  // Slugs that count toward the tallies. Excludes rollup
  // display-only skills (head-position-overall, etc.) that shouldn't
  // double-count their inputs. Matches the same filter the group-rollup
  // distribution uses.
  countingSlugs: Set<string>;
  // LA-local "today" (YYYY-MM-DD). Injectable so tests can pin a date
  // without touching Date.now. Defaults to `todayLA()`.
  todayLAIso?: string;
}

// Pure computation for the Overview headline rollup. Split out of
// scoreHistory.ts so it can be unit-tested without spinning up a database.
export function computeSeasonSummary(input: SeasonSummaryInput): SeasonSummary | null {
  const { sortedDates, collapsedByDate, countingSlugs } = input;
  const firstSession = sortedDates[0];
  if (firstSession === undefined) return null;

  const todayLAIso = input.todayLAIso ?? todayLA();
  const schoolYearStart = schoolYearStartIso(todayLAIso);
  // Start of the window is whichever is later: the school-year boundary or
  // the swimmer's first session. A swimmer who started swimming in November
  // of the current school year labels their headline "since November," not
  // "since September," because September is before they existed to the app.
  const startDate = firstSession > schoolYearStart ? firstSession : schoolYearStart;
  const startDateLabel = monthLabel(startDate);

  // Where each skill stood going into the window: the state on the last date
  // before it. Empty for a swimmer who started inside the window.
  const datesInWindow = sortedDates.filter((date) => date >= startDate);
  const lastDateBefore = sortedDates[sortedDates.length - datesInWindow.length - 1];
  const before: GradeMap = collapsedByDate.get(lastDateBefore ?? "") ?? {};
  const current: GradeMap = collapsedByDate.get(sortedDates[sortedDates.length - 1]!) ?? {};

  let skillsMovedUpCount = 0;
  let skillsFirstRatedCount = 0;
  for (const slug of countingSlugs) {
    const currentGrade = current[slug] ?? null;
    if (!isRatedGrade(currentGrade)) continue;
    const gradeBefore = before[slug] ?? null;
    // A skill first rated inside the window is compared with that first rating,
    // so being rated at all never counts as moving up.
    const startingGrade = gradeBefore ?? firstGradeOf(slug);
    if ((gradeRank(currentGrade) ?? 0) > (gradeRank(startingGrade) ?? 0)) {
      skillsMovedUpCount += 1;
    } else if (gradeBefore === null) {
      skillsFirstRatedCount += 1;
    }
  }

  return { startDate, startDateLabel, skillsMovedUpCount, skillsFirstRatedCount };

  function firstGradeOf(slug: string) {
    for (const date of datesInWindow) {
      const grade = collapsedByDate.get(date)?.[slug] ?? null;
      if (grade !== null) return grade;
    }
    return null;
  }
}
