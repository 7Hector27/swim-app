import Link from "next/link";

import {
  viewFromBalanceEntry,
  type BalanceHistoryEntry,
  type LedgerIconKind,
} from "@swim-app/shared";

import { formatSignedDollars, formatUnsignedDollars } from "./helpers";

interface Props {
  entry: BalanceHistoryEntry;
}

export default function HistoryRow({ entry }: Props) {
  const view = viewFromBalanceEntry(entry);
  const href = entry.lessonId !== null ? `/dashboard/lessons/${entry.lessonId}` : null;

  const amountText = formatSignedDollars(entry.amountCents);
  const balanceText = formatUnsignedDollars(entry.runningBalanceCents);
  const subtitleParts = buildSubtitleParts(entry, view.details);

  // Concise accessible name for the whole row link. Without it, screen
  // readers announce the run-on concatenation of every child text node.
  // Leading with the amount verb keeps the money fact first.
  const linkAriaLabel = buildLinkAriaLabel(view.title, entry.amountCents, balanceText);

  const amountClass = `text-[15px] font-extrabold leading-tight tabular-nums ${amountColorClass(entry.amountCents)}`;

  const body = (
    <div className="flex items-start gap-3">
      <IconTile iconKind={view.iconKind} />

      {/* Middle column: on phone, contains the title+amount row and all
          details lines below it. On tablet+, just the title line + the
          inline details — the right column takes the amount and balance. */}
      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
        <div className="flex items-baseline justify-between gap-2 tablet:justify-start">
          <p className="min-w-0 text-[15px] font-bold text-heading truncate">{view.title}</p>
          <p className={`shrink-0 tablet:hidden ${amountClass}`} aria-hidden="true">
            {amountText}
          </p>
        </div>

        {subtitleParts.length > 0 && <SubtitleBlock parts={subtitleParts} />}

        {/* Phone-only running balance line, left-aligned under the details. */}
        <p
          className="tablet:hidden text-[12px] text-text-secondary tabular-nums"
          aria-hidden="true"
        >
          Balance after {balanceText}
        </p>
      </div>

      {/* Right column — tablet+ only. Holds the amount and the "Balance
          $X" line stacked, right-aligned. */}
      <div className="hidden tablet:flex flex-col items-end text-right shrink-0 gap-0.5">
        <p className={amountClass} aria-hidden="true">
          {amountText}
        </p>
        <p
          className="text-[12px] text-text-secondary tabular-nums"
          aria-hidden="true"
        >
          Balance {balanceText}
        </p>
      </div>

      {href !== null && (
        <span
          aria-hidden="true"
          className="hidden tablet:flex shrink-0 text-text-secondary mt-1"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M9 6l6 6-6 6" />
          </svg>
        </span>
      )}
    </div>
  );

  const padding = "px-4 tablet:px-5 py-3.5";
  if (href !== null) {
    return (
      <li className="list-none" data-testid="balance-history-row">
        <Link
          href={href}
          aria-label={linkAriaLabel}
          data-testid="balance-history-lesson-link"
          className={`block ${padding} transition-colors hover:bg-surface-soft focus:outline-none focus-visible:bg-surface-soft focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-inset`}
        >
          {body}
        </Link>
      </li>
    );
  }
  return <li className={`list-none ${padding}`} data-testid="balance-history-row">{body}</li>;
}

function buildLinkAriaLabel(title: string, amountCents: number, balanceText: string): string {
  const verb = amountCents > 0 ? "credited" : amountCents < 0 ? "charged" : "";
  const amount = formatUnsignedDollars(Math.abs(amountCents));
  const money = verb ? `${verb} ${amount}` : amount;
  return `${title}, ${money}. Balance after ${balanceText}.`;
}

// Icon tile per row-kind: receipt on neutral-soft for lessons, counter-
// clockwise arrow on green-tint for refunds, pencil on accent-soft for
// adjustments. The "plus" iconKind (added funds / packages / legacy
// hours) reuses the accent-soft treatment so topups land visually
// alongside adjustments in the "Adjustments" filter.
function IconTile({ iconKind }: { iconKind: LedgerIconKind }) {
  const toneClass = toneForIcon(iconKind);
  return (
    <span
      aria-hidden="true"
      className={`flex-none w-10 h-10 rounded-xl flex items-center justify-center ${toneClass}`}
    >
      {renderIcon(iconKind)}
    </span>
  );
}

function toneForIcon(kind: LedgerIconKind): string {
  if (kind === "refund") return "bg-pill-countdown-background text-pill-countdown-text";
  if (kind === "adjust" || kind === "plus") {
    return "bg-pill-manager-background text-pill-manager-text";
  }
  return "bg-surface-soft text-text-secondary";
}

function renderIcon(kind: LedgerIconKind) {
  if (kind === "receipt") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M6 3h12v18l-3-2-3 2-3-2-3 2z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M9 8h6M9 12h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === "refund") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M3 12a9 9 0 1 0 3-6.7"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M3 4v5h5"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === "adjust") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M4 20h4L19 9l-4-4L4 16v4z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 5v14M5 12h14"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function amountColorClass(cents: number): string {
  if (cents > 0) return "text-pill-countdown-text";
  return "text-heading";
}

// Two subtitle groups per mock:
//   - Line 1: the lesson's own date/time (clock-icon detail), or the
//     coach note for adjustments.
//   - Line 2 (if any): pool and duration/type, joined with " · " inline
//     on tablet+. Phone always wraps to a second line via flex-col.
// Other detail icons fall through on line 2 so new entry types still
// surface without a code change.
interface SubtitleGroup {
  text: string;
}

function buildSubtitleParts(
  entry: BalanceHistoryEntry,
  details: ReturnType<typeof viewFromBalanceEntry>["details"],
): SubtitleGroup[] {
  if (entry.entryType === "coach_adjustment") {
    if (entry.reason && entry.reason.length > 0) {
      return [{ text: `Note from Coach Jason: \u201C${entry.reason}\u201D` }];
    }
    return [];
  }
  const primary: SubtitleGroup[] = [];
  const secondary: string[] = [];
  for (const detail of details) {
    if (detail.icon === "clock") {
      primary.push({ text: detail.text });
      continue;
    }
    secondary.push(detail.text);
  }
  if (secondary.length > 0) {
    primary.push({ text: secondary.join(" \u00B7 ") });
  }
  return primary;
}

function SubtitleBlock({ parts }: { parts: SubtitleGroup[] }) {
  return (
    <div className="text-[13px] leading-snug text-text-secondary flex flex-col tablet:flex-row tablet:flex-wrap tablet:gap-x-1.5">
      {parts.map((part, index) => (
        <span key={index} className="min-w-0">
          {index > 0 && (
            <span aria-hidden="true" className="hidden tablet:inline">
              {"\u00B7 "}
            </span>
          )}
          {part.text}
        </span>
      ))}
    </div>
  );
}
