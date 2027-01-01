"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";

import AuthShell from "@/components/AuthShell";
import {
  AUTH_INPUT_CLASSES,
  AUTH_PASSWORD_INPUT_CLASSES,
} from "@/components/AuthShell/authInputClasses";
import Button from "@/components/Button";
import PasswordInput from "@/components/PasswordInput";
import ResendConfirmationButton from "@/components/ResendConfirmationButton";

import { login } from "./actions";
import { loginFieldErrors, type LoginFieldErrors } from "./helpers";

interface LoginContentProps {
  notice?: string;
  returnTo?: string;
}

export default function LoginContent({ notice, returnTo }: LoginContentProps) {
  const [state, formAction, isPending] = useActionState(login, { error: null });
  const [email, setEmail] = useState("");
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});
  const errorRef = useRef<HTMLParagraphElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (state.error) errorRef.current?.focus();
    if (state.unconfirmedEmail !== undefined) confirmHeadingRef.current?.focus();
  }, [state]);

  // One-time flash after the reset flow. Strip ?notice=password-updated from
  // the URL on mount so a browser refresh re-requests /login without the
  // param and the banner disappears. Other notices (e.g. link-expired) are
  // left in the URL on purpose — this strip is scoped to the password-reset
  // confirmation only.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const current = new URL(window.location.href);
    if (current.searchParams.get("notice") !== "password-updated") return;
    current.searchParams.delete("notice");
    const cleaned = current.pathname + (current.search ? current.search : "") + current.hash;
    window.history.replaceState(null, "", cleaned);
  }, []);

  const signupHref =
    returnTo !== undefined ? `/signup?returnTo=${encodeURIComponent(returnTo)}` : "/signup";

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    const password = passwordRef.current?.value ?? "";
    const errors = loginFieldErrors(email.trim(), password);
    setFieldErrors(errors);
    if (!errors.email && !errors.password) return;
    event.preventDefault();
    (errors.email ? emailRef : passwordRef).current?.focus();
  }

  return (
    <AuthShell
      title="Welcome back."
      subtitle="Sign in to book lessons and follow your swimmer's progress."
      cardSize="sm"
      footer={
        <>
          New here?{" "}
          <Link href={signupHref} className="text-link font-bold hover:text-link-hover">
            Create an account
          </Link>
        </>
      }
    >
      {notice && (
        <p aria-live="polite" role="status" className="text-text-secondary text-sm">
          {notice}
        </p>
      )}

      {state.unconfirmedEmail !== undefined && (
        <div className="flex flex-col gap-3 rounded-card border border-border bg-surface-soft p-4">
          <h2
            ref={confirmHeadingRef}
            tabIndex={-1}
            className="text-lg text-heading outline-none"
          >
            Confirm your email first
          </h2>
          <p className="text-sm text-text [overflow-wrap:anywhere]">
            Open the link we sent to <strong>{state.unconfirmedEmail}</strong>, then sign in.
          </p>
          <ResendConfirmationButton
            key={state.unconfirmedEmail}
            email={state.unconfirmedEmail}
            {...(returnTo !== undefined && { returnTo })}
          />
        </div>
      )}

      <form
        action={formAction}
        onSubmit={handleSubmit}
        noValidate
        className="flex flex-col gap-[18px]"
      >
        {returnTo !== undefined && (
          <input type="hidden" name="returnTo" value={returnTo} />
        )}
        <div className="flex flex-col gap-2">
          <label htmlFor="email" className="text-sm font-bold text-heading">
            Email
          </label>
          <input
            ref={emailRef}
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setFieldErrors(({ email: _cleared, ...rest }) => rest);
            }}
            aria-invalid={fieldErrors.email ? true : undefined}
            aria-describedby={fieldErrors.email ? "email-error" : undefined}
            className={AUTH_INPUT_CLASSES}
          />
          {fieldErrors.email && (
            <p id="email-error" className="text-danger text-sm">
              {fieldErrors.email}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="password" className="text-sm font-bold text-heading">
            Password
          </label>
          <PasswordInput
            ref={passwordRef}
            id="password"
            name="password"
            autoComplete="current-password"
            required
            onChange={() =>
              setFieldErrors(({ password: _cleared, ...rest }) => rest)
            }
            aria-invalid={fieldErrors.password ? true : undefined}
            aria-describedby={
              fieldErrors.password ? "password-error" : undefined
            }
            inputClassName={AUTH_PASSWORD_INPUT_CLASSES}
          />
          {fieldErrors.password && (
            <p id="password-error" className="text-danger text-sm">
              {fieldErrors.password}
            </p>
          )}
          <div className="flex justify-end">
            <Link
              href="/forgot-password"
              className="inline-flex items-center min-h-11 px-1 text-sm font-bold text-accent hover:underline focus-visible:underline"
            >
              Forgot your password?
            </Link>
          </div>
        </div>

        {/* Error line and submit button grouped so the empty-state
            min-h-5 reservation doesn't compound with the outer gap,
            keeping the vertical rhythm even between the password
            block and the Sign in button. */}
        <div className="flex flex-col gap-1">
          <p
            ref={errorRef}
            role="alert"
            aria-live="assertive"
            tabIndex={-1}
            className="outline-none text-danger text-sm min-h-5"
          >
            {state.error ?? ""}
          </p>

          <Button type="submit" disabled={isPending} className="w-full">
            {isPending ? "Signing in\u2026" : "Sign in"}
          </Button>
        </div>
      </form>
    </AuthShell>
  );
}
