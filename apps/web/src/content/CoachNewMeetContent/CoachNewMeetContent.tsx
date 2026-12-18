"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import {
  ageOnDate,
  distanceChipsForCourse,
  type CoachSwimmer,
  type Course,
  type StandardSetSummary,
} from "@swim-app/shared";

import { createMeetWithEntries } from "./actions";

interface CoachNewMeetContentProps {
  swimmers: CoachSwimmer[];
  standardSets: StandardSetSummary[];
  todayIso: string;
}

const COURSE_OPTIONS: Array<{ value: Course; label: string }> = [
  { value: "scy", label: "SCY yards" },
  { value: "scm", label: "SCM meters" },
  { value: "lcm", label: "LCM meters" },
];

const INITIAL_VISIBLE_SWIMMERS = 6;

// YYYY-MM → "YYYY-MM-15" for age math. The exact day doesn't matter: whole-
// year age brackets only flip on the birthday itself, and the roster stays
// in the same bracket for the month either side of their actual birthday.
function midMonthDate(birthMonthYear: string): string {
  return `${birthMonthYear}-15`;
}

function ageGroupLabelFor(
  swimmer: CoachSwimmer,
  set: StandardSetSummary | null,
  startIso: string,
): string | null {
  if (!set) return null;
  const age = ageOnDate(midMonthDate(swimmer.birthMonthYear), startIso);
  const group = set.ageGroups.find((entry) => {
    if (entry.minAge !== null && age < entry.minAge) return false;
    if (entry.maxAge !== null && age > entry.maxAge) return false;
    return true;
  });
  if (!group) return null;
  return `${swimmer.sex === "female" ? "Girls" : "Boys"} ${group.label}`;
}

