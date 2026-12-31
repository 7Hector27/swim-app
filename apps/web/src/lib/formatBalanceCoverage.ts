import { lessonsCoveredBy } from "@swim-app/shared";

// The one sentence under a balance, used on the parent dashboard, the balance
// page and the coach's family views so they always read the same. Based on one
// swimmer: the hours come from the server via approximatePrivateHours.
export function formatBalanceCoverage(balanceCents: number, approximateHours: number): string {
  const halfHourLessons = lessonsCoveredBy(balanceCents, 30, 1);
  if (halfHourLessons < 1) return "Not quite enough for a 30-minute lesson";
  if (halfHourLessons === 1) return "Enough for 1 more 30-minute lesson";
  const hoursNoun = approximateHours === 1 ? "hour" : "hours";
  return `About ${approximateHours} ${hoursNoun} of one-on-one lessons`;
}
