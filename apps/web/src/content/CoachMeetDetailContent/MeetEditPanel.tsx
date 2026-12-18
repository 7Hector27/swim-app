"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import {
  ageOnDate,
  type Course,
  type MeetResultsResponse,
  type StandardSetSummary,
} from "@swim-app/shared";

import { deleteMeet, patchMeetHeader, replaceMeetEntries } from "./actions";

const COURSE_OPTIONS: Array<{ value: Course; label: string }> = [
  { value: "scy", label: "SCY yards" },
  { value: "scm", label: "SCM meters" },
  { value: "lcm", label: "LCM meters" },
];

const INITIAL_VISIBLE_SWIMMERS = 6;

// Narrow prop shape — this panel doesn't need every CoachSwimmer field, just
// enough to render the roster checklist. Avoids coupling the whole page to a
// Zod schema the panel would never otherwise touch.
export type EditMeetSwimmer = {
  id: string;
  firstName: string;
  lastName: string;
  sex: "female" | "male";
  birthMonthYear: string;
};

export type EditMeetStandardSet = Pick<
  StandardSetSummary,
  "id" | "name" | "ageGroups"
>;

interface MeetEditPanelProps {
  meet: MeetResultsResponse["meet"];
  swimmers: EditMeetSwimmer[];
  standardSets: EditMeetStandardSet[];
  initialEntryIds: string[];
  onClose: () => void;
}

function midMonthDate(birthMonthYear: string): string {
  return `${birthMonthYear}-15`;
}

