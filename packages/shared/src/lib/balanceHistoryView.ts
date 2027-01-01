import { lessonTypeLabel } from "./lessonTypeLabel";
import type { BalanceHistoryEntry } from "../schemas/payments";

// Presentation-ready shape for a single balance-history row, surfaced by
// both the coach family-detail page and the parent balance-history page.
// Composition lives here (not in each UI) so the two surfaces stay in
// sync on the title phrasing, the detail order, and the date-line verb.
//
// tone drives the small round icon's color on the left. iconKind picks
// which SVG goes inside that circle. direction picks the money color
// and whether the amount is prefixed with "+" or "-".

export type LedgerTone = "neutral" | "success" | "accent";
export type LedgerIconKind = "receipt" | "refund" | "plus" | "adjust";
export type LedgerDetailIcon = "clock" | "pin" | "person" | "group" | "package" | "card";
export type LedgerMoneyDirection = "in" | "out" | "zero";

export interface LedgerDetail {
  icon: LedgerDetailIcon;
  text: string;
}

export interface LedgerRowView {
  tone: LedgerTone;
  iconKind: LedgerIconKind;
  title: string;
  details: readonly LedgerDetail[];
  dateLine: string;
  direction: LedgerMoneyDirection;
}

const PACKAGE_TIER_LABEL: Record<"cannonball" | "deep_end", string> = {
  cannonball: "Cannonball package",
  deep_end: "Deep End package",
};

export function viewFromBalanceEntry(entry: BalanceHistoryEntry): LedgerRowView {
  switch (entry.entryType) {
    case "lesson_charge":
      return lessonRow(entry, "Lesson", "charged");
    case "refund_to_balance":
      return lessonRow(entry, "Refund", "refunded", { tone: "success", iconKind: "refund", direction: "in" });
    case "free_lesson":
      return lessonRow(entry, "Free lesson", "on");
    case "card_topup":
      return fundsRow(entry, null);
    case "package_purchase":
      return fundsRow(entry, entry.packageTier);
    case "package_bonus":
      return fundsRow(entry, entry.packageTier, { subtitle: "bonus" });
    case "coach_adjustment":
      return {
        tone: "neutral",
        iconKind: "adjust",
        title: "Adjustment",
        details: entry.amountCents === 0
          ? []
          : [{ icon: "package", text: entry.reason ? entry.reason : "No reason recorded" } as const]
            .filter((d) => d.text !== ""),
        dateLine: `${plainDate(entry.createdAt)}`,
        direction: entry.amountCents > 0 ? "in" : entry.amountCents < 0 ? "out" : "zero",
      };
    case "cash_refund":
      return {
        tone: "neutral",
        iconKind: "refund",
        title: "Refunded to card",
        details: entry.cardLast4 ? [{ icon: "card", text: `Card ending ${entry.cardLast4}` }] : [],
        dateLine: plainDate(entry.createdAt),
        direction: "out",
      };
    case "balance_writeoff":
      return {
        tone: "neutral",
        iconKind: "adjust",
        title: "Bonus credit forfeited",
        details: [],
        dateLine: plainDate(entry.createdAt),
        direction: "out",
      };
    case "legacy_hours_import":
      // ADR 043: hours × $120 credit written by the coach for a legacy
      // out-of-band package. Half-hour precision on display. The ledger
      // row carries its own "note" in `reason`.
      return {
        tone: "accent",
        iconKind: "plus",
        title: `Old-package hours · ${formatLegacyHours(entry.amountCents)} hrs`,
        details: entry.reason ? [{ icon: "package", text: entry.reason }] : [],
        dateLine: plainDate(entry.createdAt),
        direction: "in",
      };
  }
  const exhaustive: never = entry.entryType;
  return exhaustive;
}

function formatLegacyHours(amountCents: number): string {
  const halfHours = Math.round((amountCents / 12_000) * 2);
  const hours = halfHours / 2;
  return Number.isInteger(hours) ? hours.toFixed(0) : hours.toFixed(1);
}

function lessonRow(
  entry: BalanceHistoryEntry,
  baseTitle: string,
  dateVerb: "charged" | "refunded" | "on",
  overrides?: { tone?: LedgerTone; iconKind?: LedgerIconKind; direction?: LedgerMoneyDirection },
): LedgerRowView {
  const title = entry.lessonSwimmerNames
    ? `${baseTitle} · ${entry.lessonSwimmerNames}`
    : baseTitle;
  const details: LedgerDetail[] = [];
  if (entry.lessonStartsAt !== null) {
    details.push({ icon: "clock", text: formatLessonDateTimeLA(entry.lessonStartsAt) });
  }
  if (entry.lessonLocationName !== null) {
    details.push({ icon: "pin", text: entry.lessonLocationName });
  }
  if (entry.lessonDurationMinutes !== null && entry.lessonType !== null) {
    const swimmerCount = entry.lessonSwimmerCount ?? (entry.lessonType === "private" ? 1 : 2);
    details.push({
      icon: entry.lessonType === "family" ? "group" : "person",
      text: `${entry.lessonDurationMinutes} min ${lessonTypeLabel(swimmerCount)}`,
    });
  }
  return {
    tone: overrides?.tone ?? "neutral",
    iconKind: overrides?.iconKind ?? "receipt",
    title,
    details,
    dateLine: formatLedgerDate(entry.createdAt, dateVerb),
    direction: overrides?.direction ?? (entry.amountCents > 0 ? "in" : entry.amountCents < 0 ? "out" : "zero"),
  };
}

function fundsRow(
  entry: BalanceHistoryEntry,
  tier: "cannonball" | "deep_end" | null,
  opts?: { subtitle?: "bonus" },
): LedgerRowView {
  const title = opts?.subtitle === "bonus" ? "Package bonus" : "Added funds";
  const details: LedgerDetail[] = [];
  if (tier !== null) {
    details.push({ icon: "package", text: PACKAGE_TIER_LABEL[tier] });
  }
  if (entry.cardLast4 !== null) {
    details.push({ icon: "card", text: `Card ending ${entry.cardLast4}` });
  } else if (entry.paidWithLink) {
    details.push({ icon: "card", text: "Paid with Link" });
  }
  return {
    tone: "accent",
    iconKind: "plus",
    title,
    details,
    dateLine: plainDate(entry.createdAt),
    direction: "in",
  };
}

// "Tue, Dec 16, 4:30 PM" — LA wall clock on the date the lesson falls.
function formatLessonDateTimeLA(iso: string): string {
  const date = new Date(iso);
  const weekdayDate = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
  return `${weekdayDate}, ${time}`;
}

function plainDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

function formatLedgerDate(iso: string, verb: "charged" | "refunded" | "on"): string {
  const date = plainDate(iso);
  if (verb === "charged") return `Charged ${date}`;
  if (verb === "refunded") return `Refunded ${date}`;
  return date;
}
