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

export default function DriveTimeSettingsCard({
  maxFamilyPoolDriveMinutes,
  driveTimeBufferMinutes,
  onSave,
  isPending,
}: Props) {
  const [maxDrive, setMaxDrive] = useState<string>(String(maxFamilyPoolDriveMinutes));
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
      aria-labelledby="drive-time-settings-title"
      className="rounded-card border border-border bg-background p-5 flex flex-col gap-3"
    >
      <div className="flex flex-col gap-1">
        <h2
          id="drive-time-settings-title"
          className="text-base font-heading text-text"
          style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
        >
          Drive times
        </h2>
        <p className="text-xs text-text-secondary">
          Pools a parent adds within this drive of a named pool go live
          right away. Beyond it, they wait for your approval. The buffer is
          added to every real drive time when the slot engine picks the next
          start.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        noValidate
        className="flex flex-col gap-3 tablet:flex-row tablet:items-end tablet:gap-4"
      >
        <div className="flex flex-col gap-1 tablet:flex-1">
          <label
            htmlFor="max-family-pool-drive-minutes"
            className="text-xs font-semibold text-text-secondary"
          >
            Max family-pool drive (minutes)
          </label>
          <div className="flex items-center gap-2">
            <input
              id="max-family-pool-drive-minutes"
              type="number"
              inputMode="numeric"
              min={MAX_DRIVE_MIN}
              max={MAX_DRIVE_MAX}
              step={1}
              value={maxDrive}
              onChange={(event) => {
                setMaxDrive(event.target.value);
                setErrorMessage(null);
                setSavedAt(null);
              }}
              disabled={isPending}
              aria-invalid={!maxDriveValid && maxDrive.trim() !== ""}
              className="h-11 w-28 rounded-button border border-border bg-background px-3 text-base text-text focus:outline-none focus:border-text disabled:opacity-60"
            />
            <span className="text-sm text-text-secondary">min</span>
          </div>
          <p className="text-[11px] text-text-secondary">
            Whole minutes from 0 to {MAX_DRIVE_MAX}.
          </p>
        </div>

        <div className="flex flex-col gap-1 tablet:flex-1">
          <label
            htmlFor="drive-time-buffer-minutes"
            className="text-xs font-semibold text-text-secondary"
          >
            Drive-time buffer (minutes)
          </label>
          <div className="flex items-center gap-2">
            <input
              id="drive-time-buffer-minutes"
              type="number"
              inputMode="numeric"
              min={BUFFER_MIN}
              max={BUFFER_MAX}
              step={1}
              value={buffer}
              onChange={(event) => {
                setBuffer(event.target.value);
                setErrorMessage(null);
                setSavedAt(null);
              }}
              disabled={isPending}
              aria-invalid={!bufferValid && buffer.trim() !== ""}
              className="h-11 w-28 rounded-button border border-border bg-background px-3 text-base text-text focus:outline-none focus:border-text disabled:opacity-60"
            />
            <span className="text-sm text-text-secondary">min</span>
          </div>
          <p className="text-[11px] text-text-secondary">
            Whole minutes from 0 to {BUFFER_MAX}.
          </p>
        </div>

        <button
          type="submit"
          disabled={!canSave}
          className="inline-flex items-center justify-center h-11 px-5 rounded-button bg-button-primary-background text-button-primary-text font-bold text-sm transition-opacity duration-150 hover:opacity-90 active:scale-[0.97] disabled:opacity-40 disabled:cursor-default self-start tablet:self-auto"
        >
          {isPending ? "Saving…" : "Save"}
        </button>
      </form>

      {errorMessage !== null && (
        <p
          role="alert"
          aria-live="polite"
          className="text-sm text-danger"
          data-testid="drive-time-settings-error"
        >
          {errorMessage}
        </p>
      )}
      {savedAt !== null && errorMessage === null && (
        <p
          role="status"
          aria-live="polite"
          className="text-sm text-text-secondary"
          data-testid="drive-time-settings-saved"
        >
          Saved.
        </p>
      )}
    </section>
  );
}
