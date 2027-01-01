"use client";

import { startTransition, useActionState, useMemo, useRef, useState } from "react";

import {
  CLUB_NAME_MAX_LENGTH,
  SWIMMER_NAME_MAX_LENGTH,
  type Club,
  type SwimmerClubInput,
} from "@swim-app/shared";

import SessionErrorText from "@/components/SessionErrorText";
import FieldError from "@/components/FieldError";
import LeaderboardConsent from "@/components/LeaderboardConsent";
import SegmentedControl from "@/components/SegmentedControl";
import SwimmerFormHero from "@/components/SwimmerFormHero";
import ClubCombobox from "@/components/SwimmerForm/ClubCombobox";
import { leaderboardAgeGroupLabel } from "@/lib/ageGroup";
import { useFocusFormResult } from "@/lib/useFocusFormResult";

import { addSwimmer } from "./actions";
import type { AddSwimmerState } from "./helpers";

const initialState: AddSwimmerState = { status: "idle" };

const inputClass =
  "h-[52px] px-4 rounded-[14px] border border-border bg-background text-text placeholder:text-placeholder-border focus:outline-none focus:ring-2 focus:ring-focus-ring focus:ring-offset-2 focus:ring-offset-background";

interface AddSwimmerContentProps {
  clubs: Club[];
  // Only the household owner may put a swimmer on public leaderboards.
  canShowPublicly: boolean;
}

type YesNo = "yes" | "no";
type Sex = "female" | "male";

