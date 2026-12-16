"use client";

import { useEffect, useRef, useState } from "react";
import type {
  CreatePoolClosureBody,
  LessonLocation,
  PatchPoolClosureBody,
  PoolClosure,
} from "@swim-app/shared";

import styles from "./CoachAvailabilityContent.module.css";

interface InitialValues {
  locationId: string;
  startDate: string;
  endDate: string;
  note: string;
}

interface Props {
  open: boolean;
  closure: PoolClosure | null;
  // Pre-selected pool when opening the form from a specific Pool card's "Add
  // closure" button. Ignored on edit; the existing closure's pool is locked.
  initialLocationId: string | null;
  // Overrides the normal seed (empty or from `closure`). Used when the impact
  // modal sends the user back to the form so their entered values persist.
  initialValues?: InitialValues | null;
  pools: LessonLocation[];
  onCancel: () => void;
  onSubmit: (
    body: CreatePoolClosureBody | PatchPoolClosureBody,
    mode: "create" | "patch",
  ) => Promise<string | null>;
  isPending: boolean;
}

export default function PoolClosureFormModal({
  open,
  closure,
  initialLocationId,
  initialValues,
  pools,
  onCancel,
  onSubmit,
  isPending,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [locationId, setLocationId] = useState<string>("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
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
    if (initialValues) {
      // Returning from the impact modal: restore what the coach just typed.
      setLocationId(initialValues.locationId);
      setStartDate(initialValues.startDate);
      setEndDate(initialValues.endDate);
      setNote(initialValues.note);
    } else if (closure) {
      setLocationId(closure.locationId);
      setStartDate(closure.startDate);
      setEndDate(closure.endDate);
      setNote(closure.note ?? "");
    } else {
      setLocationId(initialLocationId ?? pools[0]?.id ?? "");
      setStartDate("");
      setEndDate("");
      setNote("");
    }
    setErrorMessage(null);
  }, [open, closure, initialLocationId, initialValues, pools]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (!locationId) {
      setErrorMessage("Pick a pool.");
      return;
    }
    if (!startDate) {
      setErrorMessage("Pick a start date.");
      return;
    }
    if (!endDate) {
      setErrorMessage("Pick an end date.");
      return;
    }
    if (endDate < startDate) {
      setErrorMessage("End date must be on or after start date.");
      return;
    }

    const trimmedNote = note.trim();
    if (isEdit) {
      const body: PatchPoolClosureBody = {
        startDate,
        endDate,
        note: trimmedNote.length > 0 ? trimmedNote : null,
      };
      const message = await onSubmit(body, "patch");
      if (message) setErrorMessage(message);
      return;
    }

    const body: CreatePoolClosureBody = {
      locationId,
      startDate,
      endDate,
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
      aria-labelledby="pool-closure-form-title"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
        <div className="flex flex-col gap-1">
          <h2
            id="pool-closure-form-title"
            className="text-lg font-heading font-semibold text-text leading-tight"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            {isEdit ? "Edit closure" : "Add closure"}
          </h2>
          <p className="text-sm text-text-secondary">
            Parents won't be able to book this pool on these dates. Existing
            lessons stay on the calendar for you to reschedule.
          </p>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="pool-closure-pool" className={labelClass}>
            Pool
          </label>
          <select
            id="pool-closure-pool"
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

        <div className="grid grid-cols-1 tablet:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="pool-closure-start-date" className={labelClass}>
              From
            </label>
            <input
              id="pool-closure-start-date"
              type="date"
              required
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              className={inputClass}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="pool-closure-end-date" className={labelClass}>
              To
            </label>
            <input
              id="pool-closure-end-date"
              type="date"
              required
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
              className={inputClass}
            />
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="pool-closure-note" className={labelClass}>
            Note (optional)
          </label>
          <textarea
            id="pool-closure-note"
            rows={2}
            maxLength={500}
            placeholder="e.g. Pool maintenance"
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
