"use client";

import { startTransition, useActionState, useMemo, useRef, useState } from "react";

import {
  CLUB_NAME_MAX_LENGTH,
  SWIMMER_NAME_MAX_LENGTH,
  type Club,
  type HouseholdRole,
  type ParentSwimmer,
  type SwimmerClubInput,
} from "@swim-app/shared";

import SessionErrorText from "@/components/SessionErrorText";
import FieldError from "@/components/FieldError";
import SegmentedControl from "@/components/SegmentedControl";
import ClubCombobox from "@/components/SwimmerForm/ClubCombobox";
import { useFocusFormResult } from "@/lib/useFocusFormResult";

import { editSwimmer } from "./actions";
import EditSwimmerHero from "./EditSwimmerHero";
import LeaderboardCard from "./LeaderboardCard";
import { parentSwimmerAge, toClubInputs } from "./helpers";
import type { EditSwimmerState } from "./helpers";

const initialState: EditSwimmerState = { status: "idle" };

const inputClass =
  "h-[52px] px-4 rounded-[14px] border border-border bg-background text-text placeholder:text-placeholder-border focus:outline-none focus:ring-2 focus:ring-focus-ring focus:ring-offset-2 focus:ring-offset-background";

interface EditSwimmerContentProps {
  swimmer: ParentSwimmer;
  householdRole: HouseholdRole;
  colorIndex: number;
  clubs: Club[];
}

type YesNo = "yes" | "no";
type Sex = "female" | "male";

