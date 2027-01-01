"use client";

import Link from "next/link";
import { useActionState } from "react";

import type { InviteStatus } from "@swim-app/shared";

import AuthShell from "@/components/AuthShell";
import Button from "@/components/Button";

import { acceptInviteAction, type AcceptState } from "./actions";

interface InviteContentProps {
  status: InviteStatus | "not_found";
  householdName: string;
  token: string;
  isSignedIn: boolean;
}

const initialState: AcceptState = { status: "idle" };

function HomeIcon() {
  return (
    <svg
      aria-hidden="true"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 11l9-7 9 7" />
      <path d="M5 10v10h14V10" />
      <path d="M10 20v-6h4v6" />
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

function XIcon() {
  return (
    <svg
      aria-hidden="true"
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

// Household block shown on the signed-in and signed-out valid-invite views.
// The home-icon tile pairs the soft-accent surface with the accent color
// (same pattern as the reset-password / forgot-password tiles) so it flips
// cleanly in dark mode.
function HouseholdBlock({ householdName }: { householdName: string }) {
  return (
    <div className="flex items-center gap-3.5 p-4 rounded-2xl bg-surface-soft">
      <span
        aria-hidden="true"
        className="flex-none w-[52px] h-[52px] rounded-[14px] bg-pill-manager-background text-accent inline-flex items-center justify-center"
      >
        <HomeIcon />
      </span>
      <div className="min-w-0">
        <div className="text-xs font-extrabold tracking-[0.08em] text-text-secondary">
          HOUSEHOLD
        </div>
        <div className="font-heading text-xl text-heading leading-tight">
          {householdName}
        </div>
      </div>
    </div>
  );
}

function RoleAbility({
  met,
  children,
}: {
  met: boolean;
  children: React.ReactNode;
}) {
  const iconClass = met
    ? "bg-pill-countdown-background text-pill-countdown-text"
    : "bg-surface-soft text-text-secondary";
  return (
    <li className="flex gap-2 items-center text-sm text-text">
      <span
        aria-hidden="true"
        className={`flex-none w-5 h-5 rounded-full inline-flex items-center justify-center ${iconClass}`}
      >
        {met ? <CheckIcon /> : <XIcon />}
      </span>
      <span>{children}</span>
    </li>
  );
}

export default function InviteContent({
  status,
  householdName,
  token,
  isSignedIn,
}: InviteContentProps) {
  const boundAction = acceptInviteAction.bind(null, token);
  const [state, formAction, isPending] = useActionState(boundAction, initialState);

  // State 5: invalid / expired / revoked / used. Never reveal the household
  // name or inviter when the token can't be used.
  if (status !== "pending") {
    return (
      <AuthShell
        title="Invite unavailable."
        subtitle="Invite links only last a few days."
        cardSize="sm"
      >
        <div className="flex flex-col items-center text-center gap-2.5">
          <span
            aria-hidden="true"
            className="w-14 h-14 rounded-2xl bg-pill-manager-background text-accent inline-flex items-center justify-center"
          >
            <ClockIcon />
          </span>
          <h2 className="text-2xl mt-1 text-heading">
            This invite can&apos;t be used.
          </h2>
          <p className="text-sm text-text leading-relaxed">
            It expired, was turned off, or was already used.
          </p>
          <p className="text-xs text-text-secondary leading-normal">
            Ask the person who sent it for a new link.
          </p>
        </div>

        {isSignedIn ? (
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

  // Already-a-member path. The API returns HTTP 409 with code "already_member"
  // when the signed-in user is already in this household. We flip to this
  // view instead of surfacing the error at the top of the Join form so the
  // CTA matches the mock's "centered message + Go to my dashboard" shape.
  const alreadyMember =
    state.status === "error" && state.code === "already_member";

  if (alreadyMember) {
    return (
      <AuthShell
        title="You're invited."
        subtitle="Join to follow lessons and progress together."
        cardSize="sm"
      >
        <HouseholdBlock householdName={householdName} />
        <p className="text-sm text-text text-center leading-relaxed">
          You&apos;re already a member of {householdName}.
        </p>
        <Button href="/dashboard" className="w-full">
          Go to my dashboard
        </Button>
      </AuthShell>
    );
  }

  // Signed-out branch: show Create account + Log in CTAs with the current
  // invite path baked into returnTo so the user lands back here after
  // signup / sign-in.
  if (!isSignedIn) {
    const returnTo = encodeURIComponent(`/invite/${token}`);
    return (
      <AuthShell
        title="You're invited."
        subtitle="Join to follow lessons and progress together."
        cardSize="sm"
      >
        <HouseholdBlock householdName={householdName} />
        <p className="text-sm text-text text-center leading-relaxed">
          Create an account or log in to join. You&apos;ll come right back here.
        </p>
        <Button href={`/signup?returnTo=${returnTo}`} className="w-full">
          Create account
        </Button>
        <Button
          href={`/login?returnTo=${returnTo}`}
          variant="outline"
          className="w-full"
        >
          Log in
        </Button>
      </AuthShell>
    );
  }

  // Signed-in Join view.
  const topError =
    state.status === "error" && state.code !== "already_member"
      ? state.error
      : "";

  return (
    <AuthShell
      title="You're invited."
      subtitle="Join to follow lessons and progress together."
      cardSize="sm"
    >
      <HouseholdBlock householdName={householdName} />

      <div>
        <div className="flex items-center gap-2 text-[15px] font-bold text-heading">
          <span>You&apos;ll join as a</span>
          <span className="inline-block px-2.5 py-[3px] rounded-button text-xs font-extrabold bg-pill-viewer-background text-pill-viewer-text border border-border">
            Viewer
          </span>
        </div>

        <ul className="list-none mt-2.5 p-0 flex flex-col gap-2">
          <RoleAbility met>
            See swimmers, lessons, times and progress
          </RoleAbility>
          <RoleAbility met={false}>Book lessons or change anything</RoleAbility>
        </ul>

        <p className="mt-2.5 text-xs text-text-secondary">
          The owner can change your role later.
        </p>
        <p className="mt-2.5 text-sm font-bold text-text">
          Your current household will be closed.
        </p>
      </div>

      {topError && (
        <p role="alert" aria-live="assertive" className="text-danger text-sm">
          {topError}
        </p>
      )}

      <form action={formAction}>
        <Button type="submit" disabled={isPending} className="w-full">
          {isPending ? "Joining\u2026" : `Join ${householdName}`}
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
