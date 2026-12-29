"use client";

import { useId, useState } from "react";
import type { LessonDurationMinutes } from "@swim-app/shared";

import {
  formatDateShort,
  formatLessonTime,
  formatTimeOption,
  laDateOfIso,
} from "@/components/CoachTimePicker/helpers";
import WeekChooser from "./WeekChooser";
import { formatDateAndTime } from "./helpers";
import {
  isSameLaDate,
  WEEKDAY_NAMES,
  WEEKLY_MAX_WEEKS,
  type PlannedWeek,
  type WeekChoice,
} from "./weeklyPlan";

interface Props {
  weekday: number;
  timeOfDay: string | null;
  timeOptions: string[];
  weeks: number;
  // Null until there is a time to build it from.
  ruleLine: string | null;
  plan: PlannedWeek[];
  isChecking: boolean;
  locationId: string | null;
  durationMinutes: LessonDurationMinutes;
  locationName: (locationId: string) => string;
  onWeekdayChange: (weekday: number) => void;
  onTimeChange: (timeOfDay: string) => void;
  onWeeksChange: (weeks: number) => void;
  onChoose: (ruleStartsAt: string, choice: WeekChoice | null) => void;
}

const FIELD_LABEL = "text-xs font-bold uppercase tracking-[0.08em] text-text-secondary";
const FIELD =
  "h-12 w-full rounded-[12px] border border-card-raised-border bg-card-raised-bg px-3 text-base text-heading";
const SMALL_BUTTON =
  "inline-flex min-h-11 items-center rounded-button border border-card-raised-border px-4 text-sm font-bold text-heading transition-[background-color,transform] duration-150 hover:bg-card-inset-bg active:scale-[0.97] motion-reduce:transition-none";

