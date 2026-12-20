import type { PoolClosureYearly } from "@swim-app/shared";

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function formatMonthDay(month: number, day: number): string {
  const label = MONTH_LABELS[month - 1] ?? "";
  return `${label} ${day}`;
}

export function formatYearlyRange(closure: PoolClosureYearly): string {
  return `Every year: ${formatMonthDay(closure.startMonth, closure.startDay)} to ${formatMonthDay(closure.endMonth, closure.endDay)}`;
}

// LA calendar date helper for displaying a closure's date range on the Pools
// page. Mirrors formatDateRangeLA in CoachAvailabilityContent but kept local
// so this content folder doesn't import across folder boundaries.
export function formatDateRangeLA(startDate: string, endDate: string): string {
  const start = parseLA(startDate);
  const end = parseLA(endDate);
  const sameYear = start.year === end.year;
  const sameMonth = sameYear && start.month === end.month;

  const startLabel = formatMonthDay(start.month, start.day);
  if (startDate === endDate) {
    return `${startLabel}${sameYear ? `, ${start.year}` : ""}`;
  }
  if (sameMonth) {
    return `${startLabel} to ${end.day}${sameYear ? `, ${start.year}` : ""}`;
  }
  const endLabel = formatMonthDay(end.month, end.day);
  if (sameYear) {
    return `${startLabel} to ${endLabel}, ${start.year}`;
  }
  return `${startLabel}, ${start.year} to ${endLabel}, ${end.year}`;
}

function parseLA(iso: string): { year: number; month: number; day: number } {
  const [year, month, day] = iso.split("-").map(Number) as [number, number, number];
  return { year, month, day };
}

export function priorityLabel(priority: number): string {
  if (priority === 1) return "1st";
  if (priority === 2) return "2nd";
  if (priority === 3) return "3rd";
  return `${priority}th`;
}
