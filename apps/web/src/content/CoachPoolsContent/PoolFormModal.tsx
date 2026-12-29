"use client";

import { useEffect, useRef, useState } from "react";
import type {
  CreateLocationBody,
  LessonLocation,
  PatchLocationBody,
} from "@swim-app/shared";

import styles from "./CoachPoolsContent.module.css";

interface Props {
  open: boolean;
  pool: LessonLocation | null;
  onCancel: () => void;
  onSubmit: (
    body: CreateLocationBody | PatchLocationBody,
    mode: "create" | "patch",
  ) => Promise<string | null>;
  isPending: boolean;
}

export default function PoolFormModal({
  open,
  pool,
  onCancel,
  onSubmit,
  isPending,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("CA");
  const [zip, setZip] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isEdit = pool !== null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (pool) {
      setName(pool.name);
      setAddress(pool.address);
      setCity(pool.city);
      setState(pool.state);
      setZip(pool.zip);
    } else {
      setName("");
      setAddress("");
      setCity("");
      setState("CA");
      setZip("");
    }
    setErrorMessage(null);
  }, [open, pool]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedName = name.trim();
    const trimmedAddress = address.trim();
    const trimmedCity = city.trim();
    const trimmedState = state.trim();
    const trimmedZip = zip.trim();

    if (trimmedName.length === 0) {
      setErrorMessage("Pick a name.");
      return;
    }
    if (trimmedAddress.length === 0) {
      setErrorMessage("Street address is required.");
      return;
    }
    if (trimmedCity.length === 0) {
      setErrorMessage("City is required.");
      return;
    }
    if (trimmedState.length !== 2) {
      setErrorMessage("State must be a 2-letter code.");
      return;
    }
    if (trimmedZip.length === 0) {
      setErrorMessage("ZIP is required.");
      return;
    }

    if (isEdit) {
      const body: PatchLocationBody = {
        name: trimmedName,
        address: trimmedAddress,
        city: trimmedCity,
        state: trimmedState.toUpperCase(),
        zip: trimmedZip,
      };
      const message = await onSubmit(body, "patch");
      if (message) setErrorMessage(message);
      return;
    }

    const body: CreateLocationBody = {
      name: trimmedName,
      address: trimmedAddress,
      city: trimmedCity,
      state: trimmedState.toUpperCase(),
      zip: trimmedZip,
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

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      onClick={handleBackdropClick}
      onCancel={onCancel}
      aria-labelledby="pool-form-title"
    >
      <form onSubmit={handleSubmit} noValidate>
        <div className={styles.sheetGrip} aria-hidden="true" />

        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-extrabold tracking-[0.1em] text-accent">
              POOLS
            </p>
            <h2
              id="pool-form-title"
              className="mt-1 text-2xl font-heading font-semibold text-heading leading-tight"
              style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
            >
              {isEdit ? "Edit pool" : "Add pool"}
            </h2>
            <p className="mt-1 text-xs text-text-secondary">
              The name and address show up in booking emails and calendar
              invites.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="flex-none inline-flex items-center justify-center w-10 h-10 rounded-full border border-border text-text-secondary hover:text-text transition-colors duration-150 cursor-pointer"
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

        <FieldLabel htmlFor="pool-form-name" className="mt-4">
          Pool name
        </FieldLabel>
        <input
          id="pool-form-name"
          type="text"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Woodbridge Pool"
          className={fieldInputClass}
        />

        <FieldLabel htmlFor="pool-form-address" className="mt-3.5">
          Street
        </FieldLabel>
        <div className="flex items-center gap-2 h-11 px-3.5 rounded-xl border border-border bg-surface-raised">
          <span className="text-text-secondary">
            <svg
              aria-hidden="true"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" />
              <circle cx="12" cy="10" r="2.5" />
            </svg>
          </span>
          <input
            id="pool-form-address"
            type="text"
            required
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="4 Lakeview"
            className="flex-1 bg-transparent text-sm font-semibold text-heading focus:outline-none"
          />
        </div>

        <div className="flex gap-2.5 mt-3.5">
          <div className="flex-[2] min-w-0">
            <FieldLabel htmlFor="pool-form-city">City</FieldLabel>
            <input
              id="pool-form-city"
              type="text"
              required
              value={city}
              onChange={(event) => setCity(event.target.value)}
              className={fieldInputClass}
            />
          </div>
          <div className="flex-1 min-w-0">
            <FieldLabel htmlFor="pool-form-state">State</FieldLabel>
            <input
              id="pool-form-state"
              type="text"
              required
              maxLength={2}
              value={state}
              onChange={(event) => setState(event.target.value.toUpperCase())}
              className={fieldInputClass}
            />
          </div>
          <div className="flex-1 min-w-0">
            <FieldLabel htmlFor="pool-form-zip">ZIP</FieldLabel>
            <input
              id="pool-form-zip"
              type="text"
              inputMode="numeric"
              required
              value={zip}
              onChange={(event) => setZip(event.target.value)}
              className={fieldInputClass}
            />
          </div>
        </div>

        {!isEdit && (
          <div className="mt-5 flex gap-2.5 p-3.5 rounded-xl bg-surface-soft">
            <span className="flex-none text-accent pt-0.5">
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="8.5" />
                <path d="M12 11v5M12 8h.01" />
              </svg>
            </span>
            <p className="text-xs text-heading">
              <strong className="font-extrabold">After you save</strong>
              <span className="block mt-0.5 text-text">
                Drive times to your other pools are looked up from Google. It
                joins the bottom of your pool order, and you can drag it up.
              </span>
            </p>
          </div>
        )}

        {errorMessage && (
          <p role="alert" aria-live="polite" className="mt-3 text-sm text-danger">
            {errorMessage}
          </p>
        )}

        <div className="mt-6 pt-4 border-t border-border flex justify-end gap-2.5">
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
            {isPending ? "Saving…" : isEdit ? "Save pool" : "Add pool"}
          </button>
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
