"use client";

import { useRef } from "react";

import type { BalanceHistoryFilter } from "@swim-app/shared";

interface Props {
  value: BalanceHistoryFilter;
  onChange: (next: BalanceHistoryFilter) => void;
}

const OPTIONS: ReadonlyArray<{ value: BalanceHistoryFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "lessons", label: "Lessons" },
  { value: "refunds", label: "Refunds" },
  { value: "adjustments", label: "Adjustments" },
];

export default function FilterChips({ value, onChange }: Props) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function focusAt(index: number) {
    const wrappedIndex = ((index % OPTIONS.length) + OPTIONS.length) % OPTIONS.length;
    buttonRefs.current[wrappedIndex]?.focus();
    onChange(OPTIONS[wrappedIndex]!.value);
  }

  function handleKeyDown(event: React.KeyboardEvent, currentIndex: number) {
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      focusAt(currentIndex + 1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      focusAt(currentIndex - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusAt(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusAt(OPTIONS.length - 1);
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label="Filter transactions"
      className="flex gap-2 overflow-x-auto scrollbar-none pb-0.5 -mx-page px-page tablet:mx-0 tablet:px-0"
    >
      {OPTIONS.map((option, index) => {
        const isSelected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={isSelected}
            tabIndex={isSelected ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={
              "flex-none h-11 px-4 rounded-button text-sm font-bold border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background " +
              (isSelected
                ? "bg-ink text-background border-ink"
                : "bg-surface-raised text-text border-border hover:bg-surface-soft")
            }
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
