"use client";

import { useEffect, useState } from "react";

interface Props {
  bookingMinAdvanceHours: number;
  onSave: (hours: number) => Promise<string | null>;
  isPending: boolean;
}

const MIN_HOURS = 0;
const MAX_HOURS = 168;

export default function BookingNoticeCard({
  bookingMinAdvanceHours,
  onSave,
  isPending,
}: Props) {
  const [value, setValue] = useState<string>(String(bookingMinAdvanceHours));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    setValue(String(bookingMinAdvanceHours));
  }, [bookingMinAdvanceHours]);

  useEffect(() => {
    if (savedAt === null) return;
    const timer = setTimeout(() => setSavedAt(null), 3000);
    return () => clearTimeout(timer);
  }, [savedAt]);

  const parsed = Number(value);
  const isValid =
    value.trim() !== "" &&
    Number.isInteger(parsed) &&
    parsed >= MIN_HOURS &&
    parsed <= MAX_HOURS;
  const isDirty = parsed !== bookingMinAdvanceHours;
  const canSave = isValid && isDirty && !isPending;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setErrorMessage(null);
    setSavedAt(null);
    const message = await onSave(parsed);
    if (message === null) {
      setSavedAt(Date.now());
    } else {
      setErrorMessage(message);
    }
  }

  return (
    <section
      aria-labelledby="booking-notice-title"
      className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6"
    >
      <h2
        id="booking-notice-title"
        className="text-xl font-heading font-semibold text-heading"
        style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
      >
        Booking notice
      </h2>
      <p className="text-xs text-text-secondary mt-1">
        Parents can&apos;t book a lesson that starts sooner than this. Your own
        bookings aren&apos;t affected.
      </p>

      <form onSubmit={handleSubmit} noValidate className="flex items-center gap-2.5 mt-3.5">
        <div className="flex items-center gap-2 h-11 px-3.5 rounded-xl border border-border bg-surface-raised">
          <input
            id="booking-min-advance-hours"
            type="number"
            inputMode="numeric"
            min={MIN_HOURS}
            max={MAX_HOURS}
            step={1}
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setErrorMessage(null);
              setSavedAt(null);
            }}
            disabled={isPending}
            aria-label="Hours in advance"
            aria-describedby="booking-min-advance-hours-hint"
            aria-invalid={!isValid && value.trim() !== ""}
            className="w-10 bg-transparent text-base font-extrabold text-heading focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          />
          <span className="text-sm text-text-secondary">hours</span>
        </div>
        <button
          type="submit"
          disabled={!canSave}
          className="inline-flex items-center justify-center h-11 px-5 rounded-button border-[1.5px] border-border text-sm font-extrabold transition-colors duration-150 enabled:text-heading enabled:hover:border-text-secondary enabled:cursor-pointer disabled:text-text-secondary disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {isPending ? "Saving…" : "Save"}
        </button>
      </form>
      <p id="booking-min-advance-hours-hint" className="sr-only">
        Whole hours between {MIN_HOURS} and {MAX_HOURS} (one week).
      </p>

      {errorMessage !== null && (
        <p
          role="alert"
          aria-live="polite"
          className="text-sm text-danger mt-2.5"
          data-testid="booking-notice-error"
        >
          {errorMessage}
        </p>
      )}
      {savedAt !== null && errorMessage === null && (
        <p
          role="status"
          aria-live="polite"
          className="text-sm text-text-secondary mt-2.5"
          data-testid="booking-notice-saved"
        >
          Saved.
        </p>
      )}
    </section>
  );
}
