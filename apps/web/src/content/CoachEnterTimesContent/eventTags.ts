import {
  cutsForLevelsSet,
  cutsForQualifyingSet,
  formatSwimTime,
  type Course,
  type CutLookup,
  type CutLookupKey,
  type PersonalBest,
  type ResolvedSet,
  type Sex,
  type StandardAgeGroup,
  type StandardSetDetail,
} from "@swim-app/shared";

import type { EventRow, SwimEvent } from "./eventRows";

export interface EventTag {
  tone: "pb" | "cut" | "neutral" | "dq";
  label: string;
}

// Everything the live tags need to know about one swimmer at this meet.
export interface SwimmerCutContext {
  course: Course;
  sex: Sex;
  // Null when the swimmer is outside every bracket in the set.
  ageGroup: StandardAgeGroup | null;
  set: ResolvedSet;
  cuts: CutLookup;
}

export function resolveSet(set: StandardSetDetail): ResolvedSet {
  return {
    id: set.id,
    key: set.key,
    kind: set.kind,
    levels: set.levels.map(({ id, name, displayOrder }) => ({
      id,
      name,
      displayOrder,
    })),
    ageGroups: set.ageGroups.map(({ id, key, label, minAge, maxAge }) => ({
      id,
      key,
      label,
      minAge,
      maxAge,
    })),
  };
}

function cutLookupKey(key: CutLookupKey): string {
  return [
    key.ageGroupId,
    key.eventDistance,
    key.eventStroke,
    key.course,
    key.sex,
    key.levelId,
  ].join("|");
}

export function buildCutLookup(set: StandardSetDetail): CutLookup {
  const times = new Map(
    set.cuts.map((cut) => [cutLookupKey(cut), cut.cutTimeHundredths]),
  );
  return { get: (key) => times.get(cutLookupKey(key)) };
}

// "1.32", or "1:02.10" for a minute and up.
function formatGap(hundredths: number): string {
  return hundredths >= 6000
    ? formatSwimTime(hundredths)
    : (hundredths / 100).toFixed(2);
}

function pbTag(
  timeHundredths: number,
  bestBefore: PersonalBest | null,
): EventTag {
  if (bestBefore === null) return { tone: "pb", label: "PB, first time swum" };
  const gap = timeHundredths - bestBefore.timeHundredths;
  if (gap < 0) return { tone: "pb", label: `PB, ${formatGap(-gap)} faster` };
  if (gap === 0)
    return { tone: "neutral", label: `Matches PB ${bestBefore.timeString}` };
  return {
    tone: "neutral",
    label: `${formatGap(gap)} off PB ${bestBefore.timeString}`,
  };
}

function cutTag(
  event: SwimEvent,
  timeHundredths: number,
  bestBefore: PersonalBest | null,
  context: SwimmerCutContext,
): EventTag | null {
  if (context.ageGroup === null) return null;
  const common = { ...event, ...context, ageGroup: context.ageGroup };

  if (context.set.kind === "levels") {
    const current = cutsForLevelsSet({
      ...common,
      pbHundredths: timeHundredths,
    });
    const previousOrder =
      bestBefore === null
        ? 0
        : (cutsForLevelsSet({
            ...common,
            pbHundredths: bestBefore.timeHundredths,
          }).reached?.displayOrder ?? 0);
    if (
      current.reached !== null &&
      current.reached.displayOrder > previousOrder
    ) {
      return { tone: "cut", label: `New ${current.reached.name} cut` };
    }
    if (current.next === null) return null;
    return {
      tone: "neutral",
      label: `${current.next.secondsAway.toFixed(2)} to ${current.next.level.name}`,
    };
  }

  const current = cutsForQualifyingSet({
    ...common,
    pbHundredths: timeHundredths,
  });
  if (current.cut === null) return null;
  const levelName = current.cut.level.name;
  if (!current.qualified) {
    return current.secondsAway === null
      ? null
      : {
          tone: "neutral",
          label: `${current.secondsAway.toFixed(2)} to ${levelName}`,
        };
  }
  const wasQualified =
    bestBefore !== null &&
    cutsForQualifyingSet({ ...common, pbHundredths: bestBefore.timeHundredths })
      .qualified;
  return wasQualified ? null : { tone: "cut", label: `New ${levelName} cut` };
}

// The tags under a row, recomputed as the coach types.
export function eventTags(
  row: Pick<EventRow, "event" | "timeHundredths" | "isDq">,
  bestBefore: PersonalBest | null,
  context: SwimmerCutContext,
): EventTag[] {
  if (row.isDq) return [{ tone: "dq", label: "DQ, doesn't count" }];
  if (row.event === null || row.timeHundredths === null) return [];
  const cut = cutTag(row.event, row.timeHundredths, bestBefore, context);
  return [
    pbTag(row.timeHundredths, bestBefore),
    ...(cut === null ? [] : [cut]),
  ];
}
