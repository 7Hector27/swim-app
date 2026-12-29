"use client";

import { useEffect, useRef, useState } from "react";
import type { LessonLocation } from "@swim-app/shared";

import styles from "./HomePoolDialog.module.css";

// ADR 040 — Add / Edit modal for a family's home pool.
//
// Shared by the Add and Edit flows on the coach family page. The caller
// supplies an `initial` pool for edit, and gets both the raw patch body
// (for the PATCH call) and the post-submit location on success so the
// list can hot-swap the row.

interface FormValues {
  name: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  isDefault: boolean;
}

interface Props {
  open: boolean;
  // Parent flips this true for the duration of the exit transition —
  // the dialog stays mounted, the form plays its data-state="closed"
  // animation, then the parent flips `open` false to actually close.
  closing: boolean;
  mode: "create" | "edit";
  initial: LessonLocation | null;
  // When true, there's already another active default; the "Use as default"
  // toggle still works but we show a hint that it'll replace the other.
  anotherDefaultExists: boolean;
  // An unapproved pool can't replace an approved default (ADR 044), so the
  // toggle is off until the pool is approved.
  isDefaultLocked: boolean;
  submitting: boolean;
  errorMessage: string | null;
  onSubmit: (values: FormValues) => void;
  onClose: () => void;
}

function initialForm(initial: LessonLocation | null): FormValues {
  if (!initial) {
    return { name: "", address: "", city: "", state: "CA", zip: "", isDefault: false };
  }
  return {
    name: initial.name,
    address: initial.address,
    city: initial.city,
    state: initial.state,
    zip: initial.zip,
    isDefault: initial.isDefaultHomePool,
  };
}

export default function HomePoolDialog({
  open,
  closing,
  mode,
  initial,
  anotherDefaultExists,
  isDefaultLocked,
  submitting,
  errorMessage,
  onSubmit,
  onClose,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState<FormValues>(initialForm(initial));

  useEffect(() => {
    if (open) setValues(initialForm(initial));
  }, [open, initial]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    // Keep the dialog in the top layer while `closing` is true so the
    // exit transition can play; only call .close() once the parent
    // flips open to false.
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    onSubmit(values);
  }

  const title = mode === "create" ? "Add home pool" : "Edit home pool";
  const dataState = closing ? "closed" : "open";

  return (
    <dialog
      ref={dialogRef}
      // Esc fires the native 'cancel' event which closes the dialog
      // immediately — bypassing the animated close. preventDefault
      // keeps the dialog in the top layer; onClose then runs the
      // same animated path the Cancel button uses, and the useEffect
      // below calls .close() once `open` flips (which also returns
      // focus to the trigger).
      onCancel={(event) => {
        event.preventDefault();
        if (submitting) return;
        onClose();
      }}
      data-state={dataState}
      className={`${styles.dialog} rounded-card border border-border bg-background p-0 max-w-md w-full`}
    >
      <form
        onSubmit={handleSubmit}
        className={`${styles.form} flex flex-col gap-4 p-5`}
        data-state={dataState}
        inert={closing || undefined}
      >
        <h2 className="font-heading text-xl text-heading">{title}</h2>

        <label className="flex flex-col gap-1 text-sm text-text">
          Pool name
          <input
            type="text"
            value={values.name}
            onChange={(event) => setValues((prev) => ({ ...prev, name: event.target.value }))}
            placeholder="Altair community pool"
            required
            className="min-h-[44px] rounded-input border border-border bg-background px-3 text-sm"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm text-text">
          Street address
          <input
            type="text"
            value={values.address}
            onChange={(event) => setValues((prev) => ({ ...prev, address: event.target.value }))}
            placeholder="15521 Valley Oak Dr"
            required
            className="min-h-[44px] rounded-input border border-border bg-background px-3 text-sm"
          />
        </label>

        <div className="grid grid-cols-[1fr_6ch_8ch] gap-2">
          <label className="flex flex-col gap-1 text-sm text-text">
            City
            <input
              type="text"
              value={values.city}
              onChange={(event) => setValues((prev) => ({ ...prev, city: event.target.value }))}
              required
              className="min-h-[44px] rounded-input border border-border bg-background px-3 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm text-text">
            State
            <input
              type="text"
              value={values.state}
              onChange={(event) =>
                setValues((prev) => ({ ...prev, state: event.target.value.toUpperCase().slice(0, 2) }))
              }
              maxLength={2}
              required
              className="min-h-[44px] rounded-input border border-border bg-background px-3 text-sm uppercase"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm text-text">
            ZIP
            <input
              type="text"
              value={values.zip}
              onChange={(event) => setValues((prev) => ({ ...prev, zip: event.target.value }))}
              required
              className="min-h-[44px] rounded-input border border-border bg-background px-3 text-sm"
            />
          </label>
        </div>

        <label className="flex items-start gap-2 text-sm text-text">
          <input
            type="checkbox"
            checked={values.isDefault}
            disabled={isDefaultLocked}
            onChange={(event) =>
              setValues((prev) => ({ ...prev, isDefault: event.target.checked }))
            }
            className="mt-1"
          />
          <span className="flex flex-col gap-1">
            <span className="font-semibold">Use as default</span>
            <span className="text-xs text-text-secondary">
              {isDefaultLocked
                ? "Approve this pool first. The family's current default stays until then."
                : "Booking and reschedule pickers will preselect this pool for this family instead of the shared default."}
              {anotherDefaultExists && values.isDefault && (
                <>
                  {" "}
                  Replaces the family's current default.
                </>
              )}
            </span>
          </span>
        </label>

        {errorMessage !== null && (
          <p role="alert" className="text-sm text-danger">
            {errorMessage}
          </p>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="min-h-[44px] px-4 rounded-full border-2 border-button-outline text-button-outline text-sm font-bold"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[44px] px-4 rounded-full bg-button text-button-text text-sm font-bold"
          >
            {submitting ? "Saving…" : mode === "create" ? "Add pool" : "Save"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