export default function CoachNewMeetContent({
  swimmers,
  standardSets,
  todayIso,
}: CoachNewMeetContentProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState(todayIso);
  const [course, setCourse] = useState<Course>("scy");

  // Default to usa-swimming when present; otherwise the first active set.
  const defaultSetId =
    standardSets.find((set) => set.key === "usa-swimming")?.id ??
    standardSets[0]?.id ??
    "";
  const [standardSetId, setStandardSetId] = useState(defaultSetId);

  const [showAllSwimmers, setShowAllSwimmers] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const selectedSet = useMemo(
    () => standardSets.find((set) => set.id === standardSetId) ?? null,
    [standardSets, standardSetId],
  );

  // Alphabetical. Keeps a predictable order in the checklist.
  const orderedSwimmers = useMemo(
    () =>
      [...swimmers].sort((a, b) => {
        const lastCompare = a.lastName.localeCompare(b.lastName);
        if (lastCompare !== 0) return lastCompare;
        return a.firstName.localeCompare(b.firstName);
      }),
    [swimmers],
  );

  const visibleSwimmers = showAllSwimmers
    ? orderedSwimmers
    : orderedSwimmers.slice(0, INITIAL_VISIBLE_SWIMMERS);
  const hiddenCount = orderedSwimmers.length - visibleSwimmers.length;

  const chips = useMemo(() => distanceChipsForCourse(course), [course]);

  const endDateTooEarly = endDate < startDate;
  const canSubmit =
    name.trim().length > 0 &&
    startDate.length > 0 &&
    !endDateTooEarly &&
    standardSetId.length > 0 &&
    !isPending;

  function toggleSelected(swimmerId: string): void {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(swimmerId)) next.delete(swimmerId);
      else next.add(swimmerId);
      return next;
    });
  }

  function handleStartDateChange(value: string): void {
    setStartDate(value);
    // Keep end date in sync so single-day meets Just Work; the coach can
    // bump it later for a multi-day meet.
    if (endDate < value) setEndDate(value);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!canSubmit) return;
    setErrorMessage(null);
    startTransition(async () => {
      const result = await createMeetWithEntries({
        name: name.trim(),
        startDate,
        endDate,
        course,
        standardSetId,
        entries: Array.from(selectedIds),
      });
      if (result.status === "error") {
        setErrorMessage(result.message);
        return;
      }
      router.push(`/coach/meets/${result.meetId}`);
    });
  }

  return (
    <div className="flex flex-col flex-1">
      <main className="flex-1 px-page py-16">
        <div className="mx-auto max-w-content flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            <Link href="/coach/meets" className="text-sm text-link hover:text-link-hover">
              ‹ Meets
            </Link>
            <div className="flex flex-col gap-1">
              <h1
                className="text-heading font-heading font-semibold text-3xl"
                style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
              >
                New meet
              </h1>
              <p className="text-sm text-text-secondary">
                Set it up once, then enter times swimmer by swimmer.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-6">
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <label htmlFor="meet-name" className="text-sm font-semibold text-text">
                  Meet name
                </label>
                <input
                  id="meet-name"
                  type="text"
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g. Winter Invite"
                  className="h-12 px-3 rounded-lg border border-border bg-background text-text text-base focus:outline focus:outline-2 focus:outline-focus-ring"
                />
              </div>

              <div className="flex flex-col gap-2 tablet:flex-row tablet:gap-3">
                <div className="flex flex-col gap-1 flex-1">
                  <label htmlFor="meet-start" className="text-sm font-semibold text-text">
                    First day
                  </label>
                  <input
                    id="meet-start"
                    type="date"
                    required
                    value={startDate}
                    onChange={(event) => handleStartDateChange(event.target.value)}
                    className="h-12 px-3 rounded-lg border border-border bg-background text-text text-base focus:outline focus:outline-2 focus:outline-focus-ring"
                  />
                </div>
                <div className="flex flex-col gap-1 flex-1">
                  <label htmlFor="meet-end" className="text-sm font-semibold text-text">
                    Last day
                  </label>
                  <input
                    id="meet-end"
                    type="date"
                    required
                    value={endDate}
                    min={startDate}
                    onChange={(event) => setEndDate(event.target.value)}
                    className="h-12 px-3 rounded-lg border border-border bg-background text-text text-base focus:outline focus:outline-2 focus:outline-focus-ring"
                  />
                </div>
              </div>
              <p className="text-xs text-text-secondary -mt-1">
                One-day meet? Use the same date. Cuts use each swimmer's age on the first day.
              </p>
              {endDateTooEarly && (
                <p role="alert" className="text-xs text-danger">
                  Last day must be on or after the first day.
                </p>
              )}
            </div>

            <fieldset className="flex flex-col gap-2 border-0 p-0">
              <legend className="text-sm font-semibold text-text px-0">Course</legend>
              <div
                role="radiogroup"
                aria-label="Course"
                className="grid grid-cols-3 gap-[3px] p-[3px] rounded-lg border border-border bg-background"
              >
                {COURSE_OPTIONS.map((option) => {
                  const active = course === option.value;
                  return (
                    <button
                      type="button"
                      key={option.value}
                      role="radio"
                      aria-checked={active}
                      onClick={() => setCourse(option.value)}
                      className={`min-h-11 text-sm font-semibold rounded-md transition-colors ${
                        active
                          ? "bg-button-primary-background text-button-primary-text"
                          : "text-text-secondary"
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-col gap-1.5 mt-1">
                <span className="text-xs text-text-secondary">
                  Distances you'll be able to enter
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {chips.map((chip) => (
                    <span
                      key={chip.label}
                      className="text-xs px-2.5 py-1 rounded-full bg-surface-soft text-text"
                    >
                      {chip.label}
                    </span>
                  ))}
                </div>
              </div>
            </fieldset>

            <div className="flex flex-col gap-2">
              <label htmlFor="meet-standard-set" className="text-sm font-semibold text-text">
                Standard set
              </label>
              <select
                id="meet-standard-set"
                value={standardSetId}
                onChange={(event) => setStandardSetId(event.target.value)}
                className="h-12 px-3 rounded-lg border border-border bg-background text-text text-base focus:outline focus:outline-2 focus:outline-focus-ring"
              >
                {standardSets.length === 0 ? (
                  <option value="">No standards set available</option>
                ) : (
                  standardSets.map((set) => (
                    <option key={set.id} value={set.id}>
                      {set.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-3">
                <h2
                  className="font-heading font-semibold text-lg text-heading"
                  style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
                >
                  Who's swimming
                </h2>
                <span className="text-xs text-text-secondary">
                  {selectedIds.size} selected
                </span>
              </div>
              <p className="text-xs text-text-secondary">
                Optional. It tracks who still needs times entered.
              </p>

              {orderedSwimmers.length === 0 ? (
                <p className="text-sm text-text-secondary py-4">
                  No active swimmers yet.
                </p>
              ) : (
                <div className="rounded-card border border-border bg-background px-4">
                  <ul className="flex flex-col">
                    {visibleSwimmers.map((swimmer) => {
                      const checked = selectedIds.has(swimmer.id);
                      const label = ageGroupLabelFor(swimmer, selectedSet, startDate);
                      return (
                        <li key={swimmer.id}>
                          <label className="flex items-center gap-3 min-h-12 border-t border-border first:border-t-0 text-sm text-text cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSelected(swimmer.id)}
                              className="w-5 h-5 accent-button-primary-background"
                            />
                            <span className="flex-1 truncate">
                              {swimmer.firstName} {swimmer.lastName}
                            </span>
                            {label && (
                              <span className="text-xs text-text-secondary ml-auto">
                                {label}
                              </span>
                            )}
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                  {hiddenCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAllSwimmers(true)}
                      className="block w-full text-left text-sm text-link hover:text-link-hover py-3 border-t border-border"
                    >
                      Show all {orderedSwimmers.length} swimmers
                    </button>
                  )}
                </div>
              )}
            </div>

            {errorMessage && (
              <p role="alert" className="text-sm text-danger">
                {errorMessage}
              </p>
            )}

            <div className="flex flex-col gap-2 tablet:flex-row-reverse tablet:gap-3">
              <button
                type="submit"
                disabled={!canSubmit}
                className="inline-flex items-center justify-center w-full tablet:w-auto px-5 min-h-12 font-bold text-sm rounded-button bg-button-primary-background text-button-primary-text disabled:opacity-60"
              >
                {isPending ? "Creating…" : "Create meet"}
              </button>
              <Link
                href="/coach/meets"
                className="inline-flex items-center justify-center w-full tablet:w-auto px-5 min-h-12 font-semibold text-sm rounded-button border border-button-outline text-button-outline"
              >
                Cancel
              </Link>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}