function ageGroupLabelFor(
  swimmer: EditMeetSwimmer,
  set: EditMeetStandardSet | null,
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

export default function MeetEditPanel({
  meet,
  swimmers,
  standardSets,
  initialEntryIds,
  onClose,
}: MeetEditPanelProps) {
  const router = useRouter();

  const [name, setName] = useState(meet.name);
  const [startDate, setStartDate] = useState(meet.startDate);
  const [endDate, setEndDate] = useState(meet.endDate);
  const [course, setCourse] = useState<Course>(meet.course);
  const [standardSetId, setStandardSetId] = useState(meet.standardSetId);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    new Set(initialEntryIds),
  );
  const [showAllSwimmers, setShowAllSwimmers] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [isSaving, startSaving] = useTransition();
  const [isDeleting, startDeleting] = useTransition();

  const orderedSwimmers = useMemo(
    () =>
      [...swimmers].sort((a, b) => {
        const last = a.lastName.localeCompare(b.lastName);
        if (last !== 0) return last;
        return a.firstName.localeCompare(b.firstName);
      }),
    [swimmers],
  );
  const visibleSwimmers = showAllSwimmers
    ? orderedSwimmers
    : orderedSwimmers.slice(0, INITIAL_VISIBLE_SWIMMERS);
  const hiddenCount = orderedSwimmers.length - visibleSwimmers.length;

  const selectedSet = useMemo(
    () => standardSets.find((set) => set.id === standardSetId) ?? null,
    [standardSets, standardSetId],
  );

  const endDateTooEarly = endDate < startDate;
  const canSubmit =
    name.trim().length > 0 &&
    startDate.length > 0 &&
    !endDateTooEarly &&
    standardSetId.length > 0 &&
    !isSaving;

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
    if (endDate < value) setEndDate(value);
  }

  function handleSave(): void {
    if (!canSubmit) return;
    setErrorMessage(null);
    const header: Parameters<typeof patchMeetHeader>[1] = {
      name: name.trim(),
      startDate,
      endDate,
      standardSetId,
    };
    // Only send `course` when it actually changed — the server rejects a
    // course change on a meet with swims, and the user may have left the
    // segmented control alone.
    if (course !== meet.course) header.course = course;

    const currentEntries = new Set(initialEntryIds);
    const nextEntries = selectedIds;
    const entriesChanged =
      currentEntries.size !== nextEntries.size ||
      [...currentEntries].some((id) => !nextEntries.has(id));

    startSaving(async () => {
      const headerResult = await patchMeetHeader(meet.id, header);
      if (headerResult.status === "error") {
        setErrorMessage(headerResult.message);
        return;
      }
      if (entriesChanged) {
        const entriesResult = await replaceMeetEntries(
          meet.id,
          Array.from(nextEntries),
        );
        if (entriesResult.status === "error") {
          setErrorMessage(entriesResult.message);
          return;
        }
      }
      router.refresh();
      onClose();
    });
  }

  function handleDelete(): void {
    setErrorMessage(null);
    startDeleting(async () => {
      const result = await deleteMeet(meet.id);
      if (result.status === "error") {
        setErrorMessage(result.message);
        return;
      }
      router.push("/coach/meets");
    });
  }

  return (
    <section
      aria-label="Edit meet"
      className="flex flex-col gap-6 rounded-card border border-border bg-background p-4 tablet:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <h2
          className="font-heading font-semibold text-2xl text-heading"
          style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
        >
          Edit meet
        </h2>
        <button
          type="button"
          onClick={onClose}
          disabled={isSaving || isDeleting}
          className="text-sm text-link hover:text-link-hover min-h-11 px-1"
        >
          Cancel
        </button>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="edit-meet-name" className="text-sm font-semibold text-text">
          Meet name
        </label>
        <input
          id="edit-meet-name"
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="h-12 px-3 rounded-lg border border-border bg-background text-text text-base focus:outline focus:outline-2 focus:outline-focus-ring"
        />
      </div>

      <div className="flex flex-col gap-2 tablet:flex-row tablet:gap-3">
        <div className="flex flex-col gap-1 flex-1">
          <label htmlFor="edit-meet-start" className="text-sm font-semibold text-text">
            First day
          </label>
          <input
            id="edit-meet-start"
            type="date"
            value={startDate}
            onChange={(event) => handleStartDateChange(event.target.value)}
            className="h-12 px-3 rounded-lg border border-border bg-background text-text text-base focus:outline focus:outline-2 focus:outline-focus-ring"
          />
        </div>
        <div className="flex flex-col gap-1 flex-1">
          <label htmlFor="edit-meet-end" className="text-sm font-semibold text-text">
            Last day
          </label>
          <input
            id="edit-meet-end"
            type="date"
            value={endDate}
            min={startDate}
            onChange={(event) => setEndDate(event.target.value)}
            className="h-12 px-3 rounded-lg border border-border bg-background text-text text-base focus:outline focus:outline-2 focus:outline-focus-ring"
          />
        </div>
      </div>
      {endDateTooEarly && (
        <p role="alert" className="text-xs text-danger">
          Last day must be on or after the first day.
        </p>
      )}

      <fieldset className="flex flex-col gap-2 border-0 p-0">
        <legend className="text-sm font-semibold text-text px-0">Course</legend>
        <div
          role="radiogroup"
          aria-label="Course"
          className="grid grid-cols-3 gap-[3px] p-[3px] rounded-lg border border-border bg-background"
        >
          {COURSE_OPTIONS.map((option) => {
            const active = course === option.value;
            const locked = !meet.canChangeCourse && option.value !== meet.course;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={locked}
                onClick={() => {
                  if (!locked) setCourse(option.value);
                }}
                className={`min-h-11 text-sm font-semibold rounded-md transition-colors ${
                  active
                    ? "bg-button-primary-background text-button-primary-text"
                    : locked
                      ? "text-text-secondary opacity-60 cursor-not-allowed"
                      : "text-text-secondary"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
        {!meet.canChangeCourse && (
          <p className="text-xs text-text-secondary">
            Course is locked because this meet has saved times. Each saved swim is tagged with the meet's course, so switching now would leave existing results in the wrong pool length.
          </p>
        )}
      </fieldset>

      <div className="flex flex-col gap-1">
        <label htmlFor="edit-meet-set" className="text-sm font-semibold text-text">
          Standard set
        </label>
        <select
          id="edit-meet-set"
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
          <h3
            className="font-heading font-semibold text-lg text-heading"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            Who's swimming
          </h3>
          <span className="text-xs text-text-secondary">{selectedIds.size} selected</span>
        </div>
        {orderedSwimmers.length === 0 ? (
          <p className="text-sm text-text-secondary py-4">No active swimmers yet.</p>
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
                        <span className="text-xs text-text-secondary ml-auto">{label}</span>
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

      <div className="flex flex-col gap-2 tablet:flex-row tablet:items-center tablet:justify-between">
        <button
          type="button"
          onClick={handleSave}
          disabled={!canSubmit}
          className="inline-flex items-center justify-center tablet:w-auto px-5 min-h-12 font-bold text-sm rounded-button bg-button-primary-background text-button-primary-text disabled:opacity-60"
        >
          {isSaving ? "Saving…" : "Save changes"}
        </button>
        {!confirmingDelete ? (
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            disabled={isSaving || isDeleting}
            className="inline-flex items-center justify-center tablet:w-auto px-4 min-h-12 font-semibold text-sm rounded-button text-danger"
          >
            Delete meet
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <span className="text-xs text-text-secondary">
              Delete this meet and every time saved to it?
            </span>
            <button
              type="button"
              onClick={handleDelete}
              disabled={isDeleting}
              className="inline-flex items-center justify-center px-3 min-h-11 text-xs font-semibold rounded-button bg-danger text-button-primary-text disabled:opacity-60"
            >
              {isDeleting ? "Deleting…" : "Delete"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmingDelete(false)}
              disabled={isDeleting}
              className="inline-flex items-center justify-center px-3 min-h-11 text-xs font-semibold rounded-button border border-border text-text"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
