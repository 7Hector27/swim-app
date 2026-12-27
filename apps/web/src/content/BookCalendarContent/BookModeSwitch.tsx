"use client";

import { useRef } from "react";
import type { BookingMode } from "./batchHelpers";

interface Props {
  mode: BookingMode;
  onChange: (next: BookingMode) => void;
}

interface Tab {
  mode: BookingMode;
  label: string;
  testId: string;
}

const TABS: readonly Tab[] = [
  { mode: "single", label: "Single", testId: "mode-single" },
  { mode: "multiple", label: "Multiple dates", testId: "mode-multiple" },
  { mode: "recurring", label: "Recurring", testId: "mode-recurring" },
];

const TAB_BASE =
  "flex-1 inline-flex items-center justify-center h-11 rounded-button text-sm font-bold cursor-pointer" +
  " transition-[background-color,color,transform] duration-[160ms] [transition-timing-function:var(--ease-out)]" +
  " motion-reduce:transition-none active:scale-[0.97] motion-reduce:transform-none";

export default function BookModeSwitch({ mode, onChange }: Props) {
  const groupRef = useRef<HTMLDivElement>(null);

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const currentIndex = TABS.findIndex((tab) => tab.mode === mode);
    const nextIndex = (currentIndex + delta + TABS.length) % TABS.length;
    const next = TABS[nextIndex];
    if (next === undefined) return;
    onChange(next.mode);
    const node = groupRef.current?.querySelector<HTMLButtonElement>(
      `[data-testid="${next.testId}"]`,
    );
    node?.focus();
  }

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label="Booking mode"
      data-testid="mode-switch"
      onKeyDown={handleKeyDown}
      className="flex gap-1 p-1 rounded-button bg-background border border-border max-w-[440px]"
    >
      {TABS.map((tab) => {
        const active = tab.mode === mode;
        return (
          <button
            key={tab.mode}
            type="button"
            role="radio"
            aria-checked={active}
            data-testid={tab.testId}
            onClick={() => onChange(tab.mode)}
            className={
              active
                ? `${TAB_BASE} bg-heading text-background`
                : `${TAB_BASE} text-text-secondary hover:bg-surface-soft`
            }
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
