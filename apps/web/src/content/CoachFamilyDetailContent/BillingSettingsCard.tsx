"use client";

import { useState, useTransition } from "react";
import type {
  CoachUpdateHouseholdBillingBody,
  HouseholdBillingSummary,
} from "@swim-app/shared";

import { patchFamilyBillingAction } from "./actions";

// ADR 043 — Billing settings card on the coach family detail page.
// Shows the family's effective usual group size (coach override or
// derived from active swimmers), the "4-kid OK" opt-in, and the
// "always charge 1-kid rate" override. Each change writes an audit
// row server-side.

interface Props {
  householdId: string;
  initial: HouseholdBillingSummary;
}

type UsualGroupChoice = "auto" | 1 | 2 | 3 | 4;

function toChoice(value: HouseholdBillingSummary["usualGroupSize"]): UsualGroupChoice {
  return value ?? "auto";
}

export default function BillingSettingsCard({ householdId, initial }: Props) {
  const [current, setCurrent] = useState<HouseholdBillingSummary>(initial);
  const [draft, setDraft] = useState<HouseholdBillingSummary>(initial);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const dirty =
    draft.usualGroupSize !== current.usualGroupSize ||
    draft.allowFourKidLessons !== current.allowFourKidLessons ||
    draft.alwaysChargeOneKidRate !== current.alwaysChargeOneKidRate;

  function setChoice(choice: UsualGroupChoice) {
    const value: HouseholdBillingSummary["usualGroupSize"] =
      choice === "auto" ? null : choice;
    setDraft((prev) => ({ ...prev, usualGroupSize: value }));
    setSaved(false);
  }

  function handleSave() {
    setError(null);
    startTransition(async () => {
      const body: CoachUpdateHouseholdBillingBody = {};
      if (draft.usualGroupSize !== current.usualGroupSize) {
        body.usualGroupSize = draft.usualGroupSize;
      }
      if (draft.allowFourKidLessons !== current.allowFourKidLessons) {
        body.allowFourKidLessons = draft.allowFourKidLessons;
      }
      if (draft.alwaysChargeOneKidRate !== current.alwaysChargeOneKidRate) {
        body.alwaysChargeOneKidRate = draft.alwaysChargeOneKidRate;
      }
      const result = await patchFamilyBillingAction(householdId, body);
      if (result.kind !== "ok") {
        setError(result.message);
        return;
      }
      setCurrent(result.data);
      setDraft(result.data);
      setSaved(true);
    });
  }

  function handleReset() {
    setDraft(current);
    setError(null);
    setSaved(false);
  }

  const choice = toChoice(draft.usualGroupSize);
  const autoHint =
    draft.usualGroupSize === null
      ? `Auto picks ${draft.effectiveUsualGroupSize} based on ${draft.activeSwimmerCount} active swimmer${draft.activeSwimmerCount === 1 ? "" : "s"}.`
      : null;

  return (
    <section
      aria-label="Billing settings"
      data-testid="family-billing-card"
      className="rounded-card border border-border bg-background p-5 flex flex-col gap-4"
    >
      <header className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">
            Billing settings
          </p>
          <p className="text-xs text-text-secondary mt-1">
            Controls what this family sees for packages and what we charge on booking.
          </p>
        </div>
      </header>

      <div className="flex flex-col gap-2">
        <label
          htmlFor={`usual-group-${householdId}`}
          className="text-xs font-semibold text-text"
        >
          Usual group size
        </label>
        <select
          id={`usual-group-${householdId}`}
          value={String(choice)}
          onChange={(event) => {
            const raw = event.target.value;
            if (raw === "auto") setChoice("auto");
            else setChoice(Number(raw) as 1 | 2 | 3 | 4);
          }}
          disabled={pending}
          className="min-h-[44px] rounded-input border border-border bg-background px-3 text-sm text-text w-full max-w-xs"
          data-testid="family-billing-usual-group"
        >
          <option value="auto">Auto (from active swimmers)</option>
          <option value="1">1 swimmer (private)</option>
          <option value="2">2 swimmers (2-kid)</option>
          <option value="3">3 swimmers (3-kid)</option>
          <option value="4">4 swimmers (4-kid)</option>
        </select>
        {autoHint ? (
          <p className="text-xs text-text-secondary">{autoHint}</p>
        ) : null}
      </div>

      <label className="flex items-center justify-between gap-3 cursor-pointer">
        <span className="flex flex-col gap-0.5">
          <span className="text-sm font-semibold text-text">Allow 4-kid lessons</span>
          <span className="text-xs text-text-secondary">
            Parents can book 4-swimmer lessons and buy the 4-swimmer package.
          </span>
        </span>
        <input
          type="checkbox"
          checked={draft.allowFourKidLessons}
          onChange={(event) =>
            setDraft((prev) => ({
              ...prev,
              allowFourKidLessons: event.target.checked,
            }))
          }
          disabled={pending}
          data-testid="family-billing-allow-four-kid"
          className="h-5 w-5 shrink-0"
        />
      </label>

      <label className="flex items-center justify-between gap-3 cursor-pointer">
        <span className="flex flex-col gap-0.5">
          <span className="text-sm font-semibold text-text">
            Always charge 1-kid rate
          </span>
          <span className="text-xs text-text-secondary">
            Every lesson for this family is priced at $120/hr regardless of how many swimmers are in the slot.
          </span>
        </span>
        <input
          type="checkbox"
          checked={draft.alwaysChargeOneKidRate}
          onChange={(event) =>
            setDraft((prev) => ({
              ...prev,
              alwaysChargeOneKidRate: event.target.checked,
            }))
          }
          disabled={pending}
          data-testid="family-billing-always-one-kid"
          className="h-5 w-5 shrink-0"
        />
      </label>

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {saved && !dirty ? (
        <p role="status" className="text-xs text-text-secondary">
          Saved.
        </p>
      ) : null}

      <div className="flex items-center justify-end gap-2">
        {dirty ? (
          <button
            type="button"
            onClick={handleReset}
            disabled={pending}
            className="min-h-[44px] px-4 rounded-full border border-border text-text text-sm font-semibold"
          >
            Discard
          </button>
        ) : null}
        <button
          type="button"
          onClick={handleSave}
          disabled={pending || !dirty}
          data-testid="family-billing-save"
          className="min-h-[44px] px-4 rounded-full bg-button-primary-background text-button-primary-text text-sm font-bold disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save billing"}
        </button>
      </div>
    </section>
  );
}
