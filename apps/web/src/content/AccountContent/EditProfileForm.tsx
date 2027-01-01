"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import SessionErrorText from "@/components/SessionErrorText";

import { updateProfile } from "./actions";
import type { EditState } from "./actions";
import styles from "./AccountContent.module.css";
import FieldError from "@/components/FieldError";

const initialState: EditState = { status: "idle" };

interface EditProfileFormProps {
  initialFullName: string | null;
  initialPhone: string | null;
  email: string;
}

// Save button crossfade timings. 160ms matches the button-press feedback
// spec; the "Saved" label dwells ~1.4s so the confirmation registers
// without lingering, then blurs back to "Save changes".
const SWAP_FADE_MS = 160;
const SAVED_DWELL_MS = 1400;

export default function EditProfileForm({
  initialFullName,
  initialPhone,
  email,
}: EditProfileFormProps) {
  const [state, formAction, isPending] = useActionState(updateProfile, initialState);
  // Controlled so React's reset after a form action can't put the old
  // values back.
  const [fullName, setFullName] = useState(initialFullName ?? "");
  const [phone, setPhone] = useState(initialPhone ?? "");
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [swapping, setSwapping] = useState(false);

  const fieldErrors = state.status === "field_errors" ? state.errors : {};
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  // On a successful save, run the label crossfade. The button is
  // controlled by `dirty` + `confirming`: once dirty is false and
  // confirming is off, the primary is back to "Save changes" and
  // disabled.
  useEffect(() => {
    if (state.status !== "success") return;
    const timers = timersRef.current;
    for (const timer of timers) clearTimeout(timer);
    timers.length = 0;
    setSwapping(true);
    setDirty(false);
    timers.push(
      setTimeout(() => {
        setConfirming(true);
        setSwapping(false);
      }, SWAP_FADE_MS),
    );
    timers.push(
      setTimeout(() => {
        setSwapping(true);
      }, SWAP_FADE_MS + SAVED_DWELL_MS),
    );
    timers.push(
      setTimeout(() => {
        setConfirming(false);
        setSwapping(false);
      }, SWAP_FADE_MS * 2 + SAVED_DWELL_MS),
    );
    return () => {
      for (const timer of timers) clearTimeout(timer);
      timers.length = 0;
    };
  }, [state]);

  const saveLabel = confirming ? (
    <span className={styles.saveLabel}>
      <CheckIcon />
      Saved
    </span>
  ) : (
    <span className={styles.saveLabel}>{isPending ? "Saving\u2026" : "Save changes"}</span>
  );

  const canSubmit = dirty && !isPending && !confirming;

  return (
    <form
      action={formAction}
      noValidate
      className="flex flex-col gap-5"
      onChange={() => setDirty(true)}
    >
      {state.status === "error" && (
        <p aria-live="polite" className="text-danger text-sm">
          <SessionErrorText message={state.message} />
        </p>
      )}

      <div className="grid grid-cols-1 tablet:grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="fullName" className="text-sm font-semibold text-heading">
            Full name
          </label>
          <input
            id="fullName"
            name="fullName"
            type="text"
            autoComplete="name"
            required
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            aria-invalid={fieldErrors["fullName"] !== undefined}
            {...(fieldErrors["fullName"] && { "aria-describedby": "fullName-error" })}
            className="h-12 px-4 rounded-[12px] border border-border bg-background text-text placeholder:text-text-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)]"
          />
          <FieldError id="fullName-error" message={fieldErrors["fullName"]} />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="phone" className="text-sm font-semibold text-heading">
            Phone{" "}
            <span className="font-normal text-text-secondary">(optional)</span>
          </label>
          <input
            id="phone"
            name="phone"
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            aria-invalid={fieldErrors["phone"] !== undefined}
            {...(fieldErrors["phone"] && { "aria-describedby": "phone-error" })}
            placeholder="(949) 555-0000"
            className="h-12 px-4 rounded-[12px] border border-border bg-background text-text placeholder:text-text-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)]"
          />
          <FieldError id="phone-error" message={fieldErrors["phone"]} />
        </div>

        <div className="flex flex-col gap-1.5 tablet:col-span-2">
          <label htmlFor="email" className="text-sm font-semibold text-heading">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            readOnly
            value={email}
            aria-readonly="true"
            className="h-12 px-4 rounded-[12px] border border-border bg-surface-soft text-text-secondary"
          />
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={!canSubmit}
          aria-live="polite"
          data-testid="account-save-changes"
          className={`${swapping ? styles.saveSwap : ""} inline-flex items-center justify-center rounded-button bg-button-primary-background text-button-primary-text font-bold text-sm min-h-13 px-6 transition-[transform,opacity] duration-150 motion-reduce:transition-opacity active:scale-[0.97] motion-reduce:active:scale-100 disabled:opacity-40 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]`}
        >
          {saveLabel}
        </button>
      </div>
    </form>
  );
}

function CheckIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="5,12 10,17 19,7" />
    </svg>
  );
}
