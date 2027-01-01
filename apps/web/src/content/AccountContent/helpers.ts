import { formatDollars } from "@/lib/formatDollars";

export type EditState =
  | { status: "idle" }
  | { status: "success" }
  | { status: "error"; message: string }
  | { status: "field_errors"; errors: Record<string, string> };

// Whole dollars stay short ("$684"); anything else shows its cents.
export function formatShortDollars(cents: number): string {
  const formatted = formatDollars(cents);
  return cents % 100 === 0 ? formatted.slice(0, -3) : formatted;
}

// "Tue, Jan 5, 6:00 PM" in Los Angeles time. Locale and time zone are pinned
// so the server and the browser agree.
export function formatNextLessonLabel(startsAtUtc: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(startsAtUtc));
}
