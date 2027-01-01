"use client";

import { useId, useState } from "react";
import { MIN_RECURRING_WEEKS } from "@swim-app/shared";

interface Props {
  weeks: number;
  maxWeeks: number;
  // Why the number changed by itself, such as going over the limit.
  notice: string | null;
  lastLessonLabel: string | null;
  // May be out of range. The parent puts it back in range and sets `notice`.
  onChangeWeeks: (weeks: number) => void;
}

export default function WeeksStepper({
  weeks,
  maxWeeks,
  notice,
  lastLessonLabel,
  onChangeWeeks,
}: Props) {
  const fieldId = useId();
  const noticeId = `${fieldId}-notice`;
  const lastLessonId = `${fieldId}-last-lesson`;
  // What's typed while it isn't a usable number yet: empty, or the 1 of "10".
  const [draft, setDraft] = useState<string | null>(null);
  // Focus is on the button, so the new number has to be read out from here.
  const [wasButtonUsed, setWasButtonUsed] = useState(false);

  function requestWeeks(next: number) {
    setDraft(null);
    setWasButtonUsed(false);
    onChangeWeeks(next);
  }

  function stepTo(next: number) {
    if (next < MIN_RECURRING_WEEKS || next > maxWeeks) return;
    requestWeeks(next);
  }

  function stepWithButton(next: number) {
    if (next < MIN_RECURRING_WEEKS || next > maxWeeks) return;
    requestWeeks(next);
    setWasButtonUsed(true);
  }

  function handleType(typed: string) {
    const digits = typed.replace(/\D/g, "");
    if (digits === "" || Number(digits) < MIN_RECURRING_WEEKS) {
      setDraft(digits);
      return;
    }
    requestWeeks(Number(digits));
  }

  function finishTyping() {
    if (draft !== null) requestWeeks(Number(draft));
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    const keyActions: Record<string, () => void> = {
      ArrowUp: () => stepTo(weeks + 1),
      ArrowDown: () => stepTo(weeks - 1),
      Home: () => stepTo(MIN_RECURRING_WEEKS),
      End: () => stepTo(maxWeeks),
      Enter: finishTyping,
    };
    const keyAction = keyActions[event.key];
    if (keyAction === undefined) return;
    event.preventDefault();
    keyAction();
  }

  return (
    <div>
      <div role="group" aria-label="Length of series" className="flex items-center gap-2">
        <StepButton
          label="One week fewer"
          isDisabled={weeks <= MIN_RECURRING_WEEKS}
          path="M5 12h14"
          onClick={() => stepWithButton(weeks - 1)}
        />
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          role="spinbutton"
          aria-label="Number of weeks"
          aria-valuemin={MIN_RECURRING_WEEKS}
          aria-valuemax={maxWeeks}
          aria-valuenow={weeks}
          aria-valuetext={`${weeks} weeks`}
          aria-describedby={`${noticeId} ${lastLessonId}`}
          value={draft ?? String(weeks)}
          onChange={(event) => handleType(event.target.value)}
          onFocus={(event) => event.target.select()}
          onBlur={finishTyping}
          onKeyDown={handleKeyDown}
          className="h-11 w-14 rounded-[12px] border border-border bg-surface-raised text-center text-base font-bold tabular-nums text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        />
        <span aria-hidden="true" className="text-base font-bold text-heading">
          weeks
        </span>
        <StepButton
          label="One week more"
          isDisabled={weeks >= maxWeeks}
          path="M12 5v14M5 12h14"
          onClick={() => stepWithButton(weeks + 1)}
        />
      </div>

      {notice !== null && (
        <p id={noticeId} className="mt-2.5 text-sm text-text">
          {notice}
        </p>
      )}
      {lastLessonLabel !== null && (
        <p id={lastLessonId} className="mt-2.5 text-sm text-text-secondary">
          Last lesson {lastLessonLabel}
        </p>
      )}
      <p role="status" className="sr-only">
        {notice ?? (wasButtonUsed ? `${weeks} weeks` : "")}
      </p>
    </div>
  );
}

interface StepButtonProps {
  label: string;
  isDisabled: boolean;
  path: string;
  onClick: () => void;
}

// aria-disabled instead of disabled, so reaching the limit by keyboard doesn't
// drop focus off the button.
function StepButton({ label, isDisabled, path, onClick }: StepButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={isDisabled}
      onClick={onClick}
      className="inline-flex h-11 w-11 flex-none items-center justify-center rounded-[12px] bg-surface-soft text-heading cursor-pointer transition-[background-color,transform] duration-[160ms] [transition-timing-function:var(--ease-out)] hover:bg-border/60 active:scale-[0.97] motion-reduce:transition-none motion-reduce:transform-none aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-surface-soft aria-disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
    >
      <svg
        aria-hidden="true"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      >
        <path d={path} />
      </svg>
    </button>
  );
}
