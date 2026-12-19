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

  const inputClass =
    "h-11 px-3 rounded-button border border-border bg-background text-text text-sm focus:outline focus:outline-2 focus:outline-focus-ring";
  const labelClass = "text-sm font-semibold text-text";

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      onClick={handleBackdropClick}
      onCancel={onCancel}
      aria-labelledby="pool-form-title"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
        <div className="flex flex-col gap-1">
          <h2
            id="pool-form-title"
            className="text-lg font-heading font-semibold text-text leading-tight"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            {isEdit ? "Edit pool" : "Add pool"}
          </h2>
          <p className="text-sm text-text-secondary">
            Name and address appear in booking confirmations and calendar invites.
          </p>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="pool-form-name" className={labelClass}>
            Name
          </label>
          <input
            id="pool-form-name"
            type="text"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={inputClass}
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="pool-form-address" className={labelClass}>
            Street
          </label>
          <input
            id="pool-form-address"
            type="text"
            required
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            className={inputClass}
          />
        </div>

        <div className="grid grid-cols-1 tablet:grid-cols-[2fr_1fr_1fr] gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="pool-form-city" className={labelClass}>
              City
            </label>
            <input
              id="pool-form-city"
              type="text"
              required
              value={city}
              onChange={(event) => setCity(event.target.value)}
              className={inputClass}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="pool-form-state" className={labelClass}>
              State
            </label>
            <input
              id="pool-form-state"
              type="text"
              required
              maxLength={2}
              value={state}
              onChange={(event) => setState(event.target.value.toUpperCase())}
              className={inputClass}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="pool-form-zip" className={labelClass}>
              ZIP
            </label>
            <input
              id="pool-form-zip"
              type="text"
              required
              value={zip}
              onChange={(event) => setZip(event.target.value)}
              className={inputClass}
            />
          </div>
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
            {isPending ? "Saving…" : isEdit ? "Save pool" : "Add pool"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
