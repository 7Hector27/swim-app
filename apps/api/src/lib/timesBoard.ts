import {
  ageGroupForSwimmer,
  ageOnDate,
  cutsForLevelsSet,
  cutsForQualifyingSet,
  formatSwimTime,
  swimmerAgeGroupOn,
  swimmerAgeGroups,
  type Course,
  type CutLookup,
  type ResolvedSet,
  type Sex,
  type StandardAgeGroup,
  type SwimStroke,
  type TimesBoardAgeGroup,
  type TimesBoardBest,
  type TimesBoardNewCut,
  type TimesBoardNextCut,
  type TimesBoardRange,
} from "@swim-app/shared";

import { bestBeforeMeet, meetSwimOutcome } from "./meetSwimOutcome";

export interface BoardSwimmer {
  id: string;
  firstName: string;
  lastName: string;
  birthDate: string;
  sex: Sex;
}

// A legal meet swim; DQs are filtered out before they get here.
export interface BoardSwim {
  swimId: string;
  swimmerId: string;
  meetId: string | null;
  meetName: string | null;
  meetStartDate: string | null;
  eventDistance: number;
  eventStroke: SwimStroke;
  course: Course;
  timeHundredths: number;
  swumOn: string;
}

export interface BoardStandards {
  set: ResolvedSet;
  cuts: CutLookup;
}

export const RECENT_NEW_CUTS_SHOWN = 5;

const STROKE_LABELS: Record<SwimStroke, string> = {
  free: "Free",
  back: "Back",
  breast: "Breast",
  fly: "Fly",
  im: "IM",
};

export function sexAgeGroupLabel(sex: Sex, ageGroupLabel: string): string {
  return `${sex === "female" ? "Girls" : "Boys"} ${ageGroupLabel}`;
}

function monthsBefore(dateIso: string, months: number): string {
  const [year, month, day] = dateIso.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  // Day 0 of the next month is the last day of this one, so May 31 minus
  // three months is Feb 28 and not Mar 3.
  const lastDay = new Date(Date.UTC(year, month - months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 - months, Math.min(day, lastDay)))
    .toISOString()
    .slice(0, 10);
}

// The first day a range covers; null means all time.
export function rangeStart(
  range: TimesBoardRange,
  today: string,
): string | null {
  switch (range) {
    case "30d":
      return new Date(Date.parse(`${today}T00:00:00Z`) - 30 * 86_400_000)
        .toISOString()
        .slice(0, 10);
    case "3m":
      return monthsBefore(today, 3);
    case "12m":
      return monthsBefore(today, 12);
    case "all":
      return null;
  }
}

function groupByEvent(swims: readonly BoardSwim[]): BoardSwim[][] {
  const byEvent = new Map<string, BoardSwim[]>();
  for (const swim of swims) {
    const key = [
      swim.swimmerId,
      swim.eventDistance,
      swim.eventStroke,
      swim.course,
    ].join("|");
    const eventSwims = byEvent.get(key);
    if (eventSwims) eventSwims.push(swim);
    else byEvent.set(key, [swim]);
  }
  return [...byEvent.values()];
}

