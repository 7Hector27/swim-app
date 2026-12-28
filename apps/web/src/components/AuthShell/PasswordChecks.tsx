"use client";

import { PASSWORD_MIN_LENGTH } from "@swim-app/shared";

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

interface PasswordCheckProps {
  label: string;
  met: boolean;
}

function PasswordCheck({ label, met }: PasswordCheckProps) {
  const iconClass = met
    ? "bg-pill-countdown-background text-pill-countdown-text"
    : "border border-border text-text-secondary";
  const textClass = met ? "text-pill-countdown-text" : "text-text-secondary";
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs ${textClass}`}>
      <span
        aria-hidden="true"
        className={`w-4 h-4 rounded-full inline-flex items-center justify-center ${iconClass}`}
      >
        {met && <CheckIcon />}
      </span>
      <span>
        {label}
        <span className="sr-only">, {met ? "met" : "not met"}</span>
      </span>
    </span>
  );
}

// Shared live-check strip used by /signup and /auth/reset-password. The
// "8+ characters" threshold is driven by the shared PASSWORD_MIN_LENGTH
// so a change in the schema flows to both pages without a silent copy.
interface PasswordChecksProps {
  password: string;
  confirmPassword: string;
}

export default function PasswordChecks({
  password,
  confirmPassword,
}: PasswordChecksProps) {
  const lengthMet = password.length >= PASSWORD_MIN_LENGTH;
  const matchMet = password !== "" && password === confirmPassword;
  return (
    <div aria-live="polite" className="flex flex-wrap gap-x-4 gap-y-2 -mt-1.5">
      <PasswordCheck
        label={`${PASSWORD_MIN_LENGTH}+ characters`}
        met={lengthMet}
      />
      <PasswordCheck label="Passwords match" met={matchMet} />
    </div>
  );
}