export default function AddSwimmerContent({ clubs, canShowPublicly }: AddSwimmerContentProps) {
  const [state, formAction, isPending] = useActionState(addSwimmer, initialState);

  const formRef = useRef<HTMLFormElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  useFocusFormResult(state, formRef, messageRef);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [sex, setSex] = useState<Sex | null>(null);
  const [onTeam, setOnTeam] = useState<YesNo | null>(null);
  const [clubSelection, setClubSelection] = useState<string>("");
  const [otherClubName, setOtherClubName] = useState<string>("");
  const [isPublicValue, setIsPublicValue] = useState<YesNo | null>(
    canShowPublicly ? null : "no",
  );
  const [consentChecked, setConsentChecked] = useState(false);

  const fieldErrors = state.status === "field_errors" ? state.errors : {};
  const topError = state.status === "error" ? state.message : null;

  const age = useMemo(() => computeAge(birthDate), [birthDate]);

  const clubsJson = useMemo(
    () => buildClubsJson({ onTeam, clubSelection, otherClubName }),
    [onTeam, clubSelection, otherClubName],
  );

  const clubFieldsComplete =
    onTeam === "no" ||
    (onTeam === "yes" &&
      ((clubSelection !== "" && clubSelection !== "other") ||
        (clubSelection === "other" && otherClubName.trim().length > 0)));

  const requiredFieldsFilled =
    firstName.trim().length > 0 &&
    lastName.trim().length > 0 &&
    birthDate !== "" &&
    sex !== null &&
    onTeam !== null &&
    clubFieldsComplete &&
    isPublicValue !== null &&
    (isPublicValue === "no" || consentChecked);

  const isSubmitDisabled = !requiredFieldsFilled || isPending;

  // Submitted by hand because <form action> resets the form afterwards, which
  // would wipe what the parent typed whenever something needs fixing. The form
  // still sets action: without it, a save before the page finishes loading
  // would put the swimmer's details in the URL.
  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
  }

  return (
    <div className="flex flex-col flex-1 wrap-anywhere">
      <SwimmerFormHero
        backHref="/dashboard"
        backLabel="Dashboard"
        title="Add a swimmer"
        subtitle="Takes about a minute. You can change this later."
        tile={
          <div
            aria-hidden="true"
            className="flex-shrink-0 flex items-center justify-center w-16 h-16 rounded-[18px] bg-accent text-on-accent"
          >
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 5v14M5 12h14"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
              />
            </svg>
          </div>
        }
      />

      <main className="mx-auto max-w-content w-full px-page pb-24 tablet:pb-16 flex flex-col gap-6">
        {topError && (
          <p ref={messageRef} tabIndex={-1} role="alert" className="text-sm text-danger outline-none">
            <SessionErrorText message={topError} />
          </p>
        )}

        <form
          ref={formRef}
          action={formAction}
          onSubmit={handleSubmit}
          className="flex flex-col gap-6"
          noValidate
        >
          {/* ── About card ───────────────────────────────────────────── */}
          <fieldset className="m-0 p-5 tablet:p-6 border border-border bg-surface-raised rounded-card flex flex-col gap-5">
            <legend className="float-left mb-2 font-heading text-lg text-heading">
              About your swimmer
            </legend>
            <div className="w-full clear-both flex flex-col gap-5">
              <div className="grid grid-cols-1 tablet:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="firstName" className="text-sm font-semibold text-text">
                    First name
                  </label>
                  <input
                    id="firstName"
                    name="firstName"
                    type="text"
                    autoComplete="given-name"
                    required
                    value={firstName}
                    onChange={(event) => setFirstName(event.target.value)}
                    maxLength={SWIMMER_NAME_MAX_LENGTH}
                    aria-invalid={fieldErrors["firstName"] !== undefined}
                    aria-describedby={fieldErrors["firstName"] ? "firstName-error" : undefined}
                    className={inputClass}
                  />
                  <FieldError id="firstName-error" message={fieldErrors["firstName"]} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="lastName" className="text-sm font-semibold text-text">
                    Last name
                  </label>
                  <input
                    id="lastName"
                    name="lastName"
                    type="text"
                    autoComplete="family-name"
                    required
                    value={lastName}
                    onChange={(event) => setLastName(event.target.value)}
                    maxLength={SWIMMER_NAME_MAX_LENGTH}
                    aria-invalid={fieldErrors["lastName"] !== undefined}
                    aria-describedby={fieldErrors["lastName"] ? "lastName-error" : undefined}
                    className={inputClass}
                  />
                  <FieldError id="lastName-error" message={fieldErrors["lastName"]} />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="birthDate" className="text-sm font-semibold text-text">
                    Date of birth
                  </label>
                  {age !== null && (
                    <span className="text-xs text-text-secondary">Age {age}</span>
                  )}
                </div>
                <input
                  id="birthDate"
                  name="birthDate"
                  type="date"
                  required
                  value={birthDate}
                  onChange={(event) => setBirthDate(event.target.value)}
                  aria-invalid={fieldErrors["birthDate"] !== undefined}
                  aria-describedby={fieldErrors["birthDate"] ? "birthDate-error" : undefined}
                  className={inputClass}
                />
                <FieldError id="birthDate-error" message={fieldErrors["birthDate"]} />
              </div>

              <SegmentedControl<Sex>
                name="sex"
                legend="Gender"
                helper="Meets group events by gender, so this picks the right time standards."
                options={[
                  { value: "female", label: "Female" },
                  { value: "male", label: "Male" },
                ]}
                value={sex}
                onChange={setSex}
                required
                {...(fieldErrors["sex"] && {
                  errorMessage: fieldErrors["sex"],
                  errorId: "sex-error",
                })}
              />
            </div>
          </fieldset>

          {/* ── Swim club card ──────────────────────────────────────── */}
          <fieldset className="m-0 p-5 tablet:p-6 border border-border bg-surface-raised rounded-card flex flex-col gap-5">
            <legend className="float-left mb-2 font-heading text-lg text-heading">
              Swim club
            </legend>
            <div className="w-full clear-both flex flex-col gap-4">
              <SegmentedControl<YesNo>
                name="onTeam"
                legend="Is your swimmer on a swim club or team?"
                options={[
                  { value: "yes", label: "Yes" },
                  { value: "no", label: "No" },
                ]}
                value={onTeam}
                onChange={(next) => {
                  setOnTeam(next);
                  if (next === "no") {
                    setClubSelection("");
                    setOtherClubName("");
                  }
                }}
              />

              {onTeam === "yes" && (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="clubSelect" className="text-sm font-semibold text-text">
                      Club or team
                    </label>
                    <ClubCombobox
                      inputId="clubSelect"
                      clubs={clubs}
                      value={clubSelection}
                      onChange={(next) => {
                        setClubSelection(next);
                        if (next !== "other") setOtherClubName("");
                      }}
                      {...(fieldErrors["clubs"] && { describedBy: "clubs-error" })}
                    />
                  </div>

                  {clubSelection === "other" && (
                    <div className="flex flex-col gap-1.5">
                      <label
                        htmlFor="otherClubName"
                        className="text-sm font-semibold text-text"
                      >
                        Club name
                      </label>
                      <input
                        id="otherClubName"
                        type="text"
                        value={otherClubName}
                        onChange={(event) => setOtherClubName(event.target.value)}
                        maxLength={CLUB_NAME_MAX_LENGTH}
                        {...(fieldErrors["clubs"] && { "aria-describedby": "clubs-error" })}
                        placeholder="Enter club or team name"
                        className={inputClass}
                      />
                    </div>
                  )}
                </div>
              )}

              <FieldError id="clubs-error" message={fieldErrors["clubs"]} />
            </div>
          </fieldset>

          {/* ── Privacy card ─────────────────────────────────────── */}
          <fieldset className="m-0 p-5 tablet:p-6 border border-border bg-surface-raised rounded-card flex flex-col gap-4">
            <legend className="float-left mb-2 font-heading text-lg text-heading">
              Privacy
            </legend>
            <div className="w-full clear-both flex flex-col gap-4">
              {canShowPublicly ? (
                <SegmentedControl<YesNo>
                  name="isPublic"
                  legend="Show on public leaderboards?"
                  helper="Leaderboards are on this website and anyone can see them, no account needed. Progress is tracked either way."
                  options={[
                    { value: "yes", label: "Yes" },
                    { value: "no", label: "No" },
                  ]}
                  value={isPublicValue}
                  onChange={(next) => {
                    setIsPublicValue(next);
                    if (next === "no") setConsentChecked(false);
                  }}
                  {...(fieldErrors["isPublic"] && {
                    errorMessage: fieldErrors["isPublic"],
                    errorId: "isPublic-error",
                  })}
                />
              ) : (
                <>
                  <input type="hidden" name="isPublic" value="no" />
                  <p className="text-sm text-text-secondary">
                    Your swimmer won&rsquo;t be on public leaderboards. Only the household owner can
                    turn that on, and they can do it later.
                  </p>
                </>
              )}

              {isPublicValue === "yes" && (
                <>
                  <PreviewRow
                    firstName={firstName}
                    lastName={lastName}
                    age={age}
                  />
                  <LeaderboardConsent
                    firstName={firstName}
                    lastName={lastName}
                    sex={sex}
                    checked={consentChecked}
                    onChange={setConsentChecked}
                  />
                </>
              )}
            </div>
          </fieldset>

          {/* Hidden inputs the server action reads */}
          <input type="hidden" name="clubsJson" value={clubsJson} />
          {isPublicValue === "yes" && consentChecked && (
            <input type="hidden" name="consentAcknowledged" value="true" />
          )}

          {/* Save + Cancel footer */}
          <div className="flex flex-col-reverse tablet:flex-row tablet:justify-end tablet:items-center gap-3 tablet:gap-4">
            <a
              href="/dashboard"
              className="inline-flex items-center justify-center min-h-11 px-4 text-sm font-bold text-text-secondary hover:text-heading"
            >
              Cancel
            </a>
            <div className="flex flex-col items-stretch tablet:items-end gap-1.5">
              <button
                type="submit"
                disabled={isSubmitDisabled}
                className="inline-flex items-center justify-center h-[52px] px-8 rounded-full bg-button-primary-background text-button-primary-text text-base font-bold disabled:opacity-50 disabled:cursor-not-allowed hover:opacity-90 transition-opacity"
              >
                {isPending ? "Adding\u2026" : "Add swimmer"}
              </button>
              {isSubmitDisabled && !isPending && (
                <p className="text-xs text-text-secondary">
                  Fill in the required fields to continue.
                </p>
              )}
            </div>
          </div>
        </form>
      </main>
    </div>
  );
}

