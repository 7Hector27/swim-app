"use client";

import Link from "next/link";
import {
  useActionState,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import AuthShell from "@/components/AuthShell";

import { resendConfirmationAction, type ResendConfirmationState } from "./actions";

// Mock: docs/mocks/auth/confirm/confirm-email-phone-light.html — hero
// "Almost there." / "Confirm your email to finish signing up."; card
// with mail tile, Fraunces "Check your email." heading, email echoed
// back in bold, muted spam-folder line; optional soft "After you
// confirm" row when the signup came from an invite; "Didn't get it?
// Send it again" with a 60s cooldown; "Wrong email? Sign up again" to
// bounce back to the form with the fields kept.

interface Props {
  email: string;
  returnTo?: string | undefined;
  // Fired by "Sign up again". Parent component (SignupContent) toggles
  // a local-only "dismissed" flag so the form re-renders with the
  // in-memory field values still intact.
  onSignUpAgain: () => void;
}

const RESEND_COOLDOWN_SECONDS = 60;
const initialResendState: ResendConfirmationState = { status: "idle" };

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

function HomeIcon() {
  return (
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
      <path d="M3 11l9-7 9 7" />
      <path d="M5 10v10h14V10" />
    </svg>
  );
}

// Same shape as the invite page's token regex: a crafted `/invite/garbage`
// shouldn't surface the "After you confirm" row. The leading `/invite/`
// path plus a 43-char URL-safe token is the only form the row applies to.
const INVITE_RETURN_TO_RE = /^\/invite\/[A-Za-z0-9_-]{43}$/;
function isInviteReturnTo(returnTo: string | undefined): boolean {
  if (returnTo === undefined) return false;
  return INVITE_RETURN_TO_RE.test(returnTo);
}

export default function SuccessScreen({ email, returnTo, onSignUpAgain }: Props) {
  const [resendState, resendFormAction, isResending] = useActionState(
    resendConfirmationAction,
    initialResendState,
  );
  const [cooldownEndsAt, setCooldownEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Move focus to the Fraunces heading when this screen mounts so
  // keyboard + screen-reader users land right on the "check your email"
  // message. The aria-live region nearby makes the announcement polite.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  // Any successful resend (including the quiet "sent" we return for
  // bad emails / Supabase errors so we don't leak existence) starts the
  // 60s cooldown.
  useEffect(() => {
    if (resendState.status === "sent") {
      setCooldownEndsAt(Date.now() + RESEND_COOLDOWN_SECONDS * 1000);
    }
  }, [resendState]);

  // Tick the countdown every second while a cooldown is live.
  useEffect(() => {
    if (cooldownEndsAt === null) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [cooldownEndsAt]);

  const cooldownRemaining =
    cooldownEndsAt === null
      ? 0
      : Math.max(0, Math.ceil((cooldownEndsAt - now) / 1000));
  const isCoolingDown = cooldownRemaining > 0;

  const handleSignUpAgain = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      onSignUpAgain();
    },
    [onSignUpAgain],
  );

  const loginHref =
    returnTo !== undefined
      ? `/login?returnTo=${encodeURIComponent(returnTo)}`
      : "/login";
  const showInviteRow = isInviteReturnTo(returnTo);

  return (
    <AuthShell
      title="Almost there."
      subtitle="Confirm your email to finish signing up."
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
          ref={headingRef}
          tabIndex={-1}
          className="outline-none text-2xl mt-1 text-heading"
        >
          Check your email.
        </h2>
        <p className="text-sm text-text leading-relaxed">
          <strong
            data-testid="signup-success-email"
            className="text-heading break-all"
          >
            {email}
          </strong>
        </p>
        <p className="text-sm text-text leading-relaxed">
          If this email is new here, a confirmation link is on its way. Already
          have an account?{" "}
          <Link
            href={loginHref}
            className="text-link font-bold hover:text-link-hover"
          >
            Log in
          </Link>
          .
        </p>
        <p className="text-xs text-text-secondary leading-normal">
          It can take a minute. Check your spam folder too.
        </p>
      </div>

      {showInviteRow && (
        <div
          data-testid="signup-success-invite-row"
          className="flex items-center gap-2.5 px-3.5 py-3 rounded-[14px] bg-surface-soft text-sm text-text leading-snug"
        >
          <span
            aria-hidden="true"
            className="flex-none text-accent inline-flex"
          >
            <HomeIcon />
          </span>
          <span>
            After you confirm, you&apos;ll come back to finish joining the
            household.
          </span>
        </div>
      )}

      <form action={resendFormAction} className="contents">
        <input type="hidden" name="email" value={email} />
        {returnTo !== undefined && (
          <input type="hidden" name="returnTo" value={returnTo} />
        )}
        <p className="text-center text-sm text-text-secondary">
          Didn&apos;t get it?{" "}
          <button
            type="submit"
            data-testid="signup-success-resend"
            disabled={isCoolingDown || isResending}
            className="text-link font-bold hover:text-link-hover disabled:text-text-secondary disabled:cursor-not-allowed focus-visible:outline-none focus-visible:underline"
          >
            {isCoolingDown
              ? `Send again in ${cooldownRemaining}s`
              : isResending
                ? "Sending\u2026"
                : "Send it again"}
          </button>
        </p>
      </form>

      <p className="text-center text-xs text-text-secondary">
        Wrong email?{" "}
        <button
          type="button"
          onClick={handleSignUpAgain}
          data-testid="signup-success-sign-up-again"
          className="text-link font-bold hover:text-link-hover focus-visible:outline-none focus-visible:underline"
        >
          Sign up again
        </button>
      </p>
    </AuthShell>
  );
}
