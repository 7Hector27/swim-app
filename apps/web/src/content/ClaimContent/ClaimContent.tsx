"use client";

import Link from "next/link";
import { startTransition, useActionState, useId, useState } from "react";
import type { ClaimLinkStatus, ClaimPreviewResponse } from "@swim-app/shared";

import AuthShell from "@/components/AuthShell";
import Button from "@/components/Button";
import LeaderboardConsent from "@/components/LeaderboardConsent";
import LeaderboardFacts from "@/components/LeaderboardFacts";

import { acceptClaimAction, type AcceptState } from "./actions";

type Props =
  | {
      status: "not_found";
      token: string;
      isSignedIn: boolean;
      preview?: undefined;
      householdRole?: undefined;
    }
  | {
      status: ClaimLinkStatus;
      token: string;
      isSignedIn: boolean;
      preview: ClaimPreviewResponse;
      householdRole?: "owner" | "manager" | "viewer" | null;
    };

const initialState: AcceptState = { status: "idle" };

function formatBirthMonthYear(ym: string | null): string {
  if (!ym) return "";
  const [year, month] = ym.split("-");
  if (!year || !month) return "";
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(date);
}

function StarIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l2 2M10 2h4" />
    </svg>
  );
}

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

function LinkBrokenIcon() {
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
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </svg>
  );
}

