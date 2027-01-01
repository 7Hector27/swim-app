import { todayLA } from "@swim-app/shared";

// "Dec 17", or "Dec 17, 2025" for another year so an old date never looks new.
export function formatShortMonthDay(sessionDate: string): string {
  const [year, month, day] = sessionDate.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return sessionDate;
  const date = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    ...(String(year) !== todayLA().slice(0, 4) && { year: "numeric" }),
  }).format(date);
}
