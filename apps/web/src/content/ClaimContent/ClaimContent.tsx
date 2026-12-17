"use client";

import { useActionState, useState } from "react";
import type { ClaimLinkStatus, ClaimPreviewResponse } from "@swim-app/shared";

import Button from "@/components/Button";

import { acceptClaimAction, type AcceptState } from "./actions";

type Props =
  | {
      status: "not_found";
      token: string;
      preview?: undefined;
      householdRole?: undefined;
    }
  | {
      status: ClaimLinkStatus;
      token: string;
      preview: ClaimPreviewResponse;
      householdRole?: "owner" | "manager" | "viewer" | null;
    };

const initialState: AcceptState = { status: "idle" };

const UNAVAILABLE_COPY: Record<ClaimLinkStatus | "not_found", string> = {
  not_found: "This claim link is not valid.",
  expired: "This claim link has expired. Ask the coach to send a new one.",
  revoked: "This claim link has been revoked. Ask the coach to send a new one.",
  accepted: "This claim link has already been used.",
  // pending is handled separately below.
  pending: "",
};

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

function formatShortDate(iso: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(`${iso}T12:00:00Z`));
}

export default function ClaimContent(props: Props) {
  const boundAction = acceptClaimAction.bind(null, props.token);
  const [state, formAction, isPending] = useActionState(boundAction, initialState);
  const [guardianChecked, setGuardianChecked] = useState(false);

  if (props.status !== "pending") {
    const message = UNAVAILABLE_COPY[props.status];
    return (
      <div className="flex flex-col flex-1">
        <main className="flex-1 flex items-center justify-center px-page py-16">
          <div className="w-full max-w-sm text-center">
            <h1 className="text-heading mb-4">Claim link unavailable</h1>
            <p className="text-text-secondary">{message}</p>
          </div>
        </main>
      </div>
    );
  }

  const { preview, householdRole = null } = props;
  const swimmerFirstName = preview.swimmerFirstName ?? "this swimmer";
  const coachFirstName = preview.coachFirstName ?? "Your coach";
  const birthLine = formatBirthMonthYear(preview.birthMonthYear);
  const lastEvalLine = formatShortDate(preview.lastEvaluatedAt);
  const errorMessage = state.status === "error" ? state.error : null;

  return (
    <div className="flex flex-col flex-1">
      <main className="flex-1 flex items-center justify-center px-page py-16">
        <div className="w-full max-w-md flex flex-col gap-6">
          <div className="text-center flex flex-col gap-2">
            <h1 className="text-heading">
              Coach {coachFirstName} has started tracking a swimmer for your
              family.
            </h1>
            <p className="text-text-secondary text-sm">
              Confirm you&apos;re the parent and accept to bring this swimmer
              into your family in the app. Their evaluations, notes, and meet
              times carry over.
            </p>
          </div>

          <section
            aria-label="Swimmer details"
            className="rounded-lg border border-border bg-background p-4 flex flex-col gap-2"
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs uppercase tracking-wider font-bold text-text-secondary">
                Swimmer
              </span>
              <span className="text-text font-semibold">
                {preview.swimmerFirstName ?? ""}
              </span>
            </div>
            {birthLine && (
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs uppercase tracking-wider font-bold text-text-secondary">
                  Born
                </span>
                <span className="text-text-secondary text-sm">{birthLine}</span>
              </div>
            )}
            {lastEvalLine && (
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs uppercase tracking-wider font-bold text-text-secondary">
                  Last evaluated
                </span>
                <span className="text-text-secondary text-sm">{lastEvalLine}</span>
              </div>
            )}
          </section>

          <form action={formAction} className="flex flex-col gap-4">
            <label className="flex items-start gap-3 text-sm text-text">
              <input
                type="checkbox"
                name="guardianConfirmed"
                checked={guardianChecked}
                onChange={(event) => setGuardianChecked(event.target.checked)}
                className="mt-1 h-4 w-4"
              />
              <span>
                I confirm that I am a parent or legal guardian of {swimmerFirstName}.
              </span>
            </label>

            {householdRole === "owner" && (
              <label className="flex items-start gap-3 text-sm text-text">
                <input
                  type="checkbox"
                  name="makePublic"
                  className="mt-1 h-4 w-4"
                />
                <span>
                  Make {swimmerFirstName} visible on public leaderboards.
                </span>
              </label>
            )}

            {householdRole === "manager" && (
              <p className="text-xs text-text-secondary">
                The household owner can turn public leaderboard visibility on later.
              </p>
            )}

            {errorMessage && (
              <p aria-live="polite" className="text-danger text-sm">
                {errorMessage}
              </p>
            )}

            <Button
              type="submit"
              disabled={!guardianChecked || isPending}
              className="w-full"
            >
              {isPending ? "Accepting." : "Accept and add swimmer"}
            </Button>
          </form>

          <a
            href="/dashboard"
            className="text-center text-sm text-text-secondary hover:text-text transition-colors duration-150"
          >
            Cancel
          </a>
        </div>
      </main>
    </div>
  );
}
