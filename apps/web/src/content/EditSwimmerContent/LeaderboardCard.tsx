"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";

import type { HouseholdRole, ParentSwimmer } from "@swim-app/shared";

import LeaderboardConsent from "@/components/LeaderboardConsent";
import { leaderboardAgeGroupLabel } from "@/lib/ageGroup";
import { paletteFor } from "@/lib/avatarPalette";
import { pronounsFor } from "@/lib/pronouns";

import { toggleSwimmerPublic } from "./actions";
import type { PublicToggleState } from "./helpers";

interface LeaderboardCardProps {
  swimmer: ParentSwimmer;
  age: number;
  colorIndex: number;
  householdRole: HouseholdRole;
}

const initialState: PublicToggleState = { status: "idle" };

export default function LeaderboardCard({
  swimmer,
  age,
  colorIndex,
  householdRole,
}: LeaderboardCardProps) {
  const [confirming, setConfirming] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const confirmHeadingRef = useRef<HTMLHeadingElement>(null);

  const enableAction = useMemo(
    () => toggleSwimmerPublic.bind(null, swimmer.id, true),
    [swimmer.id],
  );
  const disableAction = useMemo(
    () => toggleSwimmerPublic.bind(null, swimmer.id, false),
    [swimmer.id],
  );
  const [enableState, enableFormAction, isEnablePending] = useActionState(
    enableAction,
    initialState,
  );
  const [disableState, disableFormAction, isDisablePending] = useActionState(
    disableAction,
    initialState,
  );

  // Visibility changed: close the confirm box and clear the consent tick, so
  // turning it on again always needs a fresh one. The button that was pressed
  // is gone by now, so focus goes to a message saying what happened.
  const [notice, setNotice] = useState<string | null>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const previousIsPublicRef = useRef(swimmer.isPublic);
  useEffect(() => {
    if (previousIsPublicRef.current === swimmer.isPublic) return;
    previousIsPublicRef.current = swimmer.isPublic;
    setConfirming(false);
    setConsentChecked(false);
    setNotice(
      swimmer.isPublic
        ? `${swimmer.firstName} is now on public leaderboards.`
        : `${swimmer.firstName} is off public leaderboards.`,
    );
  }, [swimmer.isPublic, swimmer.firstName]);
  useEffect(() => {
    if (notice !== null) noticeRef.current?.focus();
  }, [notice]);

  // Move focus to the confirm box's heading when it opens so SR + keyboard
  // users land on the question they're about to answer. Cancel returns
  // focus to the trigger button (handled in handleCancel).
  useEffect(() => {
    if (confirming) confirmHeadingRef.current?.focus();
  }, [confirming]);

  function handleCancel() {
    setConfirming(false);
    setConsentChecked(false);
    // Defer so the trigger is back in the DOM before we focus it.
    queueMicrotask(() => triggerRef.current?.focus());
  }

  const canEnable = householdRole === "owner";
  const pronouns = pronounsFor({ sex: swimmer.sex });
  const nameSubject = swimmer.firstName || pronouns.subject;
  const pronounPossessive = pronouns.possessive;

  return (
    <section
      aria-labelledby="leaderboard-card-title"
      className="bg-surface-raised border border-border rounded-card p-5 tablet:p-6 flex flex-col gap-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h2
          id="leaderboard-card-title"
          className="m-0 font-heading text-lg text-heading"
        >
          Public leaderboards
        </h2>
        {swimmer.isPublic ? <VisiblePill /> : <HiddenPill />}
      </div>

      {notice !== null && (
        <p ref={noticeRef} tabIndex={-1} role="status" className="text-sm text-success outline-none">
          {notice}
        </p>
      )}

      <PreviewRow
        swimmer={swimmer}
        age={age}
        colorIndex={colorIndex}
        faded={!swimmer.isPublic}
      />

      {swimmer.isPublic ? (
        <>
          <p className="text-sm text-text-secondary">
            Only first name, last initial, age group and meet times are shown. Changes take
            up to a minute.
          </p>
          {disableState.status === "error" && (
            <p role="alert" className="text-sm text-danger">
              {disableState.message}
            </p>
          )}
          <form action={disableFormAction} className="self-start">
            <button
              type="submit"
              disabled={isDisablePending}
              className="inline-flex items-center justify-center min-h-11 px-5 rounded-full border-2 border-danger text-danger text-sm font-bold disabled:opacity-60 hover:bg-danger/5 transition-colors"
            >
              {isDisablePending ? "Removing\u2026" : "Remove from leaderboards"}
            </button>
          </form>
        </>
      ) : (
        <>
          <p className="text-sm text-text-secondary">
            {nameSubject} isn&rsquo;t on any public leaderboard. Turn it on to show{" "}
            {pronounPossessive} best meet times next to swimmers {pronounPossessive} age.
            Only first name, last initial, age group and meet times are ever shown.
          </p>

          {canEnable ? (
            !confirming ? (
              <button
                ref={triggerRef}
                type="button"
                onClick={() => setConfirming(true)}
                className="self-start inline-flex items-center justify-center min-h-11 px-5 rounded-full border-2 border-accent text-accent text-sm font-bold hover:bg-accent/5 transition-colors"
              >
                Show on leaderboards
              </button>
            ) : (
              <div
                role="region"
                aria-labelledby="leaderboard-confirm-heading"
                className="border-[1.5px] border-accent rounded-card p-4 tablet:p-5 flex flex-col gap-3"
                style={{ background: "color-mix(in srgb, var(--color-accent) 8%, var(--color-surface-raised))" }}
              >
                <h3
                  ref={confirmHeadingRef}
                  id="leaderboard-confirm-heading"
                  tabIndex={-1}
                  className="m-0 text-base font-bold text-heading outline-none"
                >
                  Show {nameSubject} on public leaderboards?
                </h3>
                <LeaderboardConsent
                  firstName={swimmer.firstName}
                  lastName={swimmer.lastName}
                  sex={swimmer.sex}
                  checked={consentChecked}
                  onChange={setConsentChecked}
                />
                {enableState.status === "error" && (
                  <p role="alert" className="text-sm text-danger">
                    {enableState.message}
                  </p>
                )}
                <div className="flex gap-3 flex-wrap items-center">
                  <form action={enableFormAction}>
                    <input type="hidden" name="consentAcknowledged" value="true" />
                    <button
                      type="submit"
                      disabled={!consentChecked || isEnablePending}
                      className="inline-flex items-center justify-center min-h-11 px-5 rounded-full bg-button-primary-background text-button-primary-text text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed hover:opacity-90 transition-opacity"
                    >
                      {isEnablePending ? "Showing\u2026" : `Show ${nameSubject}`}
                    </button>
                  </form>
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="min-h-11 px-3 text-sm font-bold text-text-secondary hover:text-heading"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )
          ) : (
            <p className="text-sm text-text-secondary">
              {householdRole === "viewer"
                ? "Contact the household owner to change this setting."
                : "Only the household owner can show a swimmer on leaderboards."}
            </p>
          )}
        </>
      )}
    </section>
  );
}

