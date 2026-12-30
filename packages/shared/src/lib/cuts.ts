import type { Course, SwimStroke } from "../schemas/meets";
import type { Sex } from "../schemas/swimmer";

export type SetKind = "levels" | "qualifying";

export interface Level {
  id: string;
  name: string;
  displayOrder: number;
}

export interface AgeGroup {
  id: string;
  key: string;
  label: string;
  minAge: number | null;
  maxAge: number | null;
}

export interface ResolvedSet {
  id: string;
  key: string;
  kind: SetKind;
  levels: Level[];
  ageGroups: AgeGroup[];
}

export interface CutLookupKey {
  ageGroupId: string;
  eventDistance: number;
  eventStroke: SwimStroke;
  course: Course;
  sex: Sex;
  levelId: string;
}

export interface CutLookup {
  get(key: CutLookupKey): number | undefined;
}

export interface LevelsNext {
  level: Level;
  cutHundredths: number;
  secondsAway: number;
  percentAway: number;
}

export interface LevelsResult {
  reached: Level | null;
  next: LevelsNext | null;
}

export interface QualifyingResult {
  cut: { level: Level; cutHundredths: number } | null;
  qualified: boolean;
  secondsAway: number | null;
  percentAway: number | null;
}

export interface FocusEvent {
  setId: string;
  eventDistance: number;
  eventStroke: SwimStroke;
  course: Course;
  label: string;
  secondsAway: number;
  percentAway: number;
}

export interface AgingUpEntry {
  swimmerId: string;
  current: AgeGroup;
  next: AgeGroup;
  birthday: string;
}

export function ageOnDate(birthDate: string, onDate: string): number {
  const by = Number(birthDate.slice(0, 4));
  const bm = Number(birthDate.slice(5, 7));
  const bd = Number(birthDate.slice(8, 10));
  const ty = Number(onDate.slice(0, 4));
  const tm = Number(onDate.slice(5, 7));
  const td = Number(onDate.slice(8, 10));
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age--;
  return age;
}

function matchesBracket(age: number, group: AgeGroup): boolean {
  if (group.minAge !== null && age < group.minAge) return false;
  if (group.maxAge !== null && age > group.maxAge) return false;
  return true;
}

function ageGroupForAge(age: number, set: ResolvedSet): AgeGroup | null {
  for (const group of set.ageGroups) {
    if (matchesBracket(age, group)) return group;
  }
  return null;
}

export function ageGroupForSwimmer(
  birthDate: string,
  meetStartDate: string,
  set: ResolvedSet,
): AgeGroup | null {
  const age = ageOnDate(birthDate, meetStartDate);
  return ageGroupForAge(age, set);
}

function gapInSeconds(pbHundredths: number, cutHundredths: number): number {
  return (pbHundredths - cutHundredths) / 100;
}

function gapInPercent(pbHundredths: number, cutHundredths: number): number {
  return ((pbHundredths - cutHundredths) / pbHundredths) * 100;
}

// The fastest cut a time makes, as an index into an event's ladder (slowest cut
// first). -1 when it makes none. The Times tab and Achievements both use this,
// so they always agree on which cuts a swimmer has.
export function reachedCutIndex(
  ladder: readonly { cutHundredths: number }[],
  timeHundredths: number,
): number {
  const firstMissed = ladder.findIndex((cut) => timeHundredths > cut.cutHundredths);
  return (firstMissed === -1 ? ladder.length : firstMissed) - 1;
}

export function cutsForLevelsSet(input: {
  pbHundredths: number;
  ageGroup: AgeGroup;
  eventDistance: number;
  eventStroke: SwimStroke;
  course: Course;
  sex: Sex;
  set: ResolvedSet;
  cuts: CutLookup;
}): LevelsResult {
  const { pbHundredths, ageGroup, eventDistance, eventStroke, course, sex, set, cuts } = input;
  const levels = [...set.levels].sort((a, b) => a.displayOrder - b.displayOrder);

  let reached: Level | null = null;
  let next: LevelsNext | null = null;

  for (const level of levels) {
    const cutHundredths = cuts.get({
      ageGroupId: ageGroup.id,
      eventDistance,
      eventStroke,
      course,
      sex,
      levelId: level.id,
    });
    if (cutHundredths === undefined) continue;
    if (pbHundredths <= cutHundredths) {
      reached = level;
    } else {
      next = {
        level,
        cutHundredths,
        secondsAway: gapInSeconds(pbHundredths, cutHundredths),
        percentAway: gapInPercent(pbHundredths, cutHundredths),
      };
      break;
    }
  }

  return { reached, next };
}

