import {
  CLUB_SEASON_START_MONTH,
  currentSeasonStartYear,
  todayLA,
} from "@swim-app/shared";
import type { GradeMap, SeasonSummary, SkillGrade } from "@swim-app/shared";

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

function toNumeric(grade: SkillGrade | undefined): number {
  // Unrated / not_legal / no_concept all compare as 0 so a slug that reaches
  // numeric 1..5 from any of those states is counted as "moved up." This
  // matches the Overview headline semantic ("17 skills moved up" means 17
  // distinct skills that are better now than they were at the window start).
  if (grade === undefined || grade === null) return 0;
  if (grade === "not_legal" || grade === "no_concept") return 0;
  return grade;
}

export interface SeasonSummaryInput {
  // Ascending-sorted list of dates the swimmer has non-voided ratings on.
  // Empty array means the swimmer has never been evaluated.
  sortedDates: string[];
  // Side-collapsed GradeMap at each date, newest wins per slug. Keys are
  // plain slugs (no `:left` / `:right`). Must contain an entry for every
  // string in `sortedDates`.
  collapsedByDate: Map<string, GradeMap>;
  // Slugs that count toward the "moved up" tally. Excludes rollup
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

  // Baseline = the collapsed GradeMap on the most recent date strictly before
  // startDate. For a swimmer whose first session lands AT the window start,
  // there is no prior date — baseline is the empty map, and every numeric
  // grade on that first date counts as "moved up" (which is correct, since
  // going from unrated to a 1 IS progress).
  let baselineCollapsed: GradeMap = {};
  for (let index = sortedDates.length - 1; index >= 0; index -= 1) {
    const date = sortedDates[index]!;
    if (date < startDate) {
      baselineCollapsed = collapsedByDate.get(date) ?? {};
      break;
    }
  }

  const latestDate = sortedDates[sortedDates.length - 1]!;
  const currentCollapsed = collapsedByDate.get(latestDate) ?? {};

  // Walk the union of current + baseline slugs so skills rated only at the
  // baseline (and never since) are considered too — they just won't count
  // because current = 0 which can't exceed any positive baseline.
  let skillsMovedUpCount = 0;
  const unionSlugs = new Set<string>([
    ...Object.keys(currentCollapsed),
    ...Object.keys(baselineCollapsed),
  ]);
  for (const slug of unionSlugs) {
    if (!countingSlugs.has(slug)) continue;
    const currentNum = toNumeric(currentCollapsed[slug]);
    const baselineNum = toNumeric(baselineCollapsed[slug]);
    if (currentNum > baselineNum) skillsMovedUpCount += 1;
  }

  return { startDate, startDateLabel, skillsMovedUpCount };
}
