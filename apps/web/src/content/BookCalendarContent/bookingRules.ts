import {
  ageOnDate,
  billableSwimmerCount,
  needsShortLesson,
  priceForLesson,
  SHORT_LESSON_MAX_AGE,
  SHORT_LESSON_MINUTES,
  type BatchPickState,
  type BatchPreviewPick,
  type LessonDurationMinutes,
  type PricedLessonGroup,
} from "@swim-app/shared";

const MAX_SWIMMERS_PER_LESSON = 4;

export interface NamedSwimmer {
  id: string;
  firstName: string;
  lastName: string;
  birthDate?: string;
}

// The name to show for each swimmer. First name alone unless two kids on the
// account share it, then the last name, then the age.
export function swimmerDisplayNames(
  swimmers: readonly NamedSwimmer[],
  today: string,
): Map<string, string> {
  const firstNameCounts = countBy(swimmers.map((swimmer) => swimmer.firstName));
  const fullNameCounts = countBy(swimmers.map(fullName));
  return new Map(
    swimmers.map((swimmer) => {
      if (firstNameCounts.get(swimmer.firstName) === 1) return [swimmer.id, swimmer.firstName];
      const isFullNameShared = (fullNameCounts.get(fullName(swimmer)) ?? 0) > 1;
      if (!isFullNameShared || swimmer.birthDate === undefined) {
        return [swimmer.id, fullName(swimmer)];
      }
      return [swimmer.id, `${fullName(swimmer)} (${ageOnDate(swimmer.birthDate, today)})`];
    }),
  );
}

function fullName(swimmer: NamedSwimmer): string {
  return `${swimmer.firstName} ${swimmer.lastName}`;
}

function countBy(values: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

export function lessonPriceCents(
  durationMinutes: LessonDurationMinutes,
  swimmerCount: number,
  alwaysChargeOneKidRate: boolean,
): number {
  return priceForLesson(
    durationMinutes,
    billableSwimmerCount(swimmerCount, alwaysChargeOneKidRate),
  );
}

// Lessons of the same length and group size counted together, which is how the
// add-credit request describes a booking.
export function groupLessons(
  lessons: readonly { durationMinutes: LessonDurationMinutes; swimmerCount: number }[],
  alwaysChargeOneKidRate: boolean,
): PricedLessonGroup[] {
  const groups = new Map<string, PricedLessonGroup>();
  for (const lesson of lessons) {
    if (lesson.swimmerCount === 0) continue;
    const swimmerCount = billableSwimmerCount(lesson.swimmerCount, alwaysChargeOneKidRate);
    const key = `${lesson.durationMinutes}x${swimmerCount}`;
    const existing = groups.get(key);
    groups.set(key, {
      durationMinutes: lesson.durationMinutes,
      swimmerCount,
      quantity: (existing?.quantity ?? 0) + 1,
    });
  }
  return [...groups.values()];
}

// Names of the picked swimmers young enough that the lesson has to be 30
// minutes on that date.
export function shortLessonSwimmerNames(
  swimmers: readonly { name: string; birthDate: string }[],
  lessonDate: string,
): string[] {
  return swimmers
    .filter((swimmer) => needsShortLesson(swimmer.birthDate, lessonDate))
    .map((swimmer) => swimmer.name);
}

export type BookingBlock = { kind: "group_size" | "young_group"; message: string };

// Why this group of swimmers can't be booked online, or null when it can.
export function bookingBlock(input: {
  swimmerCount: number;
  allowFourKidLessons: boolean;
  shortLessonNames: readonly string[];
}): BookingBlock | null {
  if (input.swimmerCount > MAX_SWIMMERS_PER_LESSON) {
    return {
      kind: "group_size",
      message: `Lessons are for up to ${MAX_SWIMMERS_PER_LESSON} swimmers. Contact Coach Jason for a bigger group.`,
    };
  }
  if (input.swimmerCount === MAX_SWIMMERS_PER_LESSON && !input.allowFourKidLessons) {
    return {
      kind: "group_size",
      message: `Contact Coach Jason to book ${MAX_SWIMMERS_PER_LESSON} swimmers together.`,
    };
  }
  const [youngName] = input.shortLessonNames;
  if (input.swimmerCount > 1 && youngName !== undefined) {
    return {
      kind: "young_group",
      message: `Swimmers ${SHORT_LESSON_MAX_AGE} and under have their own ${SHORT_LESSON_MINUTES} minute lessons. Book ${youngName} separately, or contact Coach Jason.`,
    };
  }
  return null;
}

export type ScheduleRowStatus = "checking" | "open" | "unavailable" | "skipped";

export interface ScheduleRow {
  startsAt: string;
  status: ScheduleRowStatus;
  state?: BatchPickState;
}

// One row per week of a recurring booking. A week is only "open" once the
// server has checked that exact date and time.
export function buildScheduleRows(input: {
  plannedStartsAt: readonly string[];
  overrides: ReadonlyMap<number, string>;
  skippedIndexes: ReadonlySet<number>;
  previewPicks: readonly Pick<BatchPreviewPick, "index" | "startsAt" | "state">[];
}): ScheduleRow[] {
  const previewByIndex = new Map(input.previewPicks.map((pick) => [pick.index, pick]));
  return input.plannedStartsAt.map((plannedStart, index) => {
    const startsAt = input.overrides.get(index) ?? plannedStart;
    if (input.skippedIndexes.has(index)) return { startsAt, status: "skipped" };
    const checked = previewByIndex.get(index);
    if (checked === undefined || !isSameInstant(checked.startsAt, startsAt)) {
      return { startsAt, status: "checking" };
    }
    if (checked.state === "available") return { startsAt, status: "open" };
    return { startsAt, status: "unavailable", state: checked.state };
  });
}

export function isSameInstant(first: string, second: string): boolean {
  return new Date(first).getTime() === new Date(second).getTime();
}
