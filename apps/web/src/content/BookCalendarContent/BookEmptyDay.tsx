"use client";

import { formatDayLabel } from "./helpers";

interface Props {
  isToday: boolean;
  nextOpenDate: string | null;
  onJumpToNextOpen: () => void;
}

export default function BookEmptyDay({
  isToday,
  nextOpenDate,
  onJumpToNextOpen,
}: Props) {
  const heading = isToday ? "Today is fully booked" : "This day is fully booked";
  const nextLabel = nextOpenDate !== null ? formatDayLabel(nextOpenDate) : null;

  return (
    <div className="py-7 px-4 text-center" data-testid="book-empty-day">
      <p className="text-base font-bold text-heading">{heading}</p>
      {nextLabel !== null ? (
        <p className="mt-1 text-sm text-text-secondary">
          The next open day is {nextLabel}.
        </p>
      ) : (
        <p className="mt-1 text-sm text-text-secondary">
          No open days in the next 11 weeks.
        </p>
      )}
      {nextLabel !== null && (
        <button
          type="button"
          onClick={onJumpToNextOpen}
          data-testid="book-empty-day-jump"
          className={
            "mt-4 inline-flex items-center justify-center h-11 px-5 rounded-button border-2 border-heading text-heading text-[15px] font-bold cursor-pointer" +
            " transition-[background-color,color,transform] duration-[160ms] [transition-timing-function:var(--ease-out)]" +
            " motion-reduce:transition-none active:scale-[0.97] motion-reduce:transform-none" +
            " hover:bg-heading hover:text-background"
          }
        >
          Jump to {nextLabel}
        </button>
      )}
    </div>
  );
}
