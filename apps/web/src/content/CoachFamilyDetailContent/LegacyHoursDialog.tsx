"use client";

import { useEffect, useState, useTransition } from "react";

import { hourlyRateCents } from "@swim-app/shared";

import { addFamilyLegacyHoursAction } from "./actions";
import styles from "./CoachFamilyDetailContent.module.css";

// ADR 043 — "Add old-package hours" modal. Credits hours × $120 to the
// family's balance and writes an audit row. Coach-only.
//
// Matches the other money-input modals on this page (AdjustBalanceModal
// etc.): div backdrop + flex centering + bg-ink/60, parent-controlled
// useAnimatedClose for the exit, Esc-only dismiss (no backdrop click so
// a stray tap doesn't discard an in-progress amount).

interface Props {
  householdId: string;
  closing: boolean;
  onClose: () => void;
  onSuccess: (newBalanceCents: number) => void;
}

const MAX_HOURS = 200;

function formatDollars(cents: number): string {
  const dollars = Math.floor(cents / 100);
  const remainder = cents % 100;
  if (remainder === 0) return `$${dollars.toLocaleString("en-US")}`;
  return `$${dollars.toLocaleString("en-US")}.${remainder.toString().padStart(2, "0")}`;
}

export default function LegacyHoursDialog({
  householdId,
  closing,
  onClose,
  onSuccess,
}: Props) {
  const [hoursText, setHoursText] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const hoursNumber = Number(hoursText);
  const hoursValid =
    hoursText.length > 0 &&
    Number.isFinite(hoursNumber) &&
    hoursNumber > 0 &&
    hoursNumber <= MAX_HOURS;
  const roundedCents = hoursValid
    ? Math.round(hoursNumber * hourlyRateCents(1))
    : 0;

  // Esc-only dismiss. Gated off while already closing or submitting so
  // a mid-exit keystroke doesn't fire onClose twice and a stray Esc
  // during save doesn't lose track of whether the credit landed.
  useEffect(() => {
    if (closing || pending) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closing, pending, onClose]);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!hoursValid) {
      setError("Hours must be between 0.25 and 200.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const body: { hours: number; note?: string } = { hours: hoursNumber };
      const trimmed = note.trim();
      if (trimmed.length > 0) body.note = trimmed;
      const result = await addFamilyLegacyHoursAction(householdId, body);
      if (result.kind !== "ok") {
        setError(result.message);
        return;
      }
      onSuccess(result.data.newBalanceCents);
    });
  }

  const dataState = closing ? "closed" : "open";
  return (
    <div
      className={`${styles.modalBackdrop} fixed inset-0 z-50 flex items-end tablet:items-center justify-center bg-ink/60 p-0 tablet:p-4`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="legacy-hours-title"
      data-testid="legacy-hours-modal"
      data-state={dataState}
      inert={closing || undefined}
    >
      <form
        onSubmit={handleSubmit}
        className={`${styles.modalPanel} w-full max-w-[480px] bg-background rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4`}
        data-state={dataState}
      >
        <div>
          <h2
            id="legacy-hours-title"
            className="font-heading text-xl text-heading"
          >
            Add old-package hours
          </h2>
          <p className="text-xs text-text-secondary mt-1">
            Credits the family&apos;s balance at $120 per hour. Use this for a
            package the family bought before this app existed.
          </p>
        </div>

        <label className="flex flex-col gap-1 text-sm text-text">
          Hours
          <input
            type="number"
            inputMode="decimal"
            step="0.25"
            min="0.25"
            max={MAX_HOURS}
            value={hoursText}
            onChange={(event) => {
              setHoursText(event.target.value);
              setError(null);
            }}
            required
            data-testid="legacy-hours-input"
            className="min-h-[44px] rounded-input border border-border bg-background px-3 text-sm"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm text-text">
          Note (optional)
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value.slice(0, 500))}
            rows={2}
            placeholder="2024 cannonball, paid Venmo"
            className="rounded-input border border-border bg-background px-3 py-2 text-sm resize-none"
          />
          <span className="text-[11px] text-text-secondary">
            Shows up on the family&apos;s balance history.
          </span>
        </label>

        <div
          className="rounded-card border border-border bg-surface-soft p-3"
          data-testid="legacy-hours-preview"
        >
          <p className="text-xs uppercase font-bold tracking-wider text-text-secondary">
            Preview
          </p>
          <p className="text-sm text-text mt-1">
            {hoursValid
              ? `Credits ${hoursNumber} hr${hoursNumber === 1 ? "" : "s"} × $120 = ${formatDollars(roundedCents)} to the family's balance.`
              : "Enter a number of hours to see the credit."}
          </p>
        </div>

        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="min-h-[44px] px-4 rounded-full border border-border text-text text-sm font-semibold disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={pending || !hoursValid}
            data-testid="legacy-hours-submit"
            className="min-h-[44px] px-4 rounded-full bg-button-primary-background text-button-primary-text text-sm font-bold disabled:opacity-60"
          >
            {pending ? "Saving…" : "Credit hours"}
          </button>
        </div>
      </form>
    </div>
  );
}
