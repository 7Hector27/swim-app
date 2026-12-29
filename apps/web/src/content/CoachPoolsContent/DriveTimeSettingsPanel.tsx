"use client";

import { useEffect, useState } from "react";

interface Props {
  maxFamilyPoolDriveMinutes: number;
  driveTimeBufferMinutes: number;
  onSave: (
    next: { maxFamilyPoolDriveMinutes: number; driveTimeBufferMinutes: number },
  ) => Promise<string | null>;
  isPending: boolean;
}

const MAX_DRIVE_MIN = 0;
const MAX_DRIVE_MAX = 240;
const BUFFER_MIN = 0;
const BUFFER_MAX = 60;

// Compact minutes stepper used by the Drive settings card. One stacked
// field per row: the drive limit for keeping a home pool's approval after an
// address change, and the buffer between lessons.
export default function DriveTimeSettingsPanel({
  maxFamilyPoolDriveMinutes,
  driveTimeBufferMinutes,
  onSave,
  isPending,
}: Props) {
  const [maxDrive, setMaxDrive] = useState<string>(
    String(maxFamilyPoolDriveMinutes),
  );
  const [buffer, setBuffer] = useState<string>(String(driveTimeBufferMinutes));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    setMaxDrive(String(maxFamilyPoolDriveMinutes));
  }, [maxFamilyPoolDriveMinutes]);
  useEffect(() => {
    setBuffer(String(driveTimeBufferMinutes));
  }, [driveTimeBufferMinutes]);

  useEffect(() => {
    if (savedAt === null) return;
    const timer = setTimeout(() => setSavedAt(null), 3000);
    return () => clearTimeout(timer);
  }, [savedAt]);

  const parsedMaxDrive = Number(maxDrive);
  const parsedBuffer = Number(buffer);
  const maxDriveValid =
    maxDrive.trim() !== "" &&
    Number.isInteger(parsedMaxDrive) &&
    parsedMaxDrive >= MAX_DRIVE_MIN &&
    parsedMaxDrive <= MAX_DRIVE_MAX;
  const bufferValid =
    buffer.trim() !== "" &&
    Number.isInteger(parsedBuffer) &&
    parsedBuffer >= BUFFER_MIN &&
    parsedBuffer <= BUFFER_MAX;
  const isDirty =
    parsedMaxDrive !== maxFamilyPoolDriveMinutes ||
    parsedBuffer !== driveTimeBufferMinutes;
  const canSave = maxDriveValid && bufferValid && isDirty && !isPending;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setErrorMessage(null);
    setSavedAt(null);
    const message = await onSave({
      maxFamilyPoolDriveMinutes: parsedMaxDrive,
      driveTimeBufferMinutes: parsedBuffer,
    });
    if (message === null) {
      setSavedAt(Date.now());
    } else {
      setErrorMessage(message);
    }
  }

  return (
    <section
      aria-labelledby="drive-settings-heading"
      className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6"
    >
      <h2
        id="drive-settings-heading"
        className="text-xl font-heading font-semibold text-heading"
        style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
      >
        Drive settings
      </h2>

      <form onSubmit={handleSubmit} noValidate>
        <div className="mt-3.5">
          <p className="text-sm font-extrabold text-heading">
            Keep approval after an address change within
          </p>
          <p className="text-xs text-text-secondary mt-0.5">
            If a family changes an approved home pool&apos;s address, it stays
            approved when it&apos;s this close to a named pool. New pools always
            need your approval.
          </p>
          <MinuteStepper
            id="max-family-pool-drive-minutes"
            value={maxDrive}
            onChange={(next) => {
              setMaxDrive(next);
              setErrorMessage(null);
              setSavedAt(null);
            }}
            disabled={isPending}
            ariaLabel="Keep approval after an address change within, minutes"
            invalid={!maxDriveValid && maxDrive.trim() !== ""}
          />
        </div>

        <div className="mt-3.5">
          <p className="text-sm font-extrabold text-heading">
            Buffer between lessons
          </p>
          <p className="text-xs text-text-secondary mt-0.5">
            Added to every drive time when booking back-to-back lessons.
          </p>
          <MinuteStepper
            id="drive-time-buffer-minutes"
            value={buffer}
            onChange={(next) => {
              setBuffer(next);
              setErrorMessage(null);
              setSavedAt(null);
            }}
            disabled={isPending}
            ariaLabel="Buffer between lessons, minutes"
            invalid={!bufferValid && buffer.trim() !== ""}
          />
        </div>

        <div className="mt-3.5">
          <button
            type="submit"
            disabled={!canSave}
            className="inline-flex items-center justify-center h-11 px-5 rounded-button border-[1.5px] border-border text-sm font-extrabold transition-colors duration-150 enabled:text-heading enabled:hover:border-text-secondary enabled:cursor-pointer disabled:text-text-secondary disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isPending ? "Saving…" : "Save"}
          </button>
        </div>

        {errorMessage !== null && (
          <p
            role="alert"
            aria-live="polite"
            className="text-sm text-danger mt-2.5"
            data-testid="drive-time-settings-error"
          >
            {errorMessage}
          </p>
        )}
        {savedAt !== null && errorMessage === null && (
          <p
            role="status"
            aria-live="polite"
            className="text-sm text-text-secondary mt-2.5"
            data-testid="drive-time-settings-saved"
          >
            Saved.
          </p>
        )}
      </form>
    </section>
  );
}

function MinuteStepper({
  id,
  value,
  onChange,
  disabled,
  ariaLabel,
  invalid,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  disabled: boolean;
  ariaLabel: string;
  invalid: boolean;
}) {
  return (
    <div className="mt-2 inline-flex items-center gap-2 h-11 px-3.5 rounded-xl border border-border bg-surface-raised">
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        max={240}
        step={1}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid}
        className="w-10 bg-transparent text-base font-extrabold text-heading focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
      />
      <span className="text-sm text-text-secondary">min</span>
    </div>
  );
}