// ── Preview row ───────────────────────────────────────────────────────────

function PreviewRow({
  firstName,
  lastName,
  age,
}: {
  firstName: string;
  lastName: string;
  age: number | null;
}) {
  const trimmedFirst = firstName.trim();
  const initial = trimmedFirst[0]?.toUpperCase() ?? "?";
  const lastInitial = lastName[0]?.toUpperCase() ?? "";
  const displayName = trimmedFirst || "Your swimmer";
  const nameLine = trimmedFirst && lastInitial
    ? `${trimmedFirst} ${lastInitial}.`
    : displayName;
  const ageLine = `${leaderboardAgeGroupLabel(age)} \u00B7 meet times`;
  return (
    <div className="rounded-card p-4 bg-surface-soft flex items-center gap-3">
      <div
        aria-hidden="true"
        className="flex-shrink-0 flex items-center justify-center w-9 h-9 rounded-[10px] font-heading font-bold bg-accent text-on-accent"
      >
        {initial}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold text-heading truncate">{nameLine}</div>
        <div className="text-xs text-text-secondary">{ageLine}</div>
      </div>
      <span className="text-xs text-text-secondary">Preview</span>
    </div>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────

function computeAge(birthDate: string): number | null {
  if (!birthDate) return null;
  const parts = birthDate.split("-").map(Number);
  if (parts.length !== 3) return null;
  const [year, month, day] = parts;
  if (year === undefined || month === undefined || day === undefined) return null;
  if (Number.isNaN(year) || Number.isNaN(month) || Number.isNaN(day)) return null;
  const now = new Date();
  let age = now.getFullYear() - year;
  const beforeBirthday =
    now.getMonth() + 1 < month ||
    (now.getMonth() + 1 === month && now.getDate() < day);
  if (beforeBirthday) age -= 1;
  if (age < 0 || age > 120) return null;
  return age;
}

interface BuildClubsJsonArgs {
  onTeam: YesNo | null;
  clubSelection: string;
  otherClubName: string;
}

function buildClubsJson({
  onTeam,
  clubSelection,
  otherClubName,
}: BuildClubsJsonArgs): string {
  if (onTeam !== "yes" || clubSelection === "") return "[]";
  let current: SwimmerClubInput;
  if (clubSelection === "other") {
    const trimmed = otherClubName.trim();
    if (!trimmed) return "[]";
    current = { otherClubName: trimmed };
  } else {
    current = { clubId: clubSelection };
  }
  return JSON.stringify([current]);
}