// ── Pill ───────────────────────────────────────────────────────────────────

function VisiblePill() {
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold"
      style={{
        background: "color-mix(in srgb, var(--color-success) 20%, transparent)",
        color: "var(--color-success)",
      }}
    >
      <EyeIcon />
      Visible
    </span>
  );
}

function HiddenPill() {
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-surface-soft text-text-secondary">
      <EyeOffIcon />
      Hidden
    </span>
  );
}

function EyeIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3 3l18 18M10.6 6.17A10.8 10.8 0 0 1 12 6c6.5 0 10 7 10 7a18.4 18.4 0 0 1-3.2 4.07M6.3 6.3C3.5 8.33 2 12 2 12s3.5 7 10 7a10.8 10.8 0 0 0 4.3-.87"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9.5 9.5A3 3 0 0 0 12 15a3 3 0 0 0 2.5-1.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

// ── Preview row ────────────────────────────────────────────────────────────

function PreviewRow({
  swimmer,
  age,
  colorIndex,
  faded,
}: {
  swimmer: ParentSwimmer;
  age: number;
  colorIndex: number;
  faded: boolean;
}) {
  const palette = paletteFor(colorIndex);
  const initial = swimmer.firstName[0]?.toUpperCase() ?? "";
  const lastInitial = swimmer.lastName[0]?.toUpperCase() ?? "";
  return (
    <div
      className={`rounded-card p-4 bg-surface-soft flex items-center gap-3 ${faded ? "border border-dashed border-placeholder-border" : ""}`}
    >
      <div
        aria-hidden="true"
        className={`flex-shrink-0 flex items-center justify-center w-9 h-9 rounded-[10px] font-heading font-bold ${palette.light} ${palette.dark}`}
      >
        {initial}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold text-heading truncate">
          {swimmer.firstName} {lastInitial}.
        </div>
        <div className="text-xs text-text-secondary">
          {leaderboardAgeGroupLabel(age)} · meet times
        </div>
      </div>
      <span className="text-xs text-text-secondary">
        {faded ? "Preview" : "How it shows"}
      </span>
    </div>
  );
}

