"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  CreateSeasonBody,
  PatchSeasonBody,
  SeasonWithIsCurrent,
} from "@swim-app/shared";

import { isQuarterHour } from "@swim-app/shared";

import TimeSelect from "@/components/TimeSelect";
import {
  formatDayGroupShort,
  formatHourRange,
  formatMonthDay,
  formatMonthDayYear,
  hoursBetween,
  isValidDateIso,
} from "./availabilityFormat";
import styles from "./CoachAvailabilityContent.module.css";

interface Props {
  open: boolean;
  season: SeasonWithIsCurrent | null;
  onCancel: () => void;
  onSubmit: (
    body: CreateSeasonBody | PatchSeasonBody,
    mode: "create" | "patch",
  ) => Promise<string | null>;
  isPending: boolean;
  // Only set in edit mode. Clicking the quiet Delete button closes this
  // modal and hands control to the parent, which opens a dedicated
  // confirm step (DeleteSeasonConfirmModal) with the impact preview.
  onDelete?: (season: SeasonWithIsCurrent) => void;
}

const DAY_OPTIONS = [
  { value: 1, short: "M", long: "Monday" },
  { value: 2, short: "T", long: "Tuesday" },
  { value: 3, short: "W", long: "Wednesday" },
  { value: 4, short: "T", long: "Thursday" },
  { value: 5, short: "F", long: "Friday" },
  { value: 6, short: "S", long: "Saturday" },
  { value: 7, short: "S", long: "Sunday" },
] as const;

function hasWeekday(days: number[]): boolean {
  return days.some((day) => day >= 1 && day <= 5);
}
function hasWeekend(days: number[]): boolean {
  return days.some((day) => day === 6 || day === 7);
}

type FieldErrors = Partial<
  Record<"weekdayStart" | "weekdayEnd" | "weekendStart" | "weekendEnd", string>
>;

