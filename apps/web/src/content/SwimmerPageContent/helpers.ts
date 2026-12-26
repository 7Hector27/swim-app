import type {
  Club,
  ParentSwimmer,
  ScoreHistoryLevelCounts,
  ScoreHistoryScreenGroupRollup,
  UpcomingLesson,
} from "@swim-app/shared";

const LA = "America/Los_Angeles";

// ── Swimmer-shaped helpers (ported from SwimmerProfileContent/helpers.ts) ────

export function parentSwimmerAge(birthDate: string): number {
  const [year, month, day] = birthDate.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return 0;
  const now = new Date();
  let age = now.getFullYear() - year;
  const beforeBirthday =
    now.getMonth() + 1 < month ||
    (now.getMonth() + 1 === month && now.getDate() < day);
  if (beforeBirthday) age -= 1;
  return age;
}

export function swimmerClubName(swimmer: ParentSwimmer, clubs: Club[]): string | null {
  const first = swimmer.clubs[0];
  if (!first) return null;
  if (first.otherClubName !== null) return first.otherClubName;
  if (first.clubId !== null) {
    const match = clubs.find((club) => club.id === first.clubId);
    return match ? match.name : null;
  }
  return null;
}

export function filterLessonsForSwimmer(
  lessons: UpcomingLesson[],
  swimmerId: string,
): UpcomingLesson[] {
  return lessons.filter((lesson) =>
    lesson.swimmers.some((swimmer) => swimmer.swimmerId === swimmerId),
  );
}

// "Thu, Dec 24" — the short header line next to "Last lesson". LA calendar.
export function formatLastLessonLabel(startsAt: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(startsAt));
}

// "Dec 17" — a short month-day label for cards (coach note, recent wins).
export function formatShortMonthDay(sessionDate: string): string {
  const [year, month, day] = sessionDate.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return sessionDate;
  const date = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  }).format(date);
}

const STROKE_LABEL: Record<string, string> = {
  free: "Free",
  back: "Back",
  breast: "Breast",
  fly: "Fly",
  im: "IM",
};

export function formatEventName(distance: number, stroke: string): string {
  const label = STROKE_LABEL[stroke] ?? stroke;
  return `${distance} ${label}`;
}

const COURSE_LABEL: Record<string, string> = {
  scy: "SCY",
  scm: "SCM",
  lcm: "LCM",
};

export function formatCourseLabel(course: string): string {
  return COURSE_LABEL[course] ?? course.toUpperCase();
}

// Display-only capitalization for parent-authored notes. Skips leading
// whitespace and any opening quote the parent typed so "  'well done"
// renders as "  'Well done" without disturbing the stored string.
export function capitalizeFirstLetter(input: string): string {
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]!;
    if (/\s/.test(char)) continue;
    // Skip common opening quotes/brackets so the first *word* gets the
    // capital, not the punctuation. Covers straight quotes, curly
    // quotes, guillemets, and the quotation-mark glyphs the note
    // template renders around the stored text.
    if (/["'`\u2018\u2019\u201C\u201D\u00AB]/.test(char)) continue;
    const upper = char.toUpperCase();
    if (upper === char) return input;
    return input.slice(0, index) + upper + input.slice(index + 1);
  }
  return input;
}


// ── Distribution bar ─────────────────────────────────────────────────────────

// Three-bucket collapse of the five-level rubric, matching the mock's legend
// on the Overview lead block ("Emerging 55 · Developing 29 · Competent 12").
// The per-cell legend on the Starts tab keeps the finer-grained names
// (1 Emerging / 2 Developing / 3 Competent / 4 Advanced / 5 Mastery) — this
// collapse is Overview-specific.
export interface DistributionBuckets {
  emerging: number;
  developing: number;
  competent: number;
  total: number;
}

export function distributionBuckets(counts: ScoreHistoryLevelCounts): DistributionBuckets {
  const emerging = counts.level1 + counts.level2;
  const developing = counts.level3;
  const competent = counts.level4 + counts.level5;
  return { emerging, developing, competent, total: emerging + developing + competent };
}

