// Balance-page-only formatters. `formatDollars` is shared across the app
// and lives at @/lib/formatDollars so other content folders don't have
// to cross-import this one. Pure, no "use client" directive.

import { formatDollars } from "@/lib/formatDollars";

export { formatApproxHours } from "@/lib/formatApproxHours";

export function formatSignedDollars(cents: number): string {
  if (cents > 0) return `+${formatDollars(cents)}`;
  if (cents < 0) return formatDollars(cents);
  return formatDollars(0);
}

export function formatHistoryDate(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "America/Los_Angeles",
  }).format(date);
}
