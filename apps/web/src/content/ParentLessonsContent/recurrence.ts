import type { UpcomingLesson } from "@swim-app/shared";

// A lesson is treated as a recurring-series member when it was booked as
// part of a weekly batch AND the user actually has another lesson in that
// same batch on the list — a lone survivor from a cancelled series would
// otherwise read as "Every Tuesday" on a single remaining row, which is
// misleading. The "Every <weekday>" string is derived from the lesson's
// own LA weekday, not the batch rule, because the UpcomingLesson wire
// shape does not carry the batch rule itself.
export function recurringLabel(
  lesson: UpcomingLesson,
  allLessons: readonly UpcomingLesson[],
): string | null {
  if (lesson.batchMode !== "weekly" || lesson.batchId == null) return null;
  const batchId = lesson.batchId;
  const siblings = allLessons.filter(
    (candidate) => candidate.batchId === batchId && candidate.id !== lesson.id,
  );
  if (siblings.length === 0) return null;
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "long",
  }).format(new Date(lesson.startsAt));
  return `Every ${weekday}`;
}