export function cutsForQualifyingSet(input: {
  pbHundredths: number;
  ageGroup: AgeGroup;
  eventDistance: number;
  eventStroke: SwimStroke;
  course: Course;
  sex: Sex;
  set: ResolvedSet;
  cuts: CutLookup;
}): QualifyingResult {
  const { pbHundredths, ageGroup, eventDistance, eventStroke, course, sex, set, cuts } = input;
  const level = [...set.levels].sort((a, b) => a.displayOrder - b.displayOrder)[0];
  if (!level) {
    return { cut: null, qualified: false, secondsAway: null, percentAway: null };
  }
  const cutHundredths = cuts.get({
    ageGroupId: ageGroup.id,
    eventDistance,
    eventStroke,
    course,
    sex,
    levelId: level.id,
  });
  if (cutHundredths === undefined) {
    return { cut: null, qualified: false, secondsAway: null, percentAway: null };
  }
  const qualified = pbHundredths <= cutHundredths;
  return {
    cut: { level, cutHundredths },
    qualified,
    secondsAway: qualified ? null : gapInSeconds(pbHundredths, cutHundredths),
    percentAway: qualified ? null : gapInPercent(pbHundredths, cutHundredths),
  };
}

export function focusEventsForSwimmer(input: {
  pbsByEvent: Array<{
    eventDistance: number;
    eventStroke: SwimStroke;
    course: Course;
    pbHundredths: number;
  }>;
  swimmer: { sex: Sex; birthDate: string };
  meetStartDate: string;
  sets: ResolvedSet[];
  cutsBySet: Map<string, CutLookup>;
  n?: 2 | 3;
}): FocusEvent[] {
  const { pbsByEvent, swimmer, meetStartDate, sets, cutsBySet, n = 3 } = input;
  const candidates: FocusEvent[] = [];

  for (const set of sets) {
    const lookup = cutsBySet.get(set.id);
    if (!lookup) continue;
    const ageGroup = ageGroupForSwimmer(swimmer.birthDate, meetStartDate, set);
    if (!ageGroup) continue;

    for (const pb of pbsByEvent) {
      const common = {
        pbHundredths: pb.pbHundredths,
        ageGroup,
        eventDistance: pb.eventDistance,
        eventStroke: pb.eventStroke,
        course: pb.course,
        sex: swimmer.sex,
        set,
        cuts: lookup,
      };
      if (set.kind === "levels") {
        const result = cutsForLevelsSet(common);
        if (result.next) {
          candidates.push({
            setId: set.id,
            eventDistance: pb.eventDistance,
            eventStroke: pb.eventStroke,
            course: pb.course,
            label: `${result.next.secondsAway.toFixed(2)} s to ${result.next.level.name}`,
            secondsAway: result.next.secondsAway,
            percentAway: result.next.percentAway,
          });
        }
      } else {
        const result = cutsForQualifyingSet(common);
        if (
          !result.qualified &&
          result.cut &&
          result.secondsAway !== null &&
          result.percentAway !== null
        ) {
          candidates.push({
            setId: set.id,
            eventDistance: pb.eventDistance,
            eventStroke: pb.eventStroke,
            course: pb.course,
            label: `${result.secondsAway.toFixed(2)} s to ${result.cut.level.name}`,
            secondsAway: result.secondsAway,
            percentAway: result.percentAway,
          });
        }
      }
    }
  }

  candidates.sort((a, b) => {
    if (a.percentAway !== b.percentAway) return a.percentAway - b.percentAway;
    return a.eventDistance - b.eventDistance;
  });
  return candidates.slice(0, n);
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function nextBirthdayAfter(birthDate: string, afterDate: string): string {
  const bm = birthDate.slice(5, 7);
  const bd = birthDate.slice(8, 10);
  const afterYear = Number(afterDate.slice(0, 4));
  const curAge = ageOnDate(birthDate, afterDate);
  for (let y = afterYear; y <= afterYear + 2; y++) {
    let candidate = `${y}-${bm}-${bd}`;
    if (bm === "02" && bd === "29" && !isLeapYear(y)) {
      candidate = `${y}-03-01`;
    }
    if (ageOnDate(birthDate, candidate) > curAge) return candidate;
  }
  return `${afterYear + 1}-${bm}-${bd}`;
}

export function agingUpSoon(input: {
  swimmers: Array<{ id: string; birthDate: string }>;
  set: ResolvedSet;
  today: string;
  windowDays?: number;
}): AgingUpEntry[] {
  const { swimmers, set, today, windowDays = 60 } = input;
  const endDate = addDays(today, windowDays);
  const results: AgingUpEntry[] = [];

  for (const swimmer of swimmers) {
    const todayAge = ageOnDate(swimmer.birthDate, today);
    const endAge = ageOnDate(swimmer.birthDate, endDate);
    if (endAge === todayAge) continue;
    const current = ageGroupForAge(todayAge, set);
    const next = ageGroupForAge(endAge, set);
    if (!current || !next) continue;
    if (current.id === next.id) continue;
    const birthday = nextBirthdayAfter(swimmer.birthDate, today);
    if (birthday > endDate) continue;
    results.push({ swimmerId: swimmer.id, current, next, birthday });
  }

  return results;
}
