"use client";

import type { BatchPickState } from "@swim-app/shared";

import type { MultiplePick } from "./batchHelpers";
import { formatLaDisplay, pickReasonCopy } from "./batchHelpers";

interface Props {
  picks: readonly MultiplePick[];
  // Dates the server says can't be booked as picked, keyed by start time.
  flaggedStates: ReadonlyMap<string, BatchPickState>;
  bookingMinAdvanceHours: number | null;
  onRemove: (startsAt: string) => void;
}

// Layout mirrors section 07 in docs/mocks/book/v2: eyebrow + lesson count
// in the header, numbered rounds in the leftmost column, bold date and
// faint time, and a small X affordance. Rendered as its own card so the
// list sits below the calendar card on phone and in the left column on
// desktop.
export default function BookDatesList({
  picks,
  flaggedStates,
  bookingMinAdvanceHours,
  onRemove,
}: Props) {
  if (picks.length === 0) return null;

  return (
    <section
      aria-label="Your dates"
      data-testid="book-dates-list"
      className="rounded-card border border-border bg-surface-raised"
    >
      <div className="flex items-baseline justify-between px-4 tablet:px-[18px] py-4">
        <span className="text-xs font-bold tracking-[0.08em] uppercase text-text-secondary">
          Your dates
        </span>
        <span className="text-sm text-text-secondary">
          {picks.length} lesson{picks.length === 1 ? "" : "s"}
        </span>
      </div>
      <ul className="flex flex-col">
        {picks.map((pick, index) => (
          <li
            key={pick.startsAt}
            className="flex items-center gap-3 px-4 tablet:px-[18px] py-3 border-t border-border"
          >
            <span
              aria-hidden="true"
              className="flex-none inline-flex items-center justify-center w-7 h-7 rounded-full bg-surface-soft text-heading text-[13px] font-bold"
            >
              {index + 1}
            </span>
            <span
              className="flex-1 min-w-0 text-[15px] text-heading"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              <span className="font-bold">{splitDateTime(pick.startsAt).date}</span>
              <span className="text-text-secondary"> &middot; {splitDateTime(pick.startsAt).time}</span>
              {flaggedStates.has(pick.startsAt) && (
                <span className="block text-sm font-semibold text-danger" data-testid="dates-list-flag">
                  {flagCopy(flaggedStates.get(pick.startsAt), bookingMinAdvanceHours)}
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={() => onRemove(pick.startsAt)}
              aria-label={`Remove ${formatLaDisplay(pick.startsAt)}`}
              data-testid="dates-list-remove"
              className={
                "flex-none w-11 h-11 rounded-full inline-flex items-center justify-center text-text-secondary cursor-pointer" +
                " transition-[background-color,color,transform] duration-[160ms] [transition-timing-function:var(--ease-out)]" +
                " motion-reduce:transition-none hover:bg-surface-soft hover:text-heading" +
                " active:scale-[0.97] motion-reduce:transform-none"
              }
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function flagCopy(
  state: BatchPickState | undefined,
  bookingMinAdvanceHours: number | null,
): string {
  if (state === undefined) return "Not available";
  return pickReasonCopy(state, bookingMinAdvanceHours) || "Not available";
}

function splitDateTime(startsAt: string): { date: string; time: string } {
  const full = formatLaDisplay(startsAt); // "Fri, Dec 25 \u00b7 4:30 PM"
  const sep = " \u00b7 ";
  const idx = full.indexOf(sep);
  if (idx === -1) return { date: full, time: "" };
  return { date: full.slice(0, idx), time: full.slice(idx + sep.length) };
}