export default function SeasonFormModal({
  open,
  season,
  onCancel,
  onSubmit,
  isPending,
  onDelete,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [teachesDays, setTeachesDays] = useState<number[]>([2, 3, 4, 5]);
  const [weekdayStart, setWeekdayStart] = useState("");
  const [weekdayEnd, setWeekdayEnd] = useState("");
  const [weekendStart, setWeekendStart] = useState("");
  const [weekendEnd, setWeekendEnd] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setErrorMessage(null);
    setFieldErrors({});
    if (season) {
      setName(season.name);
      setStartDate(season.startDate);
      setEndDate(season.endDate);
      setTeachesDays([...season.teachesDays]);
      setWeekdayStart(season.weekdayStartTime ?? "");
      setWeekdayEnd(season.weekdayEndTime ?? "");
      setWeekendStart(season.weekendStartTime ?? "");
      setWeekendEnd(season.weekendEndTime ?? "");
    } else {
      setName("");
      setStartDate("");
      setEndDate("");
      setTeachesDays([2, 3, 4, 5]);
      setWeekdayStart("");
      setWeekdayEnd("");
      setWeekendStart("");
      setWeekendEnd("");
    }
  }, [open, season]);

  const weekdayDays = useMemo(
    () => teachesDays.filter((day) => day >= 1 && day <= 5),
    [teachesDays],
  );
  const weekendDays = useMemo(
    () => teachesDays.filter((day) => day === 6 || day === 7),
    [teachesDays],
  );
  const weekdayLabel = formatDayGroupShort(weekdayDays);
  const weekendLabel = formatDayGroupShort(weekendDays);

  const previewPerWeek = useMemo(() => {
    let hours = 0;
    if (weekdayDays.length > 0 && weekdayStart && weekdayEnd) {
      hours += hoursBetween(weekdayStart, weekdayEnd) * weekdayDays.length;
    }
    if (weekendDays.length > 0 && weekendStart && weekendEnd) {
      hours += hoursBetween(weekendStart, weekendEnd) * weekendDays.length;
    }
    return hours;
  }, [weekdayDays, weekendDays, weekdayStart, weekdayEnd, weekendStart, weekendEnd]);

  function toggleDay(day: number) {
    setTeachesDays((prev) =>
      prev.includes(day)
        ? prev.filter((value) => value !== day)
        : [...prev, day].sort(),
    );
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (teachesDays.length === 0) {
      setErrorMessage("Pick at least one day you teach this season.");
      return;
    }

    const teachesWeekday = hasWeekday(teachesDays);
    const teachesWeekend = hasWeekend(teachesDays);

    const errors: FieldErrors = {};
    if (teachesWeekday && !weekdayStart) errors.weekdayStart = "Required";
    if (teachesWeekday && !weekdayEnd) errors.weekdayEnd = "Required";
    if (teachesWeekend && !weekendStart) errors.weekendStart = "Required";
    if (teachesWeekend && !weekendEnd) errors.weekendEnd = "Required";
    const quarterMessage = "Must be on a 15-minute step";
    if (teachesWeekday && weekdayStart && !isQuarterHour(weekdayStart))
      errors.weekdayStart = quarterMessage;
    if (teachesWeekday && weekdayEnd && !isQuarterHour(weekdayEnd))
      errors.weekdayEnd = quarterMessage;
    if (teachesWeekend && weekendStart && !isQuarterHour(weekendStart))
      errors.weekendStart = quarterMessage;
    if (teachesWeekend && weekendEnd && !isQuarterHour(weekendEnd))
      errors.weekendEnd = quarterMessage;

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});

    const weekdayStartValue = teachesWeekday ? weekdayStart || null : null;
    const weekdayEndValue = teachesWeekday ? weekdayEnd || null : null;
    const weekendStartValue = teachesWeekend ? weekendStart || null : null;
    const weekendEndValue = teachesWeekend ? weekendEnd || null : null;

    if (season === null) {
      const body: CreateSeasonBody = {
        name,
        startDate,
        endDate,
        teachesDays,
        weekdayStartTime: weekdayStartValue,
        weekdayEndTime: weekdayEndValue,
        weekendStartTime: weekendStartValue,
        weekendEndTime: weekendEndValue,
      };
      const message = await onSubmit(body, "create");
      if (message) setErrorMessage(message);
    } else {
      const body: PatchSeasonBody = {
        name,
        startDate,
        endDate,
        teachesDays,
        weekdayStartTime: weekdayStartValue,
        weekdayEndTime: weekdayEndValue,
        weekendStartTime: weekendStartValue,
        weekendEndTime: weekendEndValue,
      };
      const message = await onSubmit(body, "patch");
      if (message) setErrorMessage(message);
    }
  }

  function handleBackdropClick(event: React.MouseEvent<HTMLDialogElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    ) {
      onCancel();
    }
  }

  const teachesWeekday = hasWeekday(teachesDays);
  const teachesWeekend = hasWeekend(teachesDays);

  return (
    <dialog
      ref={dialogRef}
      className={styles.seasonDialog}
      onClick={handleBackdropClick}
      onCancel={onCancel}
      aria-labelledby="season-form-title"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-0" noValidate>
        <div className={styles.sheetGrip} aria-hidden="true" />

        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-extrabold tracking-[0.1em] text-accent">
              SEASON
            </p>
            <h2
              id="season-form-title"
              className="mt-1 text-2xl font-heading font-semibold text-heading leading-tight"
              style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
            >
              {season === null ? "Add season" : "Edit season"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="inline-flex items-center justify-center w-10 h-10 rounded-full border border-border text-text-secondary hover:text-text transition-colors duration-150 cursor-pointer"
          >
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <FieldLabel htmlFor="season-name" className="mt-4">
          Name
        </FieldLabel>
        <input
          id="season-name"
          type="text"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Spring"
          className={fieldInputClass}
        />

        <div className="grid grid-cols-2 gap-2.5 mt-3.5">
          <div>
            <FieldLabel htmlFor="season-start-date">Starts</FieldLabel>
            <input
              id="season-start-date"
              type="date"
              required
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              className={fieldInputClass}
            />
          </div>
          <div>
            <FieldLabel htmlFor="season-end-date">Ends</FieldLabel>
            <input
              id="season-end-date"
              type="date"
              required
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
              className={fieldInputClass}
            />
          </div>
        </div>

        <h3 className="mt-5 text-sm font-extrabold text-heading">
          Teaching days
        </h3>
        <p className="text-xs text-text-secondary mt-0.5">
          Tap the days you teach.
        </p>
        <div className="flex gap-1.5 mt-2.5">
          {DAY_OPTIONS.map((option) => {
            const active = teachesDays.includes(option.value);
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => toggleDay(option.value)}
                aria-pressed={active}
                aria-label={option.long}
                className={`flex-1 inline-flex items-center justify-center h-11 rounded-xl text-sm font-extrabold transition-colors duration-150 cursor-pointer ${
                  active
                    ? "bg-section text-text-on-section"
                    : "border border-border text-text-secondary hover:text-text"
                }`}
              >
                {option.short}
              </button>
            );
          })}
        </div>

        {(teachesWeekday || teachesWeekend) && (
          <>
            <h3 className="mt-5 text-sm font-extrabold text-heading">Hours</h3>
            <p className="text-xs text-text-secondary mt-0.5">
              Weekdays and the weekend can have different hours.
            </p>

            {teachesWeekday && (
              <HourBox
                label={weekdayLabel}
                startId="weekday-start"
                endId="weekday-end"
                startValue={weekdayStart}
                endValue={weekdayEnd}
                onStartChange={setWeekdayStart}
                onEndChange={setWeekdayEnd}
                startError={fieldErrors.weekdayStart ?? null}
                endError={fieldErrors.weekdayEnd ?? null}
              />
            )}
            {teachesWeekend && (
              <HourBox
                label={weekendLabel}
                startId="weekend-start"
                endId="weekend-end"
                startValue={weekendStart}
                endValue={weekendEnd}
                onStartChange={setWeekendStart}
                onEndChange={setWeekendEnd}
                startError={fieldErrors.weekendStart ?? null}
                endError={fieldErrors.weekendEnd ?? null}
              />
            )}
          </>
        )}

        <PreviewBox
          weekdayLabel={weekdayLabel}
          weekdayStart={weekdayStart}
          weekdayEnd={weekdayEnd}
          weekdayShown={teachesWeekday}
          weekendLabel={weekendLabel}
          weekendStart={weekendStart}
          weekendEnd={weekendEnd}
          weekendShown={teachesWeekend}
          perWeek={previewPerWeek}
          startDate={startDate}
          endDate={endDate}
        />

        {errorMessage && (
          <p role="alert" aria-live="polite" className="mt-3 text-sm text-danger">
            {errorMessage}
          </p>
        )}

        {/* Phone layout: Save/Cancel stacked + Delete under them in red */}
        <div className="mt-5 flex flex-col gap-2.5 tablet:hidden">
          <button
            type="submit"
            disabled={isPending}
            className="inline-flex items-center justify-center h-12 px-6 rounded-button bg-accent text-on-accent font-extrabold text-sm transition-opacity duration-150 enabled:cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed hover:opacity-90 active:scale-[0.97]"
          >
            {isPending ? "Saving…" : "Save season"}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center justify-center h-12 px-6 rounded-button border-[1.5px] border-border text-heading font-extrabold text-sm transition-colors duration-150 hover:border-text-secondary cursor-pointer"
          >
            Cancel
          </button>
          {season !== null && onDelete && (
            <button
              type="button"
              onClick={() => onDelete(season)}
              disabled={isPending}
              className="text-center py-2 text-sm font-extrabold text-danger hover:opacity-80 transition-opacity duration-150 enabled:cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Delete season
            </button>
          )}
        </div>

        {/* Desktop layout: Delete pinned left, Save/Cancel right */}
        <div className="hidden tablet:flex items-center justify-between gap-3 mt-6 pt-4 border-t border-border">
          {season !== null && onDelete ? (
            <button
              type="button"
              onClick={() => onDelete(season)}
              disabled={isPending}
              className="text-sm font-extrabold text-danger hover:opacity-80 transition-opacity duration-150 enabled:cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Delete season
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center justify-center h-12 px-6 rounded-button border-[1.5px] border-border text-heading font-extrabold text-sm transition-colors duration-150 hover:border-text-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="inline-flex items-center justify-center h-12 px-6 rounded-button bg-accent text-on-accent font-extrabold text-sm transition-opacity duration-150 enabled:cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed hover:opacity-90 active:scale-[0.97]"
            >
              {isPending ? "Saving…" : "Save season"}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}

function FieldLabel({
  htmlFor,
  className = "",
  children,
}: {
  htmlFor: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className={`block text-xs font-bold text-text-secondary mb-1.5 ${className}`}
    >
      {children}
    </label>
  );
}

const fieldInputClass =
  "block w-full h-11 px-3.5 rounded-xl border border-border bg-surface-raised text-heading text-sm font-semibold focus:outline focus:outline-2 focus:outline-focus-ring";

function HourBox({
  label,
  startId,
  endId,
  startValue,
  endValue,
  onStartChange,
  onEndChange,
  startError,
  endError,
}: {
  label: string;
  startId: string;
  endId: string;
  startValue: string;
  endValue: string;
  onStartChange: (value: string) => void;
  onEndChange: (value: string) => void;
  startError: string | null;
  endError: string | null;
}) {
  return (
    <div className="mt-3 p-3.5 rounded-xl bg-surface-soft">
      <p className="text-[13px] font-extrabold text-accent mb-2">{label}</p>
      <div className="flex gap-2.5 items-end">
        <div className="flex-1 min-w-0">
          <FieldLabel htmlFor={startId}>Starts</FieldLabel>
          <TimeSelect
            id={startId}
            value={startValue}
            onChange={onStartChange}
            className={fieldInputClass}
          />
          {startError && <p className="text-xs text-danger mt-1">{startError}</p>}
        </div>
        <span className="pb-3 text-sm text-text-secondary">to</span>
        <div className="flex-1 min-w-0">
          <FieldLabel htmlFor={endId}>Ends</FieldLabel>
          <TimeSelect
            id={endId}
            value={endValue}
            onChange={onEndChange}
            className={fieldInputClass}
          />
          {endError && <p className="text-xs text-danger mt-1">{endError}</p>}
        </div>
      </div>
    </div>
  );
}

function PreviewBox({
  weekdayLabel,
  weekdayStart,
  weekdayEnd,
  weekdayShown,
  weekendLabel,
  weekendStart,
  weekendEnd,
  weekendShown,
  perWeek,
  startDate,
  endDate,
}: {
  weekdayLabel: string;
  weekdayStart: string;
  weekdayEnd: string;
  weekdayShown: boolean;
  weekendLabel: string;
  weekendStart: string;
  weekendEnd: string;
  weekendShown: boolean;
  perWeek: number;
  startDate: string;
  endDate: string;
}) {
  const weekdayLine =
    weekdayShown && weekdayStart && weekdayEnd
      ? `${weekdayLabel}: ${formatHourRange(weekdayStart, weekdayEnd)}`
      : null;
  const weekendLine =
    weekendShown && weekendStart && weekendEnd
      ? `${weekendLabel}: ${formatHourRange(weekendStart, weekendEnd)}`
      : null;

  const range =
    isValidDateIso(startDate) && isValidDateIso(endDate)
      ? `${formatMonthDay(startDate)} to ${startDate.slice(0, 4) === endDate.slice(0, 4) ? formatMonthDay(endDate) : formatMonthDayYear(endDate)}`
      : null;

  return (
    <div className="mt-5 p-3.5 rounded-xl border border-dashed border-border">
      <p className="text-[11px] font-extrabold tracking-[0.08em] text-text-secondary">
        PARENTS WILL SEE
      </p>
      {weekdayLine ? (
        <p className="mt-1.5 text-sm text-heading">
          <strong className="font-extrabold">{weekdayLabel}</strong>{" "}
          {formatHourRange(weekdayStart, weekdayEnd)}
        </p>
      ) : (
        weekdayShown && (
          <p className="mt-1.5 text-sm text-text-secondary">
            {weekdayLabel}: pick start and end hours.
          </p>
        )
      )}
      {weekendLine ? (
        <p className="mt-0.5 text-sm text-heading">
          <strong className="font-extrabold">{weekendLabel}</strong>{" "}
          {formatHourRange(weekendStart, weekendEnd)}
        </p>
      ) : (
        weekendShown && (
          <p className="mt-0.5 text-sm text-text-secondary">
            {weekendLabel}: pick start and end hours.
          </p>
        )
      )}
      <p className="mt-1.5 text-xs text-text-secondary">
        {formatHoursLabel(perWeek)} a week{range ? ` · ${range}` : ""}
      </p>
    </div>
  );
}

function formatHoursLabel(hours: number): string {
  if (hours <= 0) return "0 hrs";
  if (hours === Math.floor(hours)) return `${hours} hrs`;
  return `${hours.toFixed(1).replace(/\.0$/, "")} hrs`;
}
