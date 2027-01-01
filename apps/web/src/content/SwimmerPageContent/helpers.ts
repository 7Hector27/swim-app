import {
  PROGRESS_GROUP_LABELS,
  SCREEN_SLUGS,
  todayLA,
  uniqueScreenSkillSlugs,
  weakerSideGrade,
  type Club,
  type ParentSkillCategoryWithSkills,
  type ParentSkillProgress,
  type ParentSwimmer,
  type ScoreHistoryLevelCounts,
  type ScoreHistoryScreenGroupRollup,
  type SkillCurrentLevel,
  type SkillGrade,
  type TimesViewCutLine,
} from "@swim-app/shared";

export { formatShortMonthDay } from "@/lib/shortDate";

const LA = "America/Los_Angeles";

// ── Swimmer-shaped helpers (ported from SwimmerProfileContent/helpers.ts) ────

export function parentSwimmerAge(birthDate: string): number {
  const [year, month, day] = birthDate.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return 0;
  const [todayYear, todayMonth, todayDay] = todayLA().split("-").map(Number) as [
    number,
    number,
    number,
  ];
  let age = todayYear - year;
  const beforeBirthday = todayMonth < month || (todayMonth === month && todayDay < day);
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

// "Thu, Dec 24", or "Thu, Dec 24, 2025" for another year. LA calendar.
export function formatLessonDayLabel(startsAt: string): string {
  const date = new Date(startsAt);
  const year = new Intl.DateTimeFormat("en-US", { timeZone: LA, year: "numeric" }).format(date);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(year !== todayLA().slice(0, 4) && { year: "numeric" }),
  }).format(date);
}

// "31.22 s", but "1:10.45" on its own: minutes and seconds aren't seconds.
export function timeWithUnit(timeString: string, unit: string): string {
  return timeString.includes(":") ? timeString : `${timeString} ${unit}`;
}

// How far the best time has come toward the next cut, 0 to 100. Measured from
// the last cut reached, or from the first time swum when there isn't one yet.
// Null when there is nothing to measure from.
export function progressToNextCut(
  bestHundredths: number,
  current: TimesViewCutLine | null,
  next: TimesViewCutLine,
  firstHundredths: number | null,
): number | null {
  const start = current?.cutHundredths ?? firstHundredths;
  if (start === null || (current === null && start <= bestHundredths)) return null;
  const percent = ((start - bestHundredths) / (start - next.cutHundredths)) * 100;
  return Math.max(0, Math.min(100, Math.floor(percent)));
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

export interface LevelShare {
  grade: 1 | 2 | 3 | 4 | 5;
  count: number;
}

// How many skills sit at each of the five levels, lowest first. Not legal and
// No concept aren't on the 1 to 5 scale, so they're left out.
export function levelShares(counts: ScoreHistoryLevelCounts): LevelShare[] {
  return [
    { grade: 1, count: counts.level1 },
    { grade: 2, count: counts.level2 },
    { grade: 3, count: counts.level3 },
    { grade: 4, count: counts.level4 },
    { grade: 5, count: counts.level5 },
  ];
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
// actual lowest average, not "lowest N groups." Empty when every assessed
// group shares one average: the strongest group can't also be the weakest.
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
  if (assessed.every((group) => group.average === lowest)) return [];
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

// ── Skill grades ─────────────────────────────────────────────────────────────

export function toSkillGrade(
  level: Pick<SkillCurrentLevel, "grade" | "notLegal" | "noConcept"> | null | undefined,
): SkillGrade {
  if (!level) return null;
  if (level.notLegal) return "not_legal";
  if (level.noConcept) return "no_concept";
  return level.grade as SkillGrade;
}

// The grade to show for a skill. A skill rated per side shows its weaker side.
export function currentSkillGrade(skill: ParentSkillProgress): SkillGrade {
  if (!skill.ratedPerSide) return toSkillGrade(skill.current);
  return weakerSideGrade(toSkillGrade(skill.currentLeft), toSkillGrade(skill.currentRight));
}

// The first grade in the skill's history, worked out the same way.
export function firstSkillGrade(skill: ParentSkillProgress): SkillGrade {
  // History is newest-first.
  const oldestFirst = [...skill.history].reverse();
  if (!skill.ratedPerSide) return toSkillGrade(oldestFirst[0]);
  return weakerSideGrade(
    toSkillGrade(oldestFirst.find((point) => point.side === "left")),
    toSkillGrade(oldestFirst.find((point) => point.side === "right")),
  );
}

// "Competent", "Not legal", "No concept" or "Not rated".
export function skillGradeLabel(grade: SkillGrade): string {
  if (grade === null) return "Not rated";
  if (grade === "not_legal") return "Not legal";
  if (grade === "no_concept") return "No concept";
  return levelName(grade);
}

// The nine skill groups with how many skills each has, for a swimmer with no
// ratings yet. Rollup skills are worked out from others, so they don't count.
export function groupTotals(
  categories: ParentSkillCategoryWithSkills[],
): Array<{ name: string; totalCount: number }> {
  const countedSlugs = new Set(
    categories.flatMap((category) =>
      category.skills.filter((skill) => skill.type !== "rollup").map((skill) => skill.slug),
    ),
  );
  return SCREEN_SLUGS.map((screenSlug) => ({
    name: PROGRESS_GROUP_LABELS[screenSlug],
    totalCount: uniqueScreenSkillSlugs(screenSlug).filter((slug) => countedSlugs.has(slug)).length,
  }));
}

// ── Chart labels ─────────────────────────────────────────────────────────────

// Picks which x-axis labels to draw so none touch. The last one always shows.
export function spacedLabels<Label extends { x: number }>(labels: Label[], minGap: number): Label[] {
  const last = labels[labels.length - 1];
  if (!last) return [];
  const kept: Label[] = [];
  for (const label of labels.slice(0, -1)) {
    const previous = kept[kept.length - 1];
    const clearsPrevious = previous === undefined || label.x - previous.x >= minGap;
    if (clearsPrevious && last.x - label.x >= minGap) kept.push(label);
  }
  return [...kept, last];
}