export default function ClaimContent(props: Props) {
  const boundAction = acceptClaimAction.bind(null, props.token);
  const [state, formAction, isPending] = useActionState(boundAction, initialState);
  const [guardianChecked, setGuardianChecked] = useState(false);
  const [makePublic, setMakePublic] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const guardianId = useId();
  const switchDescId = useId();

  function toggleMakePublic() {
    setMakePublic((previous) => !previous);
    setConsentChecked(false);
  }

  // Submitted by hand because <form action> resets the form after an error,
  // which would untick the boxes on screen while their answers stay set.
  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
  }

  if (props.status !== "pending") {
    // Deliberately generic across every unavailable status: an "Ask Coach X"
    // variant would tell an attacker whether the token was ever valid.
    return (
      <AuthShell
        title="Link unavailable."
        subtitle="Claim links last 72 hours and work once."
        cardSize="sm"
      >
        <div className="flex flex-col items-center text-center gap-2.5">
          <span
            aria-hidden="true"
            className="w-14 h-14 rounded-2xl bg-pill-manager-background text-accent inline-flex items-center justify-center"
          >
            <LinkBrokenIcon />
          </span>
          <h2 className="text-2xl mt-1 text-heading">
            This link can&apos;t be used.
          </h2>
          <p className="text-sm text-text leading-relaxed">
            It expired, was turned off, or was already used.
          </p>
          <p className="text-xs text-text-secondary leading-normal">
            Ask your coach to send a new one.
          </p>
        </div>

        {props.isSignedIn ? (
          <Button href="/dashboard" className="w-full">
            Go to my dashboard
          </Button>
        ) : (
          <Button href="/" className="w-full">
            Back to home
          </Button>
        )}
      </AuthShell>
    );
  }

  const { preview, householdRole = null } = props;
  const hasFirstName = Boolean(preview.swimmerFirstName);
  const first = preview.swimmerFirstName ?? "this swimmer";
  const hasCoachFirst = Boolean(preview.coachFirstName);
  const coachFirst = preview.coachFirstName;
  const coachPhrase = hasCoachFirst ? `Coach ${coachFirst}` : "Your coach";
  const birthLine = formatBirthMonthYear(preview.birthMonthYear);
  const initial = hasFirstName ? first[0]!.toUpperCase() : "?";
  const errorMessage = state.status === "error" ? state.error : null;

  // Fresh signups land here as owners of a brand-new household. Null role
  // means the household fetch failed on the server; default to owner so we
  // don't silently hide the switch from the actual owner.
  const role: "owner" | "manager" | "viewer" = householdRole ?? "owner";

  if (role === "viewer") {
    return (
      <AuthShell
        title="Ask the owner to accept."
        subtitle={`${coachPhrase} started tracking ${first}.`}
        cardSize="sm"
      >
        <p className="text-sm text-text text-center leading-relaxed">
          You&apos;re a viewer in your household, so you can&apos;t add swimmers. Send this link to
          the owner or a manager to accept.
        </p>
        <Button href="/dashboard" className="w-full">
          Go to my dashboard
        </Button>
      </AuthShell>
    );
  }

  let switchDescription = "Off. You can turn this on later.";
  if (makePublic) {
    switchDescription = consentChecked
      ? `On. ${first} can show up.`
      : "On. Tick the box below to agree.";
  }

  const title = hasFirstName
    ? `Add ${first} to your family.`
    : "Add this swimmer to your family.";
  const subtitle = `${coachPhrase} started tracking ${first}. Accept to see everything in your account.`;

  return (
    <AuthShell title={title} subtitle={subtitle} cardSize="sm">
      <div className="flex items-center gap-3.5 p-4 rounded-2xl bg-surface-soft">
        <span
          aria-hidden="true"
          className="flex-none w-[52px] h-[52px] rounded-[14px] inline-flex items-center justify-center font-heading font-bold text-xl bg-[#FFE3D8] text-[#C2410C] dark:bg-[#4A2A20] dark:text-[#FFB59A]"
        >
          {initial}
        </span>
        <div className="min-w-0">
          <div className="text-xs font-extrabold tracking-[0.08em] text-text-secondary">
            SWIMMER
          </div>
          <div className="font-heading text-xl text-heading leading-tight">
            {first}
          </div>
          {birthLine && (
            <div className="text-sm text-text-secondary">Born {birthLine}</div>
          )}
        </div>
      </div>

      <div>
        <div className="text-[15px] font-bold text-heading">
          Comes with {first}
        </div>
        <ul className="list-none mt-2.5 p-0 flex flex-col gap-2 text-sm text-text">
          <li className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex-none w-[30px] h-[30px] rounded-[10px] bg-pill-manager-background text-accent inline-flex items-center justify-center"
            >
              <StarIcon />
            </span>
            <span>Skills and evaluations</span>
          </li>
          <li className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex-none w-[30px] h-[30px] rounded-[10px] bg-pill-manager-background text-accent inline-flex items-center justify-center"
            >
              <ClockIcon />
            </span>
            <span>Meet times</span>
          </li>
        </ul>
      </div>

      <form action={formAction} onSubmit={handleSubmit} className="flex flex-col gap-[18px]">
        <label
          htmlFor={guardianId}
          className="flex items-start gap-2.5 min-h-11 py-1 text-sm leading-relaxed text-text cursor-pointer"
        >
          <input
            id={guardianId}
            type="checkbox"
            name="guardianConfirmed"
            checked={guardianChecked}
            onChange={(event) => setGuardianChecked(event.target.checked)}
            required
            className="peer sr-only"
          />
          <span
            aria-hidden="true"
            className={`flex-none mt-[1px] w-[22px] h-[22px] rounded-md border-[1.5px] inline-flex items-center justify-center transition-colors duration-150 motion-reduce:transition-none peer-focus-visible:ring-2 peer-focus-visible:ring-focus-ring peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background ${
              guardianChecked
                ? "bg-accent border-accent text-on-accent"
                : "bg-surface-raised border-border"
            }`}
          >
            {guardianChecked && <CheckIcon />}
          </span>
          <span>I&apos;m {first}&apos;s parent or legal guardian.</span>
        </label>

        {role === "owner" && (
          <div className="p-[14px_16px] rounded-[14px] border border-border">
            <button
              type="button"
              role="switch"
              aria-checked={makePublic}
              aria-describedby={switchDescId}
              onClick={toggleMakePublic}
              className="w-full flex items-center gap-3 min-h-11 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-md"
            >
              <span className="flex-1">
                <span className="block text-[15px] font-bold text-heading">
                  Public leaderboards
                </span>
                <span
                  id={switchDescId}
                  className="block text-[13px] text-text-secondary"
                >
                  {switchDescription}
                </span>
              </span>
              <span
                aria-hidden="true"
                className={`flex-none w-[46px] h-7 rounded-full p-[3px] box-border inline-flex transition-colors duration-200 motion-reduce:transition-none ${
                  makePublic ? "bg-accent justify-end" : "bg-border justify-start"
                }`}
              >
                <span className="block w-[22px] h-[22px] rounded-full bg-text-on-section" />
              </span>
            </button>
            <div className="mt-3 pt-3 border-t border-border flex flex-col gap-4">
              {/* The link only gives a first name and birth month. */}
              <LeaderboardFacts firstName={preview.swimmerFirstName ?? ""} lastName="" sex={null} />
              {makePublic && (
                <LeaderboardConsent
                  firstName={preview.swimmerFirstName ?? ""}
                  sex={null}
                  checked={consentChecked}
                  onChange={setConsentChecked}
                />
              )}
            </div>
            {makePublic && <input type="hidden" name="makePublic" value="on" />}
            {makePublic && consentChecked && (
              <input type="hidden" name="consentAcknowledged" value="true" />
            )}
          </div>
        )}

        {role === "manager" && (
          <div className="px-[14px] py-3 rounded-[14px] bg-surface-soft text-[13px] leading-[1.5] text-text-secondary">
            {first} stays off public leaderboards. The household owner can turn
            that on later.
          </div>
        )}

        {errorMessage && (
          <p role="alert" aria-live="assertive" className="text-danger text-sm">
            {errorMessage}
          </p>
        )}

        <Button
          type="submit"
          disabled={!guardianChecked || (makePublic && !consentChecked) || isPending}
          className="w-full"
        >
          {isPending
            ? "Accepting\u2026"
            : hasFirstName
              ? `Accept and add ${first}`
              : "Accept and add swimmer"}
        </Button>
      </form>

      <div className="text-center">
        <Link
          href="/dashboard"
          className="inline-flex items-center min-h-11 px-2.5 text-[15px] font-bold text-text-secondary hover:text-text focus-visible:outline-none focus-visible:underline"
        >
          Not now
        </Link>
      </div>
    </AuthShell>
  );
}
