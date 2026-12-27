"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";

import { calculateAge, todayLA } from "@swim-app/shared";

import AuthShell from "@/components/AuthShell";
import {
  AUTH_INPUT_CLASSES,
  AUTH_PASSWORD_INPUT_CLASSES,
} from "@/components/AuthShell/authInputClasses";
import Button from "@/components/Button";
import PasswordInput from "@/components/PasswordInput";

import { signup } from "./actions";
import FieldError from "./FieldError";
import { AGE_ERROR, type SignupState } from "./helpers";
import SuccessScreen from "./SuccessScreen";

interface SignupContentProps {
  returnTo?: string;
  // ADR 036 Phase 8 Part B Stop 3: the signup page's server component
  // passes the three active policy versions as props. They land in
  // hidden inputs so the server action submits a value the user
  // actually saw — the browser cannot invent a version it did not.
  termsVersion: string;
  privacyVersion: string;
  paymentsRefundVersion: string;
}

const initialState: SignupState = { status: "idle" };

const SECTION_LABEL_CLASSES =
  "text-xs font-extrabold tracking-[0.08em] text-text-secondary";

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

export default function SignupContent({
  returnTo,
  termsVersion,
  privacyVersion,
  paymentsRefundVersion,
}: SignupContentProps) {
  const [state, formAction, isPending] = useActionState(signup, initialState);
  const [confirmPasswordError, setConfirmPasswordError] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const errorRef = useRef<HTMLParagraphElement>(null);

  const ageError =
    birthDate !== "" && calculateAge(birthDate, todayLA()) < 18 ? AGE_ERROR : "";

  useEffect(() => {
    if (state.status === "error" || state.status === "field_errors") {
      errorRef.current?.focus();
    }
  }, [state]);

  if (state.status === "success") return <SuccessScreen />;

  const fieldErrors = state.status === "field_errors" ? state.errors : {};
  const topError = state.status === "error" ? state.message : "";

  const lengthMet = password.length >= 8;
  const matchMet = password !== "" && password === confirmPassword;

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    if (password !== confirmPassword) {
      event.preventDefault();
      setConfirmPasswordError("Passwords don't match.");
      return;
    }
    setConfirmPasswordError("");
  }

  const loginHref =
    returnTo !== undefined ? `/login?returnTo=${encodeURIComponent(returnTo)}` : "/login";

  return (
    <AuthShell
      title="Create your account."
      subtitle="Book lessons with Coach Jason and track your swimmer's progress."
      cardSize="md"
      footer={
        <>
          Already have an account?{" "}
          <Link href={loginHref} className="text-link font-bold hover:text-link-hover">
            Log in
          </Link>
        </>
      }
    >
      <form
        action={formAction}
        noValidate
        onSubmit={handleSubmit}
        className="flex flex-col gap-[18px]"
      >
        {returnTo !== undefined && (
          <input type="hidden" name="returnTo" value={returnTo} />
        )}
        {/* ADR 036 Phase 8 Part B Stop 3: carry the policy versions
            the user actually saw on this page. The API rejects
            signups whose versions don't match the current server
            constants with 422 stale_policy_versions. */}
        <input type="hidden" name="termsVersion" value={termsVersion} />
        <input type="hidden" name="privacyVersion" value={privacyVersion} />
        <input
          type="hidden"
          name="paymentsRefundVersion"
          value={paymentsRefundVersion}
        />

        <p
          ref={errorRef}
          role="alert"
          aria-live="assertive"
          tabIndex={-1}
          className="outline-none text-danger text-sm min-h-5"
        >
          {topError}
        </p>

        <div className={SECTION_LABEL_CLASSES}>ABOUT YOU</div>

        <div className="flex flex-col gap-2">
          <label htmlFor="fullName" className="text-sm font-bold text-heading">
            Full name
          </label>
          <input
            id="fullName"
            name="fullName"
            type="text"
            autoComplete="name"
            required
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            className={AUTH_INPUT_CLASSES}
          />
          <FieldError message={fieldErrors["fullName"]} />
        </div>

        <div className="grid grid-cols-1 gap-[18px] tablet:grid-cols-2 tablet:gap-[14px]">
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
            <FieldError message={fieldErrors["email"]} />
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="phone" className="text-sm font-bold text-heading">
              Phone{" "}
              <span className="font-medium text-text-secondary">(optional)</span>
            </label>
            <input
              id="phone"
              name="phone"
              type="tel"
              autoComplete="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              className={AUTH_INPUT_CLASSES}
            />
            <FieldError message={fieldErrors["phone"]} />
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="birthDate" className="text-sm font-bold text-heading">
            Your date of birth
          </label>
          <input
            id="birthDate"
            name="birthDate"
            type="date"
            autoComplete="bday"
            required
            value={birthDate}
            aria-describedby="birthDate-age-error"
            onChange={(event) => {
              setBirthDate(event.target.value);
            }}
            className={AUTH_INPUT_CLASSES}
          />
          <p
            id="birthDate-age-error"
            aria-live="polite"
            className="text-danger text-xs mt-1 min-h-4"
          >
            {ageError || fieldErrors["birthDate"] || ""}
          </p>
        </div>

        <div className={SECTION_LABEL_CLASSES}>PASSWORD</div>

        <div className="grid grid-cols-1 gap-[18px] tablet:grid-cols-2 tablet:gap-[14px]">
          <div className="flex flex-col gap-2">
            <label htmlFor="password" className="text-sm font-bold text-heading">
              Password
            </label>
            <PasswordInput
              id="password"
              name="password"
              autoComplete="new-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              inputClassName={AUTH_PASSWORD_INPUT_CLASSES}
            />
            <FieldError message={fieldErrors["password"]} />
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="confirmPassword" className="text-sm font-bold text-heading">
              Confirm password
            </label>
            <PasswordInput
              id="confirmPassword"
              name="confirmPassword"
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(event) => {
                setConfirmPassword(event.target.value);
                if (confirmPasswordError) setConfirmPasswordError("");
              }}
              inputClassName={AUTH_PASSWORD_INPUT_CLASSES}
            />
            <FieldError
              message={confirmPasswordError || fieldErrors["confirmPassword"]}
            />
          </div>
        </div>

        <div aria-live="polite" className="flex flex-wrap gap-x-4 gap-y-2 -mt-1.5">
          <PasswordCheck label="8+ characters" met={lengthMet} />
          <PasswordCheck label="Passwords match" met={matchMet} />
        </div>

        <div className="flex flex-col gap-2 mt-1">
          <label className="flex items-start gap-2.5 text-sm text-text leading-relaxed cursor-pointer">
            <input
              name="acceptedTerms"
              type="checkbox"
              className="mt-0.5 w-[22px] h-[22px] shrink-0 rounded-md accent-button-primary-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2"
            />
            <span>
              I agree to the{" "}
              <a href="/terms" className="text-link font-bold hover:text-link-hover">
                Terms of Service
              </a>
              ,{" "}
              <a href="/privacy" className="text-link font-bold hover:text-link-hover">
                Privacy Policy
              </a>
              , and{" "}
              <a
                href="/refund-policy"
                className="text-link font-bold hover:text-link-hover"
              >
                Payments &amp; Refund Policy
              </a>
              .
            </span>
          </label>
          <FieldError message={fieldErrors["acceptedTerms"]} />
        </div>

        <Button type="submit" disabled={isPending || !!ageError} className="w-full">
          {isPending ? "Creating account\u2026" : "Create account"}
        </Button>
      </form>
    </AuthShell>
  );
}
