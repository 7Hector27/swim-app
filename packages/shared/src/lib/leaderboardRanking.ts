import type { MotivationalStandardName } from "../schemas/leaderboard";
import type { LeaderboardRanking } from "./leaderboardBoards";
import { reachedCutIndex } from "./cuts";

export interface LeaderboardCut {
  name: MotivationalStandardName;
  cutHundredths: number;
}

export interface RankableSwim {
  timeHundredths: number;
  // The swimmer's own cuts for this event, slowest first. Empty when none
  // are published.
  cuts: readonly LeaderboardCut[];
}

export interface CutStanding {
  cut: MotivationalStandardName | null;
  // How far past the reached cut, as a percent of it. Null below the first cut.
  percentPastCut: number | null;
  // How far from the first cut. Null once a cut is reached or none exist.
  percentToFirstCut: number | null;
}

export type RankedSwim<T extends RankableSwim> = T &
  CutStanding & { rank: number };

function reachedIndexOf(swim: RankableSwim): number {
  return reachedCutIndex(swim.cuts, swim.timeHundredths);
}

export function cutStanding(swim: RankableSwim): CutStanding {
  const reached = swim.cuts[reachedIndexOf(swim)];
  if (reached) {
    return {
      cut: reached.name,
      percentPastCut:
        ((reached.cutHundredths - swim.timeHundredths) /
          reached.cutHundredths) *
        100,
      percentToFirstCut: null,
    };
  }
  const first = swim.cuts[0];
  return {
    cut: null,
    percentPastCut: null,
    percentToFirstCut: first
      ? ((swim.timeHundredths - first.cutHundredths) / first.cutHundredths) *
        100
      : null,
  };
}

// Negative when `left` ranks higher; 0 is a tie.
function compareByCuts(left: RankableSwim, right: RankableSwim): number {
  const indexDifference = reachedIndexOf(right) - reachedIndexOf(left);
  if (indexDifference !== 0) return indexDifference;
  const leftStanding = cutStanding(left);
  const rightStanding = cutStanding(right);
  if (
    leftStanding.percentPastCut !== null &&
    rightStanding.percentPastCut !== null
  ) {
    return rightStanding.percentPastCut - leftStanding.percentPastCut;
  }
  return (
    (leftStanding.percentToFirstCut ?? 0) -
    (rightStanding.percentToFirstCut ?? 0)
  );
}

// The single ranking rule for every leaderboard.
//   "cuts": highest cut reached for the swimmer's own age and gender, then
//           percent past it. Swimmers below the first cut come last, closest
//           first. Swims with no published cuts can't be compared, so they
//           are left out.
//   "time": fastest first.
// Ties share a rank and the next rank is skipped (1, 1, 3).
export function rankLeaderboardSwims<T extends RankableSwim>(
  ranking: LeaderboardRanking,
  swims: readonly T[],
): RankedSwim<T>[] {
  const compare =
    ranking === "cuts"
      ? compareByCuts
      : (left: RankableSwim, right: RankableSwim) =>
          left.timeHundredths - right.timeHundredths;
  const sorted = swims
    .filter((swim) => ranking === "time" || swim.cuts.length > 0)
    .sort(compare);

  let rank = 1;
  return sorted.map((swim, index) => {
    const previous = sorted[index - 1];
    if (previous && compare(previous, swim) !== 0) rank = index + 1;
    return { ...swim, ...cutStanding(swim), rank };
  });
}

// ── The lanes ─────────────────────────────────────────────────────────────────

// Flag positions along the pool, as a fraction of its length.
const FIRST_FLAG_POSITION = 0.08;
const FLAG_SPACING = 0.168;
const SHORTEST_TRAIL = 0.03;
const LONGEST_TRAIL = 0.97;
// On the cuts board, this many percent past a cut nearly reaches the next flag.
const PERCENT_PER_FLAG = 8;
const LEADER_POSITION_WITHOUT_FLAGS = 0.86;

export function laneFlagPosition(cutIndex: number): number {
  return FIRST_FLAG_POSITION + cutIndex * FLAG_SPACING;
}

function clampTrail(position: number): number {
  return Math.min(LONGEST_TRAIL, Math.max(SHORTEST_TRAIL, position));
}

// Where a swimmer's marker sits, 0 (start) to 1 (wall). Never places a lower
// rank ahead of a higher one.
export function lanePosition(input: {
  ranking: LeaderboardRanking;
  swim: RankableSwim;
  leaderHundredths: number;
  // False when the list has no single set of flags to measure against.
  hasFlags: boolean;
}): number {
  const { ranking, swim, leaderHundredths, hasFlags } = input;
  const standing = cutStanding(swim);

  if (!hasFlags || swim.cuts.length === 0) {
    return clampTrail(
      LEADER_POSITION_WITHOUT_FLAGS *
        (1 - 2 * (swim.timeHundredths / leaderHundredths - 1)),
    );
  }

  if (standing.percentPastCut === null) {
    const percentAway = standing.percentToFirstCut ?? 0;
    return clampTrail(
      FIRST_FLAG_POSITION * (1 - Math.min(percentAway / 30, 1)),
    );
  }

  const reachedIndex = reachedIndexOf(swim);
  const reached = swim.cuts[reachedIndex]!;
  const next = swim.cuts[reachedIndex + 1];
  const fraction =
    ranking === "time" && next
      ? (reached.cutHundredths - swim.timeHundredths) /
        (reached.cutHundredths - next.cutHundredths)
      : Math.min(standing.percentPastCut / PERCENT_PER_FLAG, 0.95);
  return clampTrail(laneFlagPosition(reachedIndex) + fraction * FLAG_SPACING);
}
