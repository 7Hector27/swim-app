"use client";

import { useEffect, useRef, useState } from "react";
import type {
  CreatePoolClosureYearlyBody,
  LessonLocation,
  PatchPoolClosureYearlyBody,
  PoolClosureYearly,
} from "@swim-app/shared";

import styles from "./CoachPoolsContent.module.css";

interface Props {
  open: boolean;
  closure: PoolClosureYearly | null;
  initialLocationId: string | null;
  pools: LessonLocation[];
  onCancel: () => void;
  onSubmit: (
    body: CreatePoolClosureYearlyBody | PatchPoolClosureYearlyBody,
    mode: "create" | "patch",
  ) => Promise<string | null>;
  isPending: boolean;
}

const MONTHS = [
  { value: 1, label: "Jan" },
  { value: 2, label: "Feb" },
  { value: 3, label: "Mar" },
  { value: 4, label: "Apr" },
  { value: 5, label: "May" },
  { value: 6, label: "Jun" },
  { value: 7, label: "Jul" },
  { value: 8, label: "Aug" },
  { value: 9, label: "Sep" },
  { value: 10, label: "Oct" },
  { value: 11, label: "Nov" },
  { value: 12, label: "Dec" },
] as const;

// Max day each month can hold. Feb uses 29 so leap-year closures can end on
// Feb 29; the backend's leap-year logic treats (2, 28) as "last day of Feb"
// and still covers Feb 29 in leap years.
const MAX_DAYS: Record<number, number> = {
  1: 31,
  2: 29,
  3: 31,
  4: 30,
  5: 31,
  6: 30,
  7: 31,
  8: 31,
  9: 30,
  10: 31,
  11: 30,
  12: 31,
};

function daysForMonth(month: number): number {
  return MAX_DAYS[month] ?? 31;
}