// New cuts since `since` and PBs at the latest meet. Each swim is judged the
// way the meet pages judge it, so the numbers add up to theirs.
export function boardResults(input: {
  swims: readonly BoardSwim[];
  swimmersById: ReadonlyMap<string, BoardSwimmer>;
  standards: BoardStandards;
  since: string | null;
  latestMeetId: string | null;
}): { newCuts: TimesBoardNewCut[]; latestMeetPbCount: number } {
  const { swims, swimmersById, standards, since, latestMeetId } = input;
  const newCuts: TimesBoardNewCut[] = [];
  let latestMeetPbCount = 0;

  for (const eventSwims of groupByEvent(swims)) {
    const swimmer = swimmersById.get(eventSwims[0]!.swimmerId);
    if (!swimmer) continue;
    for (const swim of eventSwims) {
      const startDate = swim.meetStartDate ?? swim.swumOn;
      const outcome = meetSwimOutcome({
        swim: { ...swim, isDq: false },
        bestBeforeHundredths: bestBeforeMeet(eventSwims, {
          id: swim.meetId,
          startDate,
        }),
        ageGroup: ageGroupForSwimmer(swimmer.birthDate, startDate, standards.set),
        sex: swimmer.sex,
        set: standards.set,
        cuts: standards.cuts,
      });
      if (outcome.isPb && latestMeetId !== null && swim.meetId === latestMeetId) {
        latestMeetPbCount += 1;
      }
      if (
        outcome.isNewCut &&
        outcome.cutName !== null &&
        (since === null || swim.swumOn >= since)
      ) {
        newCuts.push({
          swimId: swim.swimId,
          swimmerId: swimmer.id,
          firstName: swimmer.firstName,
          lastName: swimmer.lastName,
          eventDistance: swim.eventDistance,
          eventStroke: swim.eventStroke,
          swumOn: swim.swumOn,
          cutName: outcome.cutName,
        });
      }
    }
  }

  newCuts.sort(
    (left, right) =>
      right.swumOn.localeCompare(left.swumOn) ||
      left.lastName.localeCompare(right.lastName) ||
      left.firstName.localeCompare(right.firstName) ||
      left.swimId.localeCompare(right.swimId),
  );
  return { newCuts, latestMeetPbCount };
}

function clampPercent(percent: number): number {
  return Math.max(0, Math.min(100, percent));
}

function cutProgress(input: {
  swim: BoardSwim;
  sex: Sex;
  ageGroup: StandardAgeGroup;
  standards: BoardStandards;
}): { cutName: string | null; nextCut: TimesBoardNextCut | null } {
  const { swim, sex, ageGroup, standards } = input;
  const { set, cuts } = standards;
  const event = {
    ageGroup,
    eventDistance: swim.eventDistance,
    eventStroke: swim.eventStroke,
    course: swim.course,
    sex,
  };
  // With no cut to start from, progress is how close the time is to the first.
  const progressFromNothing = (cutHundredths: number): number =>
    clampPercent((cutHundredths / swim.timeHundredths) * 100);

  if (set.kind === "qualifying") {
    const { cut, qualified, secondsAway } = cutsForQualifyingSet({
      ...event,
      pbHundredths: swim.timeHundredths,
      set,
      cuts,
    });
    if (cut === null) return { cutName: null, nextCut: null };
    if (qualified || secondsAway === null) {
      return { cutName: cut.level.name, nextCut: null };
    }
    return {
      cutName: null,
      nextCut: {
        name: cut.level.name,
        secondsAway,
        progressPercent: progressFromNothing(cut.cutHundredths),
      },
    };
  }

  const { reached, next } = cutsForLevelsSet({
    ...event,
    pbHundredths: swim.timeHundredths,
    set,
    cuts,
  });
  if (next === null) return { cutName: reached?.name ?? null, nextCut: null };
  const reachedHundredths =
    reached === null
      ? undefined
      : cuts.get({ ...event, ageGroupId: ageGroup.id, levelId: reached.id });
  return {
    cutName: reached?.name ?? null,
    nextCut: {
      name: next.level.name,
      secondsAway: next.secondsAway,
      progressPercent:
        reachedHundredths === undefined
          ? progressFromNothing(next.cutHundredths)
          : clampPercent(
              ((reachedHundredths - swim.timeHundredths) /
                (reachedHundredths - next.cutHundredths)) *
                100,
            ),
    },
  };
}

// The first time a swimmer went their fastest.
function fastestSwim(eventSwims: readonly BoardSwim[]): BoardSwim {
  return eventSwims.reduce((fastest, swim) =>
    swim.timeHundredths < fastest.timeHundredths ||
    (swim.timeHundredths === fastest.timeHundredths &&
      swim.swumOn < fastest.swumOn)
      ? swim
      : fastest,
  );
}

