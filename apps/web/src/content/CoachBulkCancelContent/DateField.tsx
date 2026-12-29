"use client";

import { formatDay } from "./helpers";
import { CalendarIcon } from "./icons";

interface Props {
  label: string;
  value: string;
  min: string;
  hasError: boolean;
  errorId: string;
  onChange: (next: string) => void;
}

// Shows "Wed, Dec 30" over an invisible native date input, so the OS picker
// and keyboard entry still work (same approach as the schedule's date jump).
export default function DateField({ label, value, min, hasError, errorId, onChange }: Props) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-sm font-bold text-heading">{label}</span>
      <span className="relative flex h-12 items-center justify-between gap-2 rounded-xl border border-border px-3.5 text-[15px] font-semibold text-text transition-colors duration-150 hover:border-text-secondary has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus-ring">
        <span aria-hidden="true" className="truncate">
          {formatDay(value)}
        </span>
        <span className="text-text-secondary">
          <CalendarIcon />
        </span>
        <input
          type="date"
          aria-label={label}
          value={value}
          min={min}
          aria-invalid={hasError}
          {...(hasError && { "aria-describedby": errorId })}
          onClick={(event) => openPicker(event.currentTarget)}
          onChange={(event) => {
            if (event.target.value !== "") onChange(event.target.value);
          }}
          className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0"
        />
      </span>
    </label>
  );
}

// Desktop browsers only open the picker from the native icon, which is hidden
// here. showPicker can throw or be missing; the input still works without it.
function openPicker(input: HTMLInputElement): void {
  try {
    input.showPicker?.();
  } catch {
    // Typing the date is the fallback.
  }
}