export default function YearlyClosureFormModal({
  open,
  closure,
  initialLocationId,
  pools,
  onCancel,
  onSubmit,
  isPending,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [locationId, setLocationId] = useState<string>("");
  const [startMonth, setStartMonth] = useState<number>(1);
  const [startDay, setStartDay] = useState<number>(1);
  const [endMonth, setEndMonth] = useState<number>(1);
  const [endDay, setEndDay] = useState<number>(1);
  const [note, setNote] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isEdit = closure !== null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (closure) {
      setLocationId(closure.locationId);
      setStartMonth(closure.startMonth);
      setStartDay(closure.startDay);
      setEndMonth(closure.endMonth);
      setEndDay(closure.endDay);
      setNote(closure.note ?? "");
    } else {
      setLocationId(initialLocationId ?? pools[0]?.id ?? "");
      setStartMonth(1);
      setStartDay(1);
      setEndMonth(1);
      setEndDay(1);
      setNote("");
    }
    setErrorMessage(null);
  }, [open, closure, initialLocationId, pools]);

  // Clamp the day picker when the month changes so a user can't leave
  // a stale Jan 31 after switching to Feb.
  useEffect(() => {
    const cap = daysForMonth(startMonth);
    if (startDay > cap) setStartDay(cap);
  }, [startMonth, startDay]);
  useEffect(() => {
    const cap = daysForMonth(endMonth);
    if (endDay > cap) setEndDay(cap);
  }, [endMonth, endDay]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!locationId) {
      setErrorMessage("Pick a pool.");
      return;
    }

    const trimmedNote = note.trim();
    if (isEdit) {
      const body: PatchPoolClosureYearlyBody = {
        startMonth,
        startDay,
        endMonth,
        endDay,
        note: trimmedNote.length > 0 ? trimmedNote : null,
      };
      const message = await onSubmit(body, "patch");
      if (message) setErrorMessage(message);
      return;
    }

    const body: CreatePoolClosureYearlyBody = {
      locationId,
      startMonth,
      startDay,
      endMonth,
      endDay,
      ...(trimmedNote.length > 0 && { note: trimmedNote }),
    };
    const message = await onSubmit(body, "create");
    if (message) setErrorMessage(message);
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

  const inputClass =
    "h-11 px-3 rounded-button border border-border bg-background text-text text-sm focus:outline focus:outline-2 focus:outline-focus-ring";
  const labelClass = "text-sm font-semibold text-text";

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      onClick={handleBackdropClick}
      onCancel={onCancel}
      aria-labelledby="yearly-closure-form-title"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
        <div className="flex flex-col gap-1">
          <h2
            id="yearly-closure-form-title"
            className="text-lg font-heading font-semibold text-text leading-tight"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            {isEdit ? "Edit yearly closure" : "Add yearly closure"}
          </h2>
          <p className="text-sm text-text-secondary">
            Blocks this pool every year on the same dates. Use for seasonal
            closures like winter hours or routine maintenance months.
          </p>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="yearly-closure-pool" className={labelClass}>
            Pool
          </label>
          <select
            id="yearly-closure-pool"
            value={locationId}
            onChange={(event) => setLocationId(event.target.value)}
            disabled={isEdit}
            className={inputClass}
          >
            {pools.map((pool) => (
              <option key={pool.id} value={pool.id}>
                {pool.name}
              </option>
            ))}
          </select>
        </div>

        <fieldset className="flex flex-col gap-3">
          <legend className={labelClass}>From</legend>
          <div className="grid grid-cols-2 gap-3">
            <select
              aria-label="Start month"
              value={startMonth}
              onChange={(event) => setStartMonth(Number(event.target.value))}
              className={inputClass}
            >
              {MONTHS.map((month) => (
                <option key={month.value} value={month.value}>
                  {month.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Start day"
              value={startDay}
              onChange={(event) => setStartDay(Number(event.target.value))}
              className={inputClass}
            >
              {Array.from({ length: daysForMonth(startMonth) }, (_, index) => index + 1).map(
                (day) => (
                  <option key={day} value={day}>
                    {day}
                  </option>
                ),
              )}
            </select>
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className={labelClass}>To</legend>
          <div className="grid grid-cols-2 gap-3">
            <select
              aria-label="End month"
              value={endMonth}
              onChange={(event) => setEndMonth(Number(event.target.value))}
              className={inputClass}
            >
              {MONTHS.map((month) => (
                <option key={month.value} value={month.value}>
                  {month.label}
                </option>
              ))}
            </select>
            <select
              aria-label="End day"
              value={endDay}
              onChange={(event) => setEndDay(Number(event.target.value))}
              className={inputClass}
            >
              {Array.from({ length: daysForMonth(endMonth) }, (_, index) => index + 1).map(
                (day) => (
                  <option key={day} value={day}>
                    {day}
                  </option>
                ),
              )}
            </select>
          </div>
          <p className="text-xs text-text-secondary">
            Ranges can wrap the year end (e.g. Nov 1 to Feb 28).
          </p>
        </fieldset>

        <div className="flex flex-col gap-1">
          <label htmlFor="yearly-closure-note" className={labelClass}>
            Note (optional)
          </label>
          <textarea
            id="yearly-closure-note"
            rows={2}
            maxLength={500}
            placeholder="e.g. Winter closure"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className="px-3 py-2 rounded-button border border-border bg-background text-text text-sm focus:outline focus:outline-2 focus:outline-focus-ring"
          />
          <p className="text-xs text-text-secondary">{note.length}/500</p>
        </div>

        {errorMessage && (
          <p role="alert" aria-live="polite" className="text-sm text-danger">
            {errorMessage}
          </p>
        )}

        <div className="flex gap-3 justify-end flex-wrap">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center justify-center h-11 px-5 rounded-button border border-border text-text font-semibold text-sm transition-colors duration-150 hover:border-text-secondary"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isPending}
            className="inline-flex items-center justify-center h-11 px-5 rounded-button bg-button-primary-background text-button-primary-text font-bold text-sm transition-opacity duration-150 disabled:opacity-60 hover:opacity-90 active:scale-[0.97]"
          >
            {isPending ? "Saving…" : isEdit ? "Save closure" : "Add closure"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
