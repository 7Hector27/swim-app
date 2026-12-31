import { formatSwimTime, type Course, type SwimStroke } from "@swim-app/shared";

const STROKE_LABEL: Record<SwimStroke, string> = {
  free: "Free",
  back: "Back",
  breast: "Breast",
  fly: "Fly",
  im: "IM",
};

const COURSE_NAME: Record<Course, string> = {
  scy: "Short course yards",
  scm: "Short course meters",
  lcm: "Long course meters",
};

export function eventName(event: { eventDistance: number; eventStroke: SwimStroke }): string {
  return `${event.eventDistance} ${STROKE_LABEL[event.eventStroke]}`;
}

export function eventKeyOf(event: { eventDistance: number; eventStroke: SwimStroke }): string {
  return `${event.eventDistance}|${event.eventStroke}`;
}

export function courseShort(course: Course): string {
  return course.toUpperCase();
}

export function courseName(course: Course): string {
  return COURSE_NAME[course];
}

// The time on its own; the DQ tag says the rest. Null when a DQ has no time.
export function swimTime(row: { timeHundredths: number | null }): string | null {
  return row.timeHundredths === null ? null : formatSwimTime(row.timeHundredths);
}

// "1.32", or "1:02.10" for a minute and up.
export function formatGap(hundredths: number): string {
  return hundredths >= 6000 ? formatSwimTime(hundredths) : (hundredths / 100).toFixed(2);
}

// "0.33 to AA"
export function toCutLabel(secondsAway: number, cutName: string): string {
  return `${formatGap(Math.round(secondsAway * 100))} to ${cutName}`;
}

const STROKE_ORDER: Record<SwimStroke, number> = {
  free: 0,
  back: 1,
  breast: 2,
  fly: 3,
  im: 4,
};

// Free, Back, Breast, Fly, IM, shortest first.
export function compareEvents(
  left: { eventDistance: number; eventStroke: SwimStroke },
  right: { eventDistance: number; eventStroke: SwimStroke },
): number {
  return (
    STROKE_ORDER[left.eventStroke] - STROKE_ORDER[right.eventStroke] ||
    left.eventDistance - right.eventDistance
  );
}
