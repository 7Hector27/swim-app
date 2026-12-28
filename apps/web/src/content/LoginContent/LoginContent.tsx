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

import { login } from "./actions";

interface LoginContentProps {
  notice?: string;
  returnTo?: string;
}

export default function LoginContent({ notice, returnTo }: LoginContentProps) {
  const [state, formAction, isPending] = useActionState(login, { error: null });
  const [email, setEmail] = useState("");
  const errorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (state.error) {
      errorRef.current?.focus();
    }
  }, [state.error]);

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

      <form action={formAction} noValidate className="flex flex-col gap-[18px]">
        {returnTo !== undefined && (
          <input type="hidden" name="returnTo" value={returnTo} />
        )}
        <div className="flex flex-col gap-2">
          <label htmlFor="email" className="text-sm font-bold text-heading">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className={AUTH_INPUT_CLASSES}
          />
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="password" className="text-sm font-bold text-heading">
            Password
          </label>
          <PasswordInput
            id="password"
            name="password"
            autoComplete="current-password"
            required
            inputClassName={AUTH_PASSWORD_INPUT_CLASSES}
          />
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
