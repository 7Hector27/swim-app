"use client";

import { useEffect, useId, useRef, type InputHTMLAttributes } from "react";

import SessionErrorText from "@/components/SessionErrorText";
import FieldError from "@/components/FieldError";

import type { FieldErrors, FormValues, PoolField } from "./helpers";

interface PoolFormProps {
  title: string;
  submitLabel: string;
  form: FormValues;
  setForm: (next: FormValues) => void;
  submitting: boolean;
  formError: string | null;
  fieldErrors: FieldErrors;
  onCancel: () => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  testId: string;
  hint?: string;
}

interface PoolTextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error: string | undefined;
  wrapperClassName?: string;
}

export default function PoolForm({
  title,
  submitLabel,
  form,
  setForm,
  submitting,
  formError,
  fieldErrors,
  onCancel,
  onSubmit,
  testId,
  hint,
}: PoolFormProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  // The form opens below the button that opened it, often off the screen.
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
    headingRef.current?.scrollIntoView({ block: "start" });
  }, []);

  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [fieldErrors]);

  useEffect(() => {
    if (formError !== null) errorRef.current?.focus();
  }, [formError]);

  function fieldProps(field: PoolField) {
    return {
      value: form[field],
      error: fieldErrors[field],
      disabled: submitting,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
        setForm({ ...form, [field]: event.target.value }),
    };
  }

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="flex flex-col gap-3"
      noValidate
      data-testid={testId}
    >
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="font-heading text-lg text-heading wrap-anywhere scroll-mt-32 focus:outline-none"
      >
        {title}
      </h2>
      <p className="text-sm text-text-secondary">{hint} Every field is required.</p>

      <PoolTextField label="Pool name" maxLength={80} {...fieldProps("name")} />
      <PoolTextField
        label="Street address"
        autoComplete="street-address"
        maxLength={120}
        {...fieldProps("address")}
      />
      <div className="flex flex-col gap-3 tablet:flex-row">
        <PoolTextField
          label="City"
          autoComplete="address-level2"
          maxLength={80}
          wrapperClassName="tablet:flex-1"
          {...fieldProps("city")}
        />
        <PoolTextField
          label="State"
          autoComplete="address-level1"
          maxLength={2}
          wrapperClassName="tablet:w-24"
          className="uppercase"
          {...fieldProps("state")}
        />
        <PoolTextField
          label="Zip"
          autoComplete="postal-code"
          maxLength={10}
          wrapperClassName="tablet:w-32"
          {...fieldProps("zip")}
        />
      </div>

      <label className="flex min-h-11 items-center gap-3 text-sm text-text cursor-pointer">
        <input
          type="checkbox"
          checked={form.isDefault}
          onChange={(event) => setForm({ ...form, isDefault: event.target.checked })}
          disabled={submitting}
          className="size-5 flex-none accent-accent"
        />
        Make this my default home pool.
      </label>

      {formError !== null && (
        <p
          ref={errorRef}
          role="alert"
          tabIndex={-1}
          className="text-sm text-danger focus:outline-none"
        >
          <SessionErrorText message={formError} />
        </p>
      )}

      <div className="flex gap-2 justify-end">
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          className="min-h-11 px-4 rounded-full border border-border text-text font-semibold disabled:opacity-60"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          data-testid="account-pools-submit"
          className="min-h-11 px-4 rounded-full bg-button-primary-background text-button-primary-text font-bold disabled:opacity-60"
        >
          {submitting ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}

function PoolTextField({
  label,
  error,
  wrapperClassName = "",
  className = "",
  ...inputProps
}: PoolTextFieldProps) {
  const inputId = useId();
  const errorId = `${inputId}-error`;
  return (
    <div className={`flex flex-col gap-1 ${wrapperClassName}`}>
      <label htmlFor={inputId} className="text-xs font-semibold text-text-secondary">
        {label}
      </label>
      <input
        {...inputProps}
        id={inputId}
        type="text"
        required
        aria-invalid={error !== undefined}
        {...(error !== undefined && { "aria-describedby": errorId })}
        className={`h-11 w-full rounded-button border bg-background px-3 text-base text-text focus:border-text disabled:opacity-60 ${error === undefined ? "border-border" : "border-danger"} ${className}`}
      />
      <FieldError id={errorId} message={error} />
    </div>
  );
}
