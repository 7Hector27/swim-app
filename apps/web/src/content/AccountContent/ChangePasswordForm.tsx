"use client";

import { useActionState, useEffect, useState } from "react";

import { PASSWORD_MIN_LENGTH } from "@swim-app/shared";

import Button from "@/components/Button";
import PasswordInput from "@/components/PasswordInput";

import FieldError from "@/components/FieldError";
import { changePassword, type ChangePasswordState } from "./changePasswordAction";

const initialState: ChangePasswordState = { status: "idle" };

interface ChangePasswordFormProps {
  // Optional Cancel button handler. When provided a Cancel button
  // renders next to the submit (used by the Security card's reveal
  // pattern); when omitted the form renders submit only (back-compat
  // for any older caller).
  onCancel?: () => void;
}

export default function ChangePasswordForm({ onCancel }: ChangePasswordFormProps = {}) {
  const [state, formAction, isPending] = useActionState(changePassword, initialState);
  // Controlled so a mistake in one box doesn't empty all three.
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const fieldErrors = state.status === "field_errors" ? state.errors : {};
  const topError = state.status === "error" ? state.message : "";

  // Clear the inputs after a successful change so the next render shows
  // empty fields alongside the success note (the user doesn't need the
  // old new-password hanging around).
  useEffect(() => {
    if (state.status !== "success") return;
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
  }, [state]);

  return (
    <form action={formAction} noValidate className="flex flex-col gap-5">
      {state.status === "success" && (
        <p role="status" aria-live="polite" className="text-success text-sm">
          {state.signedIn
            ? "Password updated. Other devices are signed out."
            : "Password updated. Please sign in again with your new password."}
        </p>
      )}
      {topError && (
        <p role="alert" aria-live="assertive" className="text-danger text-sm">
          {topError}
        </p>
      )}

      <div className="flex flex-col gap-1.5">
        <label htmlFor="currentPassword" className="text-sm font-semibold text-text">
          Current password
        </label>
        <PasswordInput
          id="currentPassword"
          name="currentPassword"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          aria-invalid={fieldErrors.currentPassword !== undefined}
          {...(fieldErrors.currentPassword && { "aria-describedby": "currentPassword-error" })}
          required
        />
        <FieldError id="currentPassword-error" message={fieldErrors.currentPassword} />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="newPassword" className="text-sm font-semibold text-text">
          New password
        </label>
        <PasswordInput
          id="newPassword"
          name="newPassword"
          autoComplete="new-password"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          aria-invalid={fieldErrors.newPassword !== undefined}
          aria-describedby={fieldErrors.newPassword ? "newPassword-error" : "newPassword-hint"}
          minLength={PASSWORD_MIN_LENGTH}
          required
        />
        {!fieldErrors.newPassword && (
          <p id="newPassword-hint" className="text-xs text-text-secondary">
            Must be at least {PASSWORD_MIN_LENGTH} characters.
          </p>
        )}
        <FieldError id="newPassword-error" message={fieldErrors.newPassword} />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="confirmPassword" className="text-sm font-semibold text-text">
          Confirm new password
        </label>
        <PasswordInput
          id="confirmPassword"
          name="confirmPassword"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          aria-invalid={fieldErrors.confirmPassword !== undefined}
          {...(fieldErrors.confirmPassword && { "aria-describedby": "confirmPassword-error" })}
          minLength={PASSWORD_MIN_LENGTH}
          required
        />
        <FieldError id="confirmPassword-error" message={fieldErrors.confirmPassword} />
      </div>

      <div className="flex flex-col gap-3 tablet:flex-row-reverse tablet:items-center tablet:justify-start">
        <Button type="submit" disabled={isPending}>
          {isPending ? "Updating\u2026" : "Update password"}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel} disabled={isPending}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
