"use client";

import Link from "next/link";
import {
  useActionState,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { ForgotPasswordBodySchema } from "@swim-app/shared";

import AuthShell from "@/components/AuthShell";
import { AUTH_INPUT_CLASSES } from "@/components/AuthShell/authInputClasses";
import Button from "@/components/Button";

import { forgotPassword, type ForgotPasswordState } from "./actions";

const initialState: ForgotPasswordState = { status: "idle", message: null };

const RESEND_COOLDOWN_SECONDS = 60;

function MailIcon() {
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
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 7l9 6 9-6" />
    </svg>
  );
}

function ChevronLeftIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M15 6l-6 6 6 6" />
    </svg>
  );
}

export default function ForgotPasswordContent() {
  const [state, formAction, isPending] = useActionState(
    forgotPassword,
    initialState,
  );
  const [email, setEmail] = useState("");
  const [sentEmail, setSentEmail] = useState("");
  const [view, setView] = useState<"form" | "sent">("form");
  const [cooldownEndsAt, setCooldownEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [clientEmailError, setClientEmailError] = useState("");
  const emailRef = useRef<HTMLInputElement>(null);
  const sentHeadingRef = useRef<HTMLHeadingElement>(null);

  // Whenever the server action returns "submitted" we move to the
  // "sent" view and start a 60s resend cooldown. The API already
  // rate-limits silently (429 → generic submitted); the client-side
  // cooldown mirrors that so a user can't hammer the resend button.
  useEffect(() => {
    if (state.status === "submitted") {
      setView("sent");
      setCooldownEndsAt(Date.now() + RESEND_COOLDOWN_SECONDS * 1000);
    }
  }, [state]);

  // Tick the countdown clock while a cooldown is active.
  useEffect(() => {
    if (cooldownEndsAt === null) return;
    const id = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [cooldownEndsAt]);

  // Move focus to the "Check your email." heading when the sent view
  // mounts so keyboard and screen-reader users land on the confirmation.
  useEffect(() => {
    if (view === "sent") {
      sentHeadingRef.current?.focus();
    }
  }, [view]);

  // When the user returns to the form from the sent view (via
  // "Use a different one"), move focus to the email field. We skip this
  // on the initial mount so the page load doesn't steal focus from the
  // nav or hero.
  const prevViewRef = useRef(view);
  useEffect(() => {
    if (prevViewRef.current === "sent" && view === "form") {
      emailRef.current?.focus();
    }
    prevViewRef.current = view;
  }, [view]);

  const cooldownRemaining =
    cooldownEndsAt === null
      ? 0
      : Math.max(0, Math.ceil((cooldownEndsAt - now) / 1000));
  const isCoolingDown = cooldownRemaining > 0;

  const handleSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      const value = email.trim();
      if (value === "") {
        event.preventDefault();
        setClientEmailError("Enter your email.");
        emailRef.current?.focus();
        return;
      }
      const parsed = ForgotPasswordBodySchema.safeParse({ email: value });
      if (!parsed.success) {
        event.preventDefault();
        setClientEmailError("Enter a valid email address.");
        emailRef.current?.focus();
        return;
      }
      setClientEmailError("");
      setSentEmail(value);
    },
    [email],
  );

  const handleResend = useCallback(() => {
    if (isPending || isCoolingDown || sentEmail === "") return;
    const formData = new FormData();
    formData.set("email", sentEmail);
    formAction(formData);
  }, [formAction, isCoolingDown, isPending, sentEmail]);

  const handleUseDifferent = useCallback(() => {
    setEmail(sentEmail);
    setCooldownEndsAt(null);
    setView("form");
  }, [sentEmail]);

  if (view === "sent") {
    return (
      <AuthShell
        title="Reset link sent."
        subtitle="One more step and you're back in."
        cardSize="sm"
      >
        <div
          aria-live="polite"
          className="flex flex-col items-center text-center gap-2.5"
        >
          <span
            aria-hidden="true"
            className="w-14 h-14 rounded-2xl bg-pill-manager-background text-accent inline-flex items-center justify-center"
          >
            <MailIcon />
          </span>
          <h2
            ref={sentHeadingRef}
            tabIndex={-1}
            className="outline-none text-2xl mt-1 text-heading"
          >
            Check your email.
          </h2>
          <p className="text-sm text-text leading-relaxed">
            If an account exists for{" "}
            <strong className="text-heading">{sentEmail}</strong>, a reset link
            is on its way.
          </p>
          <p className="text-xs text-text-secondary leading-normal">
            It can take a minute. Check your spam folder too.
          </p>
        </div>

        <Button href="/login" className="w-full gap-1.5">
          <ChevronLeftIcon />
          Back to sign in
        </Button>

        <p className="text-center text-sm text-text-secondary">
          Didn&apos;t get it?{" "}
          <button
            type="button"
            onClick={handleResend}
            disabled={isCoolingDown || isPending}
            className="text-link font-bold hover:text-link-hover disabled:text-text-secondary disabled:cursor-not-allowed focus-visible:outline-none focus-visible:underline"
          >
            {isCoolingDown
              ? `Send again in ${cooldownRemaining}s`
              : isPending
                ? "Sending\u2026"
                : "Send it again"}
          </button>
        </p>

        <p className="text-center text-xs text-text-secondary">
          Wrong email?{" "}
          <button
            type="button"
            onClick={handleUseDifferent}
            className="text-link font-bold hover:text-link-hover focus-visible:outline-none focus-visible:underline"
          >
            Use a different one
          </button>
        </p>
      </AuthShell>
    );
  }

  const topError = state.status === "error" ? state.message : null;
  const serverEmailError =
    state.status === "field_error" ? state.emailError : "";
  const emailError = clientEmailError || serverEmailError;

  return (
    <AuthShell
      title="Forgot your password?"
      subtitle="Enter your email and we'll send you a link to reset it."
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
      <form
        action={formAction}
        onSubmit={handleSubmit}
        noValidate
        className="flex flex-col gap-[18px]"
      >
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
              if (clientEmailError) setClientEmailError("");
            }}
            aria-invalid={emailError ? true : undefined}
            aria-describedby={emailError ? "email-error" : undefined}
            className={AUTH_INPUT_CLASSES}
          />
          {emailError && (
            <p id="email-error" className="text-danger text-sm">
              {emailError}
            </p>
          )}
        </div>

        {topError && (
          <p role="alert" aria-live="assertive" className="text-danger text-sm">
            {topError}
          </p>
        )}

        <Button type="submit" disabled={isPending} className="w-full">
          {isPending ? "Sending\u2026" : "Send reset link"}
        </Button>
      </form>
    </AuthShell>
  );
}