export default function WeeklyPanel({
  weekday,
  timeOfDay,
  timeOptions,
  weeks,
  ruleLine,
  plan,
  isChecking,
  locationId,
  durationMinutes,
  locationName,
  onWeekdayChange,
  onTimeChange,
  onWeeksChange,
  onChoose,
}: Props) {
  const fieldId = useId();
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 tablet:grid-cols-3">
        <div className="flex flex-col gap-2">
          <label htmlFor={`${fieldId}-weekday`} className={FIELD_LABEL}>
            Every
          </label>
          <select
            id={`${fieldId}-weekday`}
            value={weekday}
            onChange={(event) => onWeekdayChange(Number(event.target.value))}
            className={FIELD}
          >
            {WEEKDAY_NAMES.map((name, index) => (
              <option key={name} value={index + 1}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor={`${fieldId}-time`} className={FIELD_LABEL}>
            At
          </label>
          <select
            id={`${fieldId}-time`}
            value={timeOfDay ?? ""}
            disabled={timeOfDay === null}
            onChange={(event) => onTimeChange(event.target.value)}
            className={FIELD}
          >
            {timeOfDay === null && <option value="">Loading…</option>}
            {timeOptions.map((option) => (
              <option key={option} value={option}>
                {formatTimeOption(option)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2" role="group" aria-labelledby={`${fieldId}-weeks`}>
          <span id={`${fieldId}-weeks`} className={FIELD_LABEL}>
            For
          </span>
          <div className="flex h-12 w-full max-w-[220px] items-center justify-between rounded-[12px] border border-card-raised-border">
            <StepperButton
              label="One week fewer"
              isDisabled={weeks <= 1}
              path="M5 12h14"
              onClick={() => onWeeksChange(weeks - 1)}
            />
            <span aria-live="polite" className="text-base font-bold tabular-nums text-heading">
              {weeks} {weeks === 1 ? "week" : "weeks"}
            </span>
            <StepperButton
              label="One week more"
              isDisabled={weeks >= WEEKLY_MAX_WEEKS}
              path="M12 5v14M5 12h14"
              onClick={() => onWeeksChange(weeks + 1)}
            />
          </div>
          <p className="text-xs text-text-secondary">Up to {WEEKLY_MAX_WEEKS} weeks</p>
        </div>
      </div>

      {ruleLine !== null && (
        <p className="rounded-[12px] bg-accent/10 px-4 py-3 text-sm font-bold text-accent dark:bg-card-inset-bg dark:text-heading">
          {ruleLine}
        </p>
      )}

      {plan.length > 0 && (
        <div aria-busy={isChecking} className={isChecking ? "opacity-60" : ""}>
          <h3 className={`font-body ${FIELD_LABEL}`}>
            {plan.length === 1 ? "The week" : `The ${plan.length} weeks`}
          </h3>
          <ul className="mt-1">
            {plan.map((week) => (
              <WeekRow
                key={week.ruleStartsAt}
                week={week}
                locationId={locationId}
                durationMinutes={durationMinutes}
                locationName={locationName}
                onChoose={(choice) => onChoose(week.ruleStartsAt, choice)}
              />
            ))}
          </ul>
        </div>
      )}
      {plan.length === 0 && isChecking && (
        <p role="status" className="text-sm text-text-secondary">
          Checking every week…
        </p>
      )}
    </div>
  );
}

interface WeekRowProps {
  week: PlannedWeek;
  locationId: string | null;
  durationMinutes: LessonDurationMinutes;
  locationName: (locationId: string) => string;
  onChoose: (choice: WeekChoice | null) => void;
}

function WeekRow({ week, locationId, durationMinutes, locationName, onChoose }: WeekRowProps) {
  const [isChooserOpen, setIsChooserOpen] = useState(false);
  const { flag, bookedStartsAt } = week;
  const dateLabel = formatDateShort(laDateOfIso(week.ruleStartsAt));
  const isFlagged = week.status === "flagged";

  return (
    <li className="border-b border-card-raised-border py-1.5 last:border-b-0">
      <div className="flex min-h-11 flex-col justify-center gap-2 tablet:flex-row tablet:items-center tablet:justify-between tablet:gap-4">
        <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
          <div className="min-w-0">
            <p
              className={`flex flex-wrap items-center gap-2 text-base font-bold ${
                week.status === "skipped" ? "text-text-secondary line-through" : "text-heading"
              }`}
            >
              {dateLabel}
              {isFlagged && flag !== null && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    flag.tone === "full"
                      ? "bg-pending-soft text-pending-text"
                      : "bg-card-inset-bg text-text-secondary"
                  }`}
                >
                  {flag.tag}
                </span>
              )}
            </p>
            {isFlagged && flag !== null && (
              <p className="text-sm text-text-secondary">{flag.detail}</p>
            )}
            {week.status === "open" && week.poolMoved && (
              <p className="text-sm text-text-secondary">
                Moved to {locationName(week.resolvedLocationId)}. The pool you picked is closed.
              </p>
            )}
          </div>
          {bookedStartsAt !== null && (
            <p className="flex-none text-right text-base font-bold tabular-nums text-success">
              {isSameLaDate(bookedStartsAt, week.ruleStartsAt)
                ? formatLessonTime(bookedStartsAt)
                : formatDateAndTime(bookedStartsAt)}
            </p>
          )}
          {week.status === "skipped" && (
            <p className="flex-none text-sm font-semibold text-text-secondary">Skipped</p>
          )}
        </div>

        {isFlagged && flag !== null && (
          <div className="flex flex-none gap-2">
            {flag.moveLabel !== null && (
              <button
                type="button"
                aria-expanded={isChooserOpen}
                aria-label={`${flag.moveLabel} for ${dateLabel}`}
                onClick={() => setIsChooserOpen((isOpen) => !isOpen)}
                className={SMALL_BUTTON}
              >
                {flag.moveLabel}
              </button>
            )}
            <button
              type="button"
              aria-label={`Skip ${dateLabel}`}
              onClick={() => {
                setIsChooserOpen(false);
                onChoose({ kind: "skip" });
              }}
              className={SMALL_BUTTON}
            >
              Skip
            </button>
          </div>
        )}
        {(week.status === "moved" || week.status === "skipped") && (
          <button
            type="button"
            aria-label={`Undo for ${dateLabel}`}
            onClick={() => onChoose(null)}
            className={`${SMALL_BUTTON} self-start tablet:self-auto`}
          >
            Undo
          </button>
        )}
      </div>
      {isFlagged && isChooserOpen && (
        <div className="pb-2 pt-3">
          <WeekChooser
            ruleStartsAt={week.ruleStartsAt}
            locationId={locationId}
            durationMinutes={durationMinutes}
            onPick={(startsAt) => {
              setIsChooserOpen(false);
              onChoose({ kind: "move", startsAt });
            }}
          />
        </div>
      )}
    </li>
  );
}

interface StepperButtonProps {
  label: string;
  isDisabled: boolean;
  path: string;
  onClick: () => void;
}

function StepperButton({ label, isDisabled, path, onClick }: StepperButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={isDisabled}
      onClick={onClick}
      className="inline-flex h-11 w-12 items-center justify-center rounded-[12px] text-heading transition-[background-color,transform] duration-150 hover:bg-card-inset-bg active:scale-[0.97] disabled:opacity-40 motion-reduce:transition-none"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d={path} />
      </svg>
    </button>
  );
}
