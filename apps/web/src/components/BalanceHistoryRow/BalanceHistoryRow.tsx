import Link from "next/link";
import {
  viewFromBalanceEntry,
  type BalanceHistoryEntry,
  type LedgerDetail,
  type LedgerRowView,
  type LedgerTone,
} from "@swim-app/shared";

import { formatDollars } from "@/lib/formatDollars";

import { ChevronRight, DetailIcon, RowKindIcon } from "./icons";

// One balance-history row, shared by the coach family-detail page and
// the parent account-balance page. The shared view helper composes
// title / details / dateLine / tone so this component stays pure
// presentation and the two surfaces render identical text.
//
// hrefForLessonId: if provided, lesson-tied rows (entry.lessonId !== null)
// render as a clickable Link with a chevron on the right. Non-lesson
// rows ignore the function and stay as a plain div. Passing undefined
// disables the link entirely (useful if the surface has no detail view).

interface Props {
  entry: BalanceHistoryEntry;
  hrefForLessonId?: (lessonId: string) => string;
  // Shown on the right under the signed amount — the running balance
  // after this row. Coach view surfaces it, parent view does too so
  // behavior matches the previous layout.
  showRunningBalance?: boolean;
  // Pass-through for animation tags on the root <li>. The full-history
  // page uses these to fade newly-appended rows with a small stagger
  // while leaving server-rendered rows still on first paint.
  className?: string | undefined;
  "data-newly-appended"?: boolean | undefined;
  "data-stagger"?: number | undefined;
}

export function BalanceHistoryRow({
  entry,
  hrefForLessonId,
  showRunningBalance = true,
  className,
  ...dataAttrs
}: Props) {
  const view = viewFromBalanceEntry(entry);
  const href = entry.lessonId !== null && hrefForLessonId
    ? hrefForLessonId(entry.lessonId)
    : null;

  // Amount + running balance live in their own column alongside the text
  // stack so the title row's height doesn't inflate — which was pushing
  // the details line down too far below the title.
  const body = (
    <div className="flex items-start gap-3 w-full">
      <RowBadge tone={view.tone}>
        <RowKindIcon kind={view.iconKind} className="text-current" />
      </RowBadge>
      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
        <p className="text-sm font-semibold text-text break-words">{view.title}</p>
        {view.details.length > 0 && <Details details={view.details} />}
        <p className="text-xs text-text-secondary">{view.dateLine}</p>
      </div>
      <div className="text-right shrink-0 flex items-start gap-2">
        <div>
          <p
            className={`text-sm font-semibold ${moneyClass(view.direction)}`}
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {formatSignedAmount(entry.amountCents)}
          </p>
          {showRunningBalance && (
            <p
              className="text-xs text-text-secondary"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {formatDollars(entry.runningBalanceCents)}
            </p>
          )}
        </div>
        {href !== null && (
          <ChevronRight className="text-text-secondary mt-0.5 shrink-0" />
        )}
      </div>
    </div>
  );

  return (
    <li className={`group ${className ?? ""}`} {...dataAttrs}>
      {href !== null ? (
        <Link
          href={href}
          className="block px-4 py-3 hover:bg-surface-soft transition-colors duration-150 active:scale-[0.995]"
          data-testid="balance-history-lesson-link"
        >
          {body}
        </Link>
      ) : (
        <div className="px-4 py-3">{body}</div>
      )}
    </li>
  );
}

function Details({ details }: { details: readonly LedgerDetail[] }) {
  // One DOM tree: on mobile each detail wraps to its own row with an
  // icon; on tablet+ the icons collapse out and the items flow inline
  // with middle-dot separators. Rendering the text once keeps
  // testing-library's text matchers deterministic (duplicated phone +
  // desktop copies would double-match).
  return (
    <div
      className="flex flex-col gap-1 text-xs text-text-secondary tablet:flex-row tablet:flex-wrap tablet:items-center tablet:gap-x-1.5 tablet:gap-y-1"
    >
      {details.map((detail, index) => (
        <div key={index} className="flex items-center gap-1.5">
          <DetailIcon kind={detail.icon} className="tablet:hidden" />
          <span className="break-words">{detail.text}</span>
          {index < details.length - 1 && (
            <span aria-hidden="true" className="hidden tablet:inline">
              ·
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

function RowBadge({ tone, children }: { tone: LedgerTone; children: React.ReactNode }) {
  const toneClass =
    tone === "success"
      ? "bg-success/10 text-success"
      : tone === "accent"
        ? "bg-accent/10 text-accent"
        : "bg-surface-soft text-text-secondary";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center w-9 h-9 rounded-full shrink-0 ${toneClass}`}
    >
      {children}
    </span>
  );
}

function moneyClass(direction: LedgerRowView["direction"]): string {
  if (direction === "in") return "text-success";
  if (direction === "out") return "text-text";
  return "text-text-secondary";
}

// "+$1,200.00" for positive, "-$60.00" for negative, "$0.00" for zero.
// formatDollars already handles the sign-free thousands-separated form;
// prepend "+" explicitly so a credit always reads as money arriving.
function formatSignedAmount(cents: number): string {
  if (cents > 0) return `+${formatDollars(cents)}`;
  return formatDollars(cents);
}