// Every swimmer's best in every event they swam, measured against the cuts for
// their age today. Swimmers too old for the set are left out.
export function boardBests(input: {
  swims: readonly BoardSwim[];
  swimmersById: ReadonlyMap<string, BoardSwimmer>;
  standards: BoardStandards;
  today: string;
}): TimesBoardBest[] {
  const { swims, swimmersById, standards, today } = input;
  return groupByEvent(swims).flatMap((eventSwims) => {
    const swim = fastestSwim(eventSwims);
    const swimmer = swimmersById.get(swim.swimmerId);
    if (!swimmer) return [];
    const group = swimmerAgeGroupOn(
      swimmer.birthDate,
      today,
      standards.set.ageGroups,
    );
    if (group === null) return [];
    return [
      {
        swimmerId: swimmer.id,
        firstName: swimmer.firstName,
        lastName: swimmer.lastName,
        age: ageOnDate(swimmer.birthDate, today),
        ageGroup: boardAgeGroup(swimmer.sex, group),
        eventDistance: swim.eventDistance,
        eventStroke: swim.eventStroke,
        course: swim.course,
        timeHundredths: swim.timeHundredths,
        meetName: swim.meetName,
        swumOn: swim.swumOn,
        ...cutProgress({
          swim,
          sex: swimmer.sex,
          ageGroup: group.standard,
          standards,
        }),
      },
    ];
  });
}

function boardAgeGroup(
  sex: Sex,
  group: { key: string; label: string },
): TimesBoardAgeGroup {
  return {
    key: `${sex}:${group.key}`,
    label: sexAgeGroupLabel(sex, group.label),
  };
}

export function ageGroupsWithBests(
  set: ResolvedSet,
  bests: readonly TimesBoardBest[],
): TimesBoardAgeGroup[] {
  const present = new Set(bests.map((best) => best.ageGroup.key));
  const groups = swimmerAgeGroups(set.ageGroups);
  return (["female", "male"] as const)
    .flatMap((sex) => groups.map((group) => boardAgeGroup(sex, group)))
    .filter((group) => present.has(group.key));
}

export function swimmersWithinOneSecond(
  bests: readonly TimesBoardBest[],
): number {
  return new Set(
    bests
      .filter((best) => best.nextCut !== null && best.nextCut.secondsAway <= 1)
      .map((best) => best.swimmerId),
  ).size;
}

// What a swimmer's birthday does to the cut they are closest to.
export function agingUpNote(input: {
  swimmer: BoardSwimmer;
  bests: readonly TimesBoardBest[];
  standards: BoardStandards;
  current: StandardAgeGroup;
  next: StandardAgeGroup;
}): string | null {
  const { swimmer, bests, standards, current, next } = input;
  let closest: { best: TimesBoardBest; nextCut: TimesBoardNextCut } | null =
    null;
  for (const best of bests) {
    if (best.swimmerId !== swimmer.id || best.nextCut === null) continue;
    if (
      closest === null ||
      best.nextCut.secondsAway < closest.nextCut.secondsAway
    ) {
      closest = { best, nextCut: best.nextCut };
    }
  }
  if (closest === null) return null;

  const { best, nextCut } = closest;
  const level = standards.set.levels.find(
    (option) => option.name === nextCut.name,
  );
  if (!level) return null;
  const cutIn = (ageGroup: StandardAgeGroup): number | undefined =>
    standards.cuts.get({
      ageGroupId: ageGroup.id,
      eventDistance: best.eventDistance,
      eventStroke: best.eventStroke,
      course: best.course,
      sex: swimmer.sex,
      levelId: level.id,
    });
  const cutNow = cutIn(current);
  const cutAfter = cutIn(next);
  const event = `${best.eventDistance} ${STROKE_LABELS[best.eventStroke]}`;
  if (cutNow === undefined || cutAfter === undefined || cutNow === cutAfter) {
    return `Get ${nextCut.name} in ${event} before then`;
  }
  return `${event} ${nextCut.name} cut moves from ${formatSwimTime(cutNow)} to ${formatSwimTime(cutAfter)}`;
}
