import {
  cutsForLevelsSet,
  cutsForQualifyingSet,
  type Course,
  type CutLookup,
  type ResolvedSet,
  type Sex,
  type StandardAgeGroup,
  type SwimStroke,
} from "@swim-app/shared";

export interface OutcomeSwim {
  eventDistance: number;
  eventStroke: SwimStroke;
  course: Course;
  timeHundredths: number | null;
  isDq: boolean;
}

export interface MeetSwimOutcome {
  // A first swim has nothing to beat, so it is counted apart from PBs.
  isFirstSwim: boolean;
  isPb: boolean;
  isNewCut: boolean;
  // The best cut this swim reached, and the one after it.
  cutName: string | null;
  nextCutName: string | null;
  nextCutSecondsAway: number | null;
  // A faster swim before the meet already reached the next cut.
  hadNextCutBefore: boolean;
}

export interface MeetOutcomeCounts {
  pbCount: number;
  newCutCount: number;
  firstSwimCount: number;
}

// The best time the swimmer brought into a meet, from every legal swim in the
// same event and course. Null when they had none.
export function bestBeforeMeet(
  eventSwims: readonly {
    meetId: string | null;
    swumOn: string;
    timeHundredths: number | null;
  }[],
  meet: { id: string | null; startDate: string },
): number | null {
  const times = eventSwims.flatMap((swim) =>
    (swim.meetId === null || swim.meetId !== meet.id) &&
    swim.swumOn < meet.startDate &&
    swim.timeHundredths !== null
      ? [swim.timeHundredths]
      : [],
  );
  return times.length === 0 ? null : Math.min(...times);
}

// What one swim achieved against the best the swimmer brought into the meet.
// Shared by the results page and the meets list so their counts always agree.
export function meetSwimOutcome(input: {
  swim: OutcomeSwim;
  bestBeforeHundredths: number | null;
  ageGroup: StandardAgeGroup | null;
  sex: Sex;
  set: ResolvedSet;
  cuts: CutLookup;
}): MeetSwimOutcome {
  const { swim, bestBeforeHundredths, ageGroup, sex, set, cuts } = input;
  const outcome: MeetSwimOutcome = {
    isFirstSwim: false,
    isPb: false,
    isNewCut: false,
    cutName: null,
    nextCutName: null,
    nextCutSecondsAway: null,
    hadNextCutBefore: false,
  };
  if (swim.isDq || swim.timeHundredths === null) return outcome;

  outcome.isFirstSwim = bestBeforeHundredths === null;
  outcome.isPb =
    bestBeforeHundredths !== null && swim.timeHundredths < bestBeforeHundredths;
  if (ageGroup === null) return outcome;

  const common = {
    ageGroup,
    eventDistance: swim.eventDistance,
    eventStroke: swim.eventStroke,
    course: swim.course,
    sex,
    set,
    cuts,
  };

  if (set.kind === "levels") {
    const current = cutsForLevelsSet({
      ...common,
      pbHundredths: swim.timeHundredths,
    });
    const previous =
      bestBeforeHundredths === null
        ? null
        : cutsForLevelsSet({ ...common, pbHundredths: bestBeforeHundredths });
    const reachedOrder = current.reached?.displayOrder ?? 0;
    const previousOrder = previous?.reached?.displayOrder ?? 0;
    outcome.cutName = current.reached?.name ?? null;
    outcome.isNewCut = reachedOrder > previousOrder;
    outcome.nextCutName = current.next?.level.name ?? null;
    outcome.nextCutSecondsAway = current.next?.secondsAway ?? null;
    outcome.hadNextCutBefore =
      current.next !== null && previousOrder >= current.next.level.displayOrder;
    return outcome;
  }

  const current = cutsForQualifyingSet({
    ...common,
    pbHundredths: swim.timeHundredths,
  });
  if (current.cut === null) return outcome;
  const wasQualified =
    bestBeforeHundredths !== null &&
    cutsForQualifyingSet({ ...common, pbHundredths: bestBeforeHundredths })
      .qualified;
  if (current.qualified) {
    outcome.cutName = current.cut.level.name;
    outcome.isNewCut = !wasQualified;
  } else {
    outcome.nextCutName = current.cut.level.name;
    outcome.nextCutSecondsAway = current.secondsAway;
    outcome.hadNextCutBefore = wasQualified;
  }
  return outcome;
}

export function countOutcomes(
  outcomes: readonly Pick<
    MeetSwimOutcome,
    "isPb" | "isNewCut" | "isFirstSwim"
  >[],
): MeetOutcomeCounts {
  return {
    pbCount: outcomes.filter((outcome) => outcome.isPb).length,
    newCutCount: outcomes.filter((outcome) => outcome.isNewCut).length,
    firstSwimCount: outcomes.filter((outcome) => outcome.isFirstSwim).length,
  };
}
