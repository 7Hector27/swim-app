import type { MeetResultClosestCut } from "@swim-app/shared";

export interface ClosestCutCandidate extends MeetResultClosestCut {
  hadNextCutBefore: boolean;
}

const SHOWN = 3;

// The swimmers nearest to their next cut at this meet, one event each. A cut
// they already reached before the meet isn't something to aim for.
export function closestToCut(
  candidates: readonly ClosestCutCandidate[],
): MeetResultClosestCut[] {
  const bySwimmer = new Map<string, MeetResultClosestCut>();
  for (const { hadNextCutBefore, ...candidate } of candidates) {
    if (hadNextCutBefore) continue;
    const nearest = bySwimmer.get(candidate.swimmerId);
    if (nearest === undefined || candidate.secondsAway < nearest.secondsAway) {
      bySwimmer.set(candidate.swimmerId, candidate);
    }
  }
  return [...bySwimmer.values()]
    .sort((left, right) => left.secondsAway - right.secondsAway)
    .slice(0, SHOWN);
}
