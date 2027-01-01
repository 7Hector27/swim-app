"use client";

import { handleRadioGroupKeyDown } from "@/lib/radioGroupKeys";

export type CalendarView = "week" | "month";

interface Props {
  view: CalendarView;
  onChange: (view: CalendarView) => void;
}

const VIEWS: readonly { view: CalendarView; label: string }[] = [
  { view: "week", label: "Week" },
  { view: "month", label: "Month" },
];

// Compact segmented pill, narrow enough to share a row with the month name on
// a 320px phone.
export default function CalendarViewToggle({ view, onChange }: Props) {
  return (
    <div
      role="radiogroup"
      aria-label="Calendar view"
      onKeyDown={handleRadioGroupKeyDown}
      className="inline-flex shrink-0 rounded-full border border-border overflow-hidden"
    >
      {VIEWS.map((option) => {
        const isActive = option.view === view;
        return (
          <button
            key={option.view}
            type="button"
            role="radio"
            aria-checked={isActive}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onChange(option.view)}
            className={
              "min-h-[44px] px-3 text-xs font-bold uppercase tracking-wider cursor-pointer focus-visible:-outline-offset-2" +
              " transition-colors duration-150 motion-reduce:transition-none" +
              (isActive ? " bg-heading text-background" : " text-text hover:bg-surface-soft")
            }
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