export default function EditSwimmerContent({
  swimmer,
  householdRole,
  colorIndex,
  clubs,
}: EditSwimmerContentProps) {
  const age = useMemo(() => parentSwimmerAge(swimmer.birthDate), [swimmer.birthDate]);
  const initialValues = useMemo(
    () => ({
      firstName: swimmer.firstName,
      lastName: swimmer.lastName,
      birthDate: swimmer.birthDate,
      sex: swimmer.sex,
      isPublic: swimmer.isPublic,
      clubs: toClubInputs(swimmer.clubs),
    }),
    [swimmer],
  );

  const boundEditSwimmer = useMemo(
    () => editSwimmer.bind(null, swimmer.id),
    [swimmer.id],
  );
  const [state, formAction, isPending] = useActionState(boundEditSwimmer, initialState);
  const formRef = useRef<HTMLFormElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  useFocusFormResult(state, formRef, messageRef);

  const canEdit = householdRole === "owner" || householdRole === "manager";

  const fieldErrors = state.status === "field_errors" ? state.errors : {};
  const topError = state.status === "error" ? state.message : null;
  const noChanges = state.status === "no_changes";

  // Local state so the controlled toggles can show/hide dependent fields
  // (Yes-club → ClubCombobox). The saved value gets rebuilt into a JSON
  // string in `clubsJson` before submit so the server action's existing
  // parser can keep its contract.
  const [onTeam, setOnTeam] = useState<YesNo>(
    initialValues.clubs.length > 0 ? "yes" : "no",
  );
  const [clubSelection, setClubSelection] = useState<string>(() => {
    const first = initialValues.clubs[0];
    if (!first) return "";
    return "clubId" in first ? first.clubId : "other";
  });
  const [otherClubName, setOtherClubName] = useState<string>(() => {
    const first = initialValues.clubs[0];
    if (!first || "clubId" in first) return "";
    return first.otherClubName;
  });

  const clubsJson = buildClubsJson({ onTeam, clubSelection, otherClubName, initialValues });
  const initialJson = JSON.stringify(initialValues);

  const clubSelectionComplete =
    onTeam === "no" ||
    (clubSelection !== "" && clubSelection !== "other") ||
    (clubSelection === "other" && otherClubName.trim().length > 0);

  const isSubmitDisabled = !clubSelectionComplete || isPending;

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
      <EditSwimmerHero swimmer={swimmer} colorIndex={colorIndex} age={age} />
      <main className="mx-auto max-w-content w-full px-page pb-24 tablet:pb-16 flex flex-col gap-6">
        {!canEdit && (
          <div className="bg-surface-raised border border-border rounded-card p-5 text-sm text-text-secondary">
            You have view-only access to this household. Contact the owner or manager to make
            changes.
          </div>
        )}

        {topError && (
          <p ref={messageRef} tabIndex={-1} role="alert" className="text-sm text-danger outline-none">
            <SessionErrorText message={topError} />
          </p>
        )}
        {noChanges && (
          <p
            ref={messageRef}
            tabIndex={-1}
            aria-live="polite"
            className="text-sm text-text-secondary outline-none"
          >
            No changes to save.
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
          <fieldset
            disabled={!canEdit}
            className="m-0 p-5 tablet:p-6 border border-border bg-surface-raised rounded-card flex flex-col gap-5"
          >
            <legend className="float-left mb-2 font-heading text-lg text-heading">
              About {swimmer.firstName}
            </legend>
            <div className="w-full clear-both flex flex-col gap-5">
              {/* First + last name side-by-side on tablet+ */}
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
                    defaultValue={initialValues.firstName}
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
                    defaultValue={initialValues.lastName}
                    maxLength={SWIMMER_NAME_MAX_LENGTH}
                    aria-invalid={fieldErrors["lastName"] !== undefined}
                    aria-describedby={fieldErrors["lastName"] ? "lastName-error" : undefined}
                    className={inputClass}
                  />
                  <FieldError id="lastName-error" message={fieldErrors["lastName"]} />
                </div>
              </div>

              {/* DOB + age chip */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="birthDate" className="text-sm font-semibold text-text">
                    Date of birth
                  </label>
                  <span className="text-xs text-text-secondary">Age {age}</span>
                </div>
                <input
                  id="birthDate"
                  name="birthDate"
                  type="date"
                  required
                  defaultValue={initialValues.birthDate}
                  aria-invalid={fieldErrors["birthDate"] !== undefined}
                  aria-describedby={fieldErrors["birthDate"] ? "birthDate-error" : undefined}
                  className={inputClass}
                />
                <FieldError id="birthDate-error" message={fieldErrors["birthDate"]} />
              </div>

              {/* Gender */}
              <SegmentedControl<Sex>
                name="sex"
                legend="Gender"
                helper="Meets group events by gender, so this picks the right time standards."
                options={[
                  { value: "female", label: "Female" },
                  { value: "male", label: "Male" },
                ]}
                defaultValue={initialValues.sex}
                required
                {...(fieldErrors["sex"] && {
                  errorMessage: fieldErrors["sex"],
                  errorId: "sex-error",
                })}
              />
            </div>
          </fieldset>

          {/* ── Swim club card ──────────────────────────────────────── */}
          <fieldset
            disabled={!canEdit}
            className="m-0 p-5 tablet:p-6 border border-border bg-surface-raised rounded-card flex flex-col gap-5"
          >
            <legend className="float-left mb-2 font-heading text-lg text-heading">
              Swim club
            </legend>
            <div className="w-full clear-both flex flex-col gap-4">
              <SegmentedControl<YesNo>
                name="onTeam"
                legend={`Is ${swimmer.firstName} on a swim club or team?`}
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

          {/* Hidden inputs the server action reads. */}
          <input type="hidden" name="clubsJson" value={clubsJson} />
          <input type="hidden" name="initialJson" value={initialJson} />
          <input type="hidden" name="swimmerId" value={swimmer.id} />

          {/* Save + Cancel footer */}
          <div className="flex flex-col-reverse tablet:flex-row tablet:justify-end tablet:items-center gap-3 tablet:gap-4">
            <a
              href={`/dashboard/swimmers/${swimmer.id}`}
              className="inline-flex items-center justify-center min-h-11 px-4 text-sm font-bold text-text-secondary hover:text-heading tablet:self-auto"
            >
              Cancel
            </a>
            <button
              type="submit"
              disabled={isSubmitDisabled || !canEdit}
              className="inline-flex items-center justify-center h-[52px] px-8 rounded-full bg-button-primary-background text-button-primary-text text-base font-bold disabled:opacity-50 disabled:cursor-not-allowed hover:opacity-90 transition-opacity"
            >
              {isPending ? "Saving\u2026" : "Save changes"}
            </button>
          </div>
        </form>

        {/* ── Privacy card ───────────────────────────────────────── */}
        <LeaderboardCard
          swimmer={swimmer}
          age={age}
          colorIndex={colorIndex}
          householdRole={householdRole}
        />
      </main>
    </div>
  );
}

// ── Form helpers ──────────────────────────────────────────────────────────

interface BuildClubsJsonArgs {
  onTeam: YesNo;
  clubSelection: string;
  otherClubName: string;
  initialValues: { clubs: SwimmerClubInput[] };
}

function buildClubsJson({
  onTeam,
  clubSelection,
  otherClubName,
  initialValues,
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

  // Preserve any extra club entries past the first if the first one
  // hasn't actually changed from what we started with. Matches the
  // existing SwimmerForm behavior for edit mode.
  const initialFirst = initialValues.clubs[0];
  const extras = initialValues.clubs.slice(1);
  const unchanged =
    !!initialFirst &&
    (("clubId" in current &&
      "clubId" in initialFirst &&
      current.clubId === initialFirst.clubId) ||
      ("otherClubName" in current &&
        "otherClubName" in initialFirst &&
        current.otherClubName === initialFirst.otherClubName));
  if (unchanged && extras.length > 0) {
    return JSON.stringify([current, ...extras]);
  }

  return JSON.stringify([current]);
}