// ── Level names ──────────────────────────────────────────────────────────────

// Per-grade name used on skill rows, start grid cells, and ladder chips.
// Matches the per-cell legend in the Starts tab mock.
const LEVEL_NAMES: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: "Emerging",
  2: "Developing",
  3: "Competent",
  4: "Advanced",
  5: "Mastery",
};

export function levelName(grade: 1 | 2 | 3 | 4 | 5): string {
  return LEVEL_NAMES[grade];
}

// Rounds a fractional group average down to the nearest rubric level so the
// strongest-group readout can label the bucket ("Fundamentals · Competent"
// at 3.0, "Fundamentals · Competent" at 3.4, "Developing" at 2.9). Grade 0
// clamps to Emerging so a zero-rated group still has a readable label.
export function levelNameForAverage(average: number): string {
  if (!Number.isFinite(average)) return "";
  const floored = Math.max(1, Math.min(5, Math.floor(average))) as 1 | 2 | 3 | 4 | 5;
  return LEVEL_NAMES[floored];
}

// ── Group rollups ────────────────────────────────────────────────────────────

export interface GroupReadout {
  name: string;
  average: number;
}

// Groups with no assessed skills have `average: null` — they can't be
// "strongest" or "most room to grow." Everything that reads group rollups
// should filter through here so a brand-new category doesn't skew either end
// of the ranking.
function assessedGroups(
  rollups: ScoreHistoryScreenGroupRollup[],
): Array<GroupReadout & { assessedCount: number }> {
  const out: Array<GroupReadout & { assessedCount: number }> = [];
  for (const rollup of rollups) {
    if (rollup.average === null) continue;
    out.push({ name: rollup.name, average: rollup.average, assessedCount: rollup.assessedCount });
  }
  return out;
}

// Highest-average group. Returns null when no group has any assessed skill —
// the Overview snapshot then hides the "strongest" row instead of guessing.
// Ties are broken by display order (first match wins), matching the stable
// ordering the server emits rollups in (see SCREEN_SECTIONS on the API).
export function strongestGroup(
  rollups: ScoreHistoryScreenGroupRollup[],
): GroupReadout | null {
  const assessed = assessedGroups(rollups);
  if (assessed.length === 0) return null;
  let best = assessed[0]!;
  for (let index = 1; index < assessed.length; index += 1) {
    const candidate = assessed[index]!;
    if (candidate.average > best.average) best = candidate;
  }
  return { name: best.name, average: best.average };
}

// The N lowest-average groups, for the "most room to grow" snapshot line.
// Multiple groups tied at the lowest average all appear (so the mock's
// "Freestyle and butterfly" reads naturally); strictly-higher groups don't
// bleed in even if `max` is larger than the tie count — the floor is the
// actual lowest average, not "lowest N groups."
export function weakestGroups(
  rollups: ScoreHistoryScreenGroupRollup[],
  max = 2,
): GroupReadout[] {
  const assessed = assessedGroups(rollups);
  if (assessed.length === 0) return [];
  const lowest = assessed.reduce(
    (min, group) => (group.average < min ? group.average : min),
    assessed[0]!.average,
  );
  const tied = assessed.filter((group) => group.average === lowest);
  if (tied.length === 1) return [{ name: tied[0]!.name, average: tied[0]!.average }];
  return tied.slice(0, max).map((group) => ({ name: group.name, average: group.average }));
}

// ── List formatting ──────────────────────────────────────────────────────────

// Join one, two, or more names into a reader-facing phrase. No Oxford comma
// at the join because the Overview copy reads as a short noun phrase
// ("Freestyle and butterfly", not "Freestyle, and butterfly"). Lowercases
// every name except the first so a two-group tie reads naturally.
export function formatGroupList(names: string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0]!;
  const [head, ...rest] = names;
  const tail = rest.map((name) => name.toLowerCase());
  if (tail.length === 1) return `${head} and ${tail[0]}`;
  const last = tail.pop()!;
  return `${head}, ${tail.join(", ")}, and ${last}`;
}
