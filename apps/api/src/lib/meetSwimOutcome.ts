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
  isPbAtThisMeet: boolean;
  isNewCut: boolean;
  reachedLevelName: string | null;
  isNewLevelAtThisMeet: boolean;
  nextLevelName: string | null;
  nextLevelSecondsAway: number | null;
  qualifiedLevelName: string | null;
  isNewlyQualifiedAtThisMeet: boolean;
  secondsAwayToQualify: number | null;
  reachedOrder: number;
  previousOrder: number;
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
    isPbAtThisMeet: false,
    isNewCut: false,
    reachedLevelName: null,
    isNewLevelAtThisMeet: false,
    nextLevelName: null,
    nextLevelSecondsAway: null,
    qualifiedLevelName: null,
    isNewlyQualifiedAtThisMeet: false,
    secondsAwayToQualify: null,
    reachedOrder: 0,
    previousOrder: 0,
  };
  if (swim.isDq || swim.timeHundredths === null) return outcome;

  outcome.isPbAtThisMeet =
    bestBeforeHundredths === null || swim.timeHundredths < bestBeforeHundredths;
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
    outcome.reachedLevelName = current.reached?.name ?? null;
    outcome.reachedOrder = current.reached?.displayOrder ?? 0;
    outcome.previousOrder = previous?.reached?.displayOrder ?? 0;
    outcome.isNewLevelAtThisMeet = outcome.reachedOrder > outcome.previousOrder;
    outcome.nextLevelName = current.next?.level.name ?? null;
    outcome.nextLevelSecondsAway = current.next?.secondsAway ?? null;
  } else {
    const current = cutsForQualifyingSet({
      ...common,
      pbHundredths: swim.timeHundredths,
    });
    const wasQualified =
      bestBeforeHundredths !== null &&
      cutsForQualifyingSet({ ...common, pbHundredths: bestBeforeHundredths })
        .qualified;
    if (current.qualified && current.cut !== null) {
      outcome.qualifiedLevelName = current.cut.level.name;
      outcome.isNewlyQualifiedAtThisMeet = !wasQualified;
    } else if (current.cut !== null) {
      outcome.secondsAwayToQualify = current.secondsAway;
    }
  }
  outcome.isNewCut =
    outcome.isNewLevelAtThisMeet || outcome.isNewlyQualifiedAtThisMeet;
  return outcome;
}
