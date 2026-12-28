import type { BalanceHistoryEntry } from "@swim-app/shared";

export type HistoryFilter = "all" | "lessons" | "refunds" | "adjustments";

// Icon-kind driven filter so a future entryType lands in the right chip
// as soon as it picks a kind (receipt / refund / adjust / plus). "Added
// funds" and "Package bonus" use the plus icon and sit under Adjustments
// alongside coach writes; none of them are lesson charges or refunds.
export function matchesFilter(entry: BalanceHistoryEntry, filter: HistoryFilter): boolean {
  if (filter === "all") return true;
  if (filter === "lessons") {
    return entry.entryType === "lesson_charge" || entry.entryType === "free_lesson";
  }
  if (filter === "refunds") {
    return entry.entryType === "refund_to_balance" || entry.entryType === "cash_refund";
  }
  // "adjustments": every non-lesson, non-refund row.
  return !(
    entry.entryType === "lesson_charge" ||
    entry.entryType === "free_lesson" ||
    entry.entryType === "refund_to_balance" ||
    entry.entryType === "cash_refund"
  );
}

export interface HistoryDayGroup {
  key: string;
  heading: string;
  entries: BalanceHistoryEntry[];
}

// LA-local YYYY-MM-DD so the day boundary matches the mock's "Charged
// Dec 24" grouping — raw UTC day would leak evening-charge rows forward.
function laDayKey(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso));
  const year = parts.find((part) => part.type === "year")?.value ?? "0000";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  const day = parts.find((part) => part.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

// "SUN, DEC 27" — matches the uppercase day header in the mock.
function laDayHeading(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).formatToParts(new Date(iso));
  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${weekday}, ${month} ${day}`.toUpperCase();
}

// Preserves the entry order the API returns (DESC by createdAt+id) so the
// groups appear in the same reverse-chronological order the user sees on
// /account/balance. A row that lands on an existing day via Load more
// slots into the right group instead of starting a new one.
export function groupByLaDay(entries: readonly BalanceHistoryEntry[]): HistoryDayGroup[] {
  const groups: HistoryDayGroup[] = [];
  const byKey = new Map<string, HistoryDayGroup>();
  for (const entry of entries) {
    const key = laDayKey(entry.createdAt);
    const existing = byKey.get(key);
    if (existing) {
      existing.entries.push(entry);
      continue;
    }
    const group: HistoryDayGroup = {
      key,
      heading: laDayHeading(entry.createdAt),
      entries: [entry],
    };
    byKey.set(key, group);
    groups.push(group);
  }
  return groups;
}

// "-$60.00" uses the real U+2212 minus so the ledger lines up with typed
// prose and reads as a true sign, not a hyphen.
export function formatSignedDollars(cents: number): string {
  const absCents = Math.abs(cents);
  const dollars = Math.floor(absCents / 100).toLocaleString("en-US");
  const remainder = String(absCents % 100).padStart(2, "0");
  if (cents > 0) return `+$${dollars}.${remainder}`;
  if (cents < 0) return `\u2212$${dollars}.${remainder}`;
  return `$${dollars}.${remainder}`;
}

// Short-form current balance used in the hero: tabular-nums formatted
// unsigned (negative balances read as "-$X"); callers that want the
// signed/accent minus use formatSignedDollars.
export function formatUnsignedDollars(cents: number): string {
  const absCents = Math.abs(cents);
  const dollars = Math.floor(absCents / 100).toLocaleString("en-US");
  const remainder = String(absCents % 100).padStart(2, "0");
  const sign = cents < 0 ? "\u2212" : "";
  return `${sign}$${dollars}.${remainder}`;
}
