import type { BalanceEntryType } from "../schemas/payments";

// Human-safe label for one household_balance_ledger row, surfaced by both
// the parent-facing GET /me/balance/history and the coach-facing GET
// /coach/households/:id/balance/history. The switch is exhaustive on
// BalanceEntryType; adding a new enum variant to BalanceEntryTypeSchema
// without adding a case here is a typecheck error via the `never` check.
//
// For lesson-tied rows (lesson_charge, refund_to_balance, free_lesson) the
// caller passes the joined lesson metadata so the single display string
// identifies which lesson the charge was for: e.g.
//   "Lesson · Lily, Aldito · Dec 16, 4:30 PM"
// If the lesson row can't be joined (deleted, anonymized), the base label
// is returned alone.
export function balanceDisplayType(row: {
  entryType: BalanceEntryType;
  amountCents?: number;
  reason: string | null;
  lessonStartsAt?: string | null;
  lessonSwimmerNames?: string | null;
}): string {
  switch (row.entryType) {
    case "lesson_charge":
      return withLessonDetail("Lesson", row);
    case "refund_to_balance":
      return withLessonDetail("Refund", row);
    case "card_topup":
      return "Added credit";
    case "package_purchase":
      return "Package purchased";
    case "package_bonus":
      return "Package bonus credit";
    case "coach_adjustment":
      return row.reason ? `Jason adjusted · ${row.reason}` : "Jason adjusted";
    case "free_lesson":
      return withLessonDetail("Free lesson", row);
    case "cash_refund":
      return "Refunded to your card";
    case "balance_writeoff":
      return "Unused bonus credit forfeited";
    case "legacy_hours_import":
      // ADR 043: hours × 12000 cents, half-hour precision.
      return `Old-package hours · ${formatLegacyHours(row.amountCents ?? 0)} hrs`;
  }
  const exhaustive: never = row.entryType;
  return exhaustive;
}

function formatLegacyHours(amountCents: number): string {
  const halfHours = Math.round((amountCents / 12_000) * 2);
  const hours = halfHours / 2;
  return Number.isInteger(hours) ? hours.toFixed(0) : hours.toFixed(1);
}

function withLessonDetail(
  base: string,
  row: { lessonStartsAt?: string | null; lessonSwimmerNames?: string | null },
): string {
  const parts: string[] = [base];
  if (row.lessonSwimmerNames) parts.push(row.lessonSwimmerNames);
  if (row.lessonStartsAt) parts.push(formatLessonTimeLA(row.lessonStartsAt));
  return parts.join(" · ");
}

// LA calendar day + wall-clock time: "Dec 16, 4:30 PM". The ledger lives
// in a single-coach, single-market app; rendering in LA keeps the label
// stable regardless of which timezone the caller's browser or server
// process happens to run in.
function formatLessonTimeLA(isoWithOffset: string): string {
  const date = new Date(isoWithOffset);
  const dateLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
  }).format(date);
  const timeLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
  return `${dateLabel}, ${timeLabel}`;
}
