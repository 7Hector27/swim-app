import type {
  ScoreHistoryLevelCounts,
  ScoreHistoryScreenGroupRollup,
} from "@swim-app/shared";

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
