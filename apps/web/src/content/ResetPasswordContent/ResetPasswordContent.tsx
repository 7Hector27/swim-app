"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";

import { PASSWORD_MIN_LENGTH } from "@swim-app/shared";

import AuthShell from "@/components/AuthShell";
import { AUTH_PASSWORD_INPUT_CLASSES } from "@/components/AuthShell/authInputClasses";
import PasswordChecks from "@/components/AuthShell/PasswordChecks";
import Button from "@/components/Button";
import PasswordInput from "@/components/PasswordInput";

import { completeReset, type ResetSubmitState } from "./actions";
import { PASSWORD_RULE_HELP } from "./helpers";

interface Props {
  tokenHash: string | null;
  type: string | null;
}

const initialState: ResetSubmitState = { status: "idle" };

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      width="26"
      height="26"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg
      aria-hidden="true"
      width="26"
      height="26"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

export default function ResetPasswordContent({ tokenHash, type }: Props) {
  // Preflight: if the link didn't carry the two params Supabase includes,
  // show the expired-link state without even rendering the form. The server
  // action also re-validates — don't trust the browser to keep this honest.
  const linkLooksValid =
    typeof tokenHash === "string" && tokenHash.length > 0 && type === "recovery";

  const [state, formAction, isPending] = useActionState(
    completeReset,
    initialState,
  );
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmError, setConfirmError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const successHeadingRef = useRef<HTMLHeadingElement>(null);

  // Focus the form-level error banner when the server action reports a
  // weak-password or unexpected error. The existing field-level error
  // messaging stays below each input.
  useEffect(() => {
    if (state.status === "error" || state.status === "weak_password") {
      errorRef.current?.focus();
    }
  }, [state]);

  // Move focus to the "Password updated." heading when the sent view mounts
  // so keyboard and screen-reader users land on the confirmation.
  useEffect(() => {
    if (state.status === "success") {
      successHeadingRef.current?.focus();
    }
  }, [state.status]);

  const brokenLink = !linkLooksValid || state.status === "invalid_link";

  if (brokenLink) {
    return (
      <AuthShell
        title="Link expired."
        subtitle="No worries, it only takes a minute to get a new one."
        cardSize="sm"
        footer={
          <>
            Remembered it?{" "}
            <Link href="/login" className="text-link font-bold hover:text-link-hover">
              Back to sign in
            </Link>
          </>
        }
      >
        <div className="flex flex-col items-center text-center gap-2.5">
          <span
            aria-hidden="true"
            className="w-14 h-14 rounded-2xl bg-pill-manager-background text-accent inline-flex items-center justify-center"
          >
            <ClockIcon />
          </span>
          <h2 className="text-2xl mt-1 text-heading">This link has expired.</h2>
          <p className="text-sm text-text leading-relaxed">
            Reset links only work for a short time, and each one works once.
          </p>
          <p className="text-xs text-text-secondary leading-normal">
            Send yourself a fresh one.
          </p>
        </div>

        <Button href="/forgot-password" className="w-full">
          Send a new link
        </Button>
      </AuthShell>
    );
  }

  if (state.status === "success") {
    // ResetPasswordContent today never actually reaches this branch in
    // production: completeReset signs the user out globally and
    // redirect()s to /login?notice=password-updated before returning.
    // The branch exists so the component correctly models the "after
    // saving" state surfaced by the mock, and so a future action
    // change (dropping the redirect) renders this view without more
    // work. Because the current action always signs the user out,
    // the copy and CTA assume they are not signed in.
    return (
      <AuthShell
        title="You're all set."
        subtitle="Your password has been changed."
        cardSize="sm"
      >
        <div
          aria-live="polite"
          className="flex flex-col items-center text-center gap-2.5"
        >
          <span
            aria-hidden="true"
            className="w-14 h-14 rounded-2xl bg-pill-countdown-background text-pill-countdown-text inline-flex items-center justify-center"
          >
            <CheckIcon />
          </span>
          <h2
            ref={successHeadingRef}
            tabIndex={-1}
            className="outline-none text-2xl mt-1 text-heading"
          >
            Password updated.
          </h2>
          <p className="text-sm text-text leading-relaxed">
            Sign in with your new password.
          </p>
        </div>

        <Button href="/login" className="w-full">
          Sign in
        </Button>
      </AuthShell>
    );
  }

  const topError =
    state.status === "error"
      ? state.message
      : state.status === "weak_password"
        ? PASSWORD_RULE_HELP
        : "";
  const confirmFieldError =
    confirmError ||
    (state.status === "mismatch" ? "Passwords don't match." : "");

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    setPasswordError("");
    setConfirmError("");
    if (password.length < PASSWORD_MIN_LENGTH) {
      event.preventDefault();
      setPasswordError(
        password === ""
          ? "Enter a new password."
          : `Use at least ${PASSWORD_MIN_LENGTH} characters.`,
      );
      passwordRef.current?.focus();
      return;
    }
    if (password !== confirmPassword) {
      event.preventDefault();
      setConfirmError("Passwords don't match.");
      confirmRef.current?.focus();
    }
  }

  return (
    <AuthShell
      title="Set a new password."
      subtitle={`Use at least ${PASSWORD_MIN_LENGTH} characters.`}
      cardSize="sm"
    >
      <form
        action={formAction}
        noValidate
        onSubmit={handleSubmit}
        className="flex flex-col gap-[18px]"
      >
        <input type="hidden" name="tokenHash" value={tokenHash ?? ""} />

        {topError && (
          <p
            ref={errorRef}
            role="alert"
            aria-live="assertive"
            tabIndex={-1}
            className="outline-none text-danger text-sm"
          >
            {topError}
          </p>
        )}

        <div className="flex flex-col gap-2">
          <label htmlFor="newPassword" className="text-sm font-bold text-heading">
            New password
          </label>
          <PasswordInput
            ref={passwordRef}
            id="newPassword"
            name="newPassword"
            autoComplete="new-password"
            minLength={PASSWORD_MIN_LENGTH}
            required
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              if (passwordError) setPasswordError("");
            }}
            aria-invalid={passwordError ? true : undefined}
            aria-describedby={passwordError ? "newPassword-error" : undefined}
            inputClassName={AUTH_PASSWORD_INPUT_CLASSES}
          />
          {passwordError && (
            <p id="newPassword-error" className="text-danger text-xs mt-1">
              {passwordError}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="confirmPassword" className="text-sm font-bold text-heading">
            Confirm new password
          </label>
          <PasswordInput
            ref={confirmRef}
            id="confirmPassword"
            name="confirmPassword"
            autoComplete="new-password"
            minLength={PASSWORD_MIN_LENGTH}
            required
            value={confirmPassword}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              if (confirmError) setConfirmError("");
            }}
            aria-invalid={confirmFieldError ? true : undefined}
            aria-describedby={
              confirmFieldError ? "confirmPassword-error" : undefined
            }
            inputClassName={AUTH_PASSWORD_INPUT_CLASSES}
          />
          {confirmFieldError && (
            <p id="confirmPassword-error" className="text-danger text-xs mt-1">
              {confirmFieldError}
            </p>
          )}
        </div>

        <PasswordChecks password={password} confirmPassword={confirmPassword} />

        <Button type="submit" disabled={isPending} className="w-full">
          {isPending ? "Updating\u2026" : "Update password"}
        </Button>
      </form>
    </AuthShell>
  );
}
