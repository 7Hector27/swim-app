"use client";

import Link from "next/link";
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { calculateAge, todayLA } from "@swim-app/shared";

import AuthShell from "@/components/AuthShell";
import {
  AUTH_INPUT_CLASSES,
  AUTH_PASSWORD_INPUT_CLASSES,
} from "@/components/AuthShell/authInputClasses";
import PasswordChecks from "@/components/AuthShell/PasswordChecks";
import Button from "@/components/Button";
import FieldError from "@/components/FieldError";
import PasswordInput from "@/components/PasswordInput";

import { signup } from "./actions";
import {
  AGE_ERROR,
  SIGNUP_FIELDS,
  signupFieldErrors,
  type SignupState,
} from "./helpers";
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

// A new tab, so reading a policy never costs someone the form they filled in.
function PolicyLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-link font-bold hover:text-link-hover"
    >
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

export default function SignupContent({
  returnTo,
  termsVersion,
  privacyVersion,
  paymentsRefundVersion,
}: SignupContentProps) {
  const [state, formAction, isPending] = useActionState(signup, initialState);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const errorRef = useRef<HTMLParagraphElement>(null);
  // Local-only dismiss flag that overrides the action state so "Sign up
  // again" on SuccessScreen can bounce back to the form with every
  // typed field still in state (useActionState has no reset affordance
  // of its own).
  const [dismissedSuccess, setDismissedSuccess] = useState(false);
  const emailInputRef = useRef<HTMLInputElement>(null);

  const ageError =
    birthDate !== "" && calculateAge(birthDate, todayLA()) < 18 ? AGE_ERROR : "";

  function showFieldErrors(errors: Record<string, string>) {
    setFieldErrors(errors);
    const firstField = SIGNUP_FIELDS.find((field) => errors[field]);
    if (firstField) {
      formRef.current
        ?.querySelector<HTMLInputElement>(`[name="${firstField}"]`)
        ?.focus();
    }
  }

  function clearFieldError(field: string) {
    setFieldErrors(({ [field]: _cleared, ...rest }) => rest);
  }

  function errorProps(field: string) {
    return {
      "aria-invalid": fieldErrors[field] ? true : undefined,
      "aria-describedby": fieldErrors[field] ? `${field}-error` : undefined,
    };
  }

  useEffect(() => {
    if (state.status === "error") errorRef.current?.focus();
    if (state.status === "field_errors") showFieldErrors(state.errors);
  }, [state]);

  // Clear the dismiss flag as soon as a new submission starts, so the
  // next success state puts SuccessScreen back on screen (otherwise the
  // flag from a prior "Sign up again" would keep the form rendered
  // forever).
  useEffect(() => {
    if (isPending) setDismissedSuccess(false);
  }, [isPending]);

  if (state.status === "success" && !dismissedSuccess) {
    return (
      <SuccessScreen
        email={state.email}
        {...(state.returnTo !== undefined && { returnTo: state.returnTo })}
        onSignUpAgain={() => {
          setDismissedSuccess(true);
          // Defer focus so the form re-renders before we try to focus
          // the input (focus() on an unmounted input is a no-op).
          setTimeout(() => emailInputRef.current?.focus(), 0);
        }}
      />
    );
  }

  const topError = state.status === "error" ? state.message : "";

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    const errors = signupFieldErrors(
      {
        fullName,
        email: email.trim(),
        phone: phone.trim() || null,
        password,
        birthDate,
        acceptedTerms,
        acceptedPolicyVersions: {
          terms: termsVersion,
          privacy: privacyVersion,
          payments_refund: paymentsRefundVersion,
        },
      },
      confirmPassword,
    );
    // Sent by hand because React resets the form after an action finishes,
    // which would untick the policies box on every failed attempt.
    event.preventDefault();
    showFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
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
        ref={formRef}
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
            maxLength={100}
            onChange={(event) => {
              setFullName(event.target.value);
              clearFieldError("fullName");
            }}
            {...errorProps("fullName")}
            className={AUTH_INPUT_CLASSES}
          />
          <FieldError id="fullName-error" message={fieldErrors["fullName"]} />
        </div>

        <div className="grid grid-cols-1 gap-[18px] tablet:grid-cols-2 tablet:gap-[14px]">
          <div className="flex flex-col gap-2">
            <label htmlFor="email" className="text-sm font-bold text-heading">
              Email
            </label>
            <input
              ref={emailInputRef}
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                clearFieldError("email");
              }}
              {...errorProps("email")}
              className={AUTH_INPUT_CLASSES}
            />
            <FieldError id="email-error" message={fieldErrors["email"]} />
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
              maxLength={30}
              onChange={(event) => {
                setPhone(event.target.value);
                clearFieldError("phone");
              }}
              {...errorProps("phone")}
              className={AUTH_INPUT_CLASSES}
            />
            <FieldError id="phone-error" message={fieldErrors["phone"]} />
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
            aria-invalid={ageError || fieldErrors["birthDate"] ? true : undefined}
            aria-describedby="birthDate-age-error"
            onChange={(event) => {
              setBirthDate(event.target.value);
              clearFieldError("birthDate");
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
              onChange={(event) => {
                setPassword(event.target.value);
                clearFieldError("password");
              }}
              {...errorProps("password")}
              inputClassName={AUTH_PASSWORD_INPUT_CLASSES}
            />
            <FieldError id="password-error" message={fieldErrors["password"]} />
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
                clearFieldError("confirmPassword");
              }}
              {...errorProps("confirmPassword")}
              inputClassName={AUTH_PASSWORD_INPUT_CLASSES}
            />
            <FieldError
              id="confirmPassword-error"
              message={fieldErrors["confirmPassword"]}
            />
          </div>
        </div>

        <PasswordChecks password={password} confirmPassword={confirmPassword} />

        <div className="flex flex-col gap-2 mt-1">
          <label className="flex items-start gap-2.5 text-sm text-text leading-relaxed cursor-pointer">
            <input
              name="acceptedTerms"
              type="checkbox"
              checked={acceptedTerms}
              onChange={(event) => {
                setAcceptedTerms(event.target.checked);
                clearFieldError("acceptedTerms");
              }}
              {...errorProps("acceptedTerms")}
              className="mt-0.5 w-[22px] h-[22px] shrink-0 rounded-md accent-button-primary-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2"
            />
            <span>
              I agree to the{" "}
              <PolicyLink href="/terms">Terms of Service</PolicyLink>
              ,{" "}
              <PolicyLink href="/privacy">Privacy Policy</PolicyLink>
              , and{" "}
              <PolicyLink href="/refund-policy">
                Payments &amp; Refund Policy
              </PolicyLink>
              .
            </span>
          </label>
          <FieldError id="acceptedTerms-error" message={fieldErrors["acceptedTerms"]} />
        </div>

        <Button type="submit" disabled={isPending || !!ageError} className="w-full">
          {isPending ? "Creating account\u2026" : "Create account"}
        </Button>
      </form>
    </AuthShell>
  );
}
