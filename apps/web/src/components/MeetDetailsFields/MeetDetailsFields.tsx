"use client";

import { useId, useState } from "react";
import type { Course } from "@swim-app/shared";

import LockIcon from "@/components/LockIcon";
import { longDateLabel } from "@/lib/meetLabels";

import type { MeetDetailsState } from "./useMeetDetails";

interface MeetDetailsFieldsProps {
  state: MeetDetailsState;
  // A meet with saved swims keeps its course: every swim is tagged with it.
  isCourseLocked?: boolean;
}

const COURSES: { value: Course; label: string; detail: string }[] = [
  { value: "scy", label: "SCY", detail: "Yards" },
  { value: "scm", label: "SCM", detail: "Short meters" },
  { value: "lcm", label: "LCM", detail: "Long meters" },
];

const LABEL_CLASS = "text-sm font-bold text-text";
const FIELD_CLASS =
  "h-12 w-full min-w-0 rounded-xl border border-border bg-background px-3.5 text-base text-text";

export default function MeetDetailsFields({
  state,
  isCourseLocked = false,
}: MeetDetailsFieldsProps) {
  const { details, cutSets, isSetAutoPicked } = state;
  const fieldId = useId();
  const [isMultiDay, setIsMultiDay] = useState(
    details.endDate !== details.startDate,
  );
  const [isChoosingSet, setIsChoosingSet] = useState(false);
  const activeSet =
    cutSets.find((set) => set.id === details.standardSetId) ?? null;

  function toggleMultiDay(): void {
    if (isMultiDay) state.update({ endDate: details.startDate });
    setIsMultiDay(!isMultiDay);
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <label htmlFor={`${fieldId}-name`} className={LABEL_CLASS}>
          Meet name
        </label>
        <input
          id={`${fieldId}-name`}
          type="text"
          autoComplete="off"
          value={details.name}
          onChange={(event) => state.update({ name: event.target.value })}
          className={FIELD_CLASS}
        />
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor={`${fieldId}-start`} className={LABEL_CLASS}>
          Date
        </label>
        <div className="grid grid-cols-2 gap-2.5">
          <input
            id={`${fieldId}-start`}
            type="date"
            value={details.startDate}
            onChange={(event) => void state.changeStartDate(event.target.value)}
            className={FIELD_CLASS}
          />
          {isMultiDay ? (
            <input
              type="date"
              aria-label="Last day"
              value={details.endDate}
              min={details.startDate}
              onChange={(event) =>
                state.update({ endDate: event.target.value })
              }
              className={FIELD_CLASS}
            />
          ) : (
            <p
              className={`${FIELD_CLASS} flex items-center text-text-secondary`}
            >
              Same day
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={toggleMultiDay}
          className="-my-2 min-h-11 self-start text-sm font-bold text-link"
        >
          {isMultiDay ? "One-day meet" : "+ Multi-day meet"}
        </button>
      </div>

      <fieldset className="flex flex-col gap-2" disabled={isCourseLocked}>
        <legend className={`${LABEL_CLASS} mb-2`}>Course</legend>
        <div className="grid grid-cols-3 rounded-xl bg-surface-soft p-1">
          {COURSES.map((option) => (
            <label
              key={option.value}
              className="flex min-h-13 cursor-pointer flex-col items-center justify-center rounded-lg border border-transparent px-1 text-center text-text-secondary has-[:checked]:border-border has-[:checked]:bg-surface-raised has-[:checked]:text-text has-[:disabled]:cursor-not-allowed has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus-ring"
            >
              <input
                type="radio"
                name={`${fieldId}-course`}
                value={option.value}
                checked={details.course === option.value}
                onChange={() => state.update({ course: option.value })}
                className="sr-only"
              />
              <span className="text-base font-bold">{option.label}</span>
              <span className="text-xs">{option.detail}</span>
            </label>
          ))}
        </div>
        {isCourseLocked && (
          <p className="flex items-center gap-1.5 text-xs text-text-secondary">
            <LockIcon />
            Locked because this meet has saved times.
          </p>
        )}
      </fieldset>

      <div className="flex flex-col gap-2">
        <span id={`${fieldId}-cuts`} className={LABEL_CLASS}>
          Cuts measured against
        </span>
        {isChoosingSet ? (
          <select
            aria-labelledby={`${fieldId}-cuts`}
            value={details.standardSetId}
            onChange={(event) => {
              state.chooseSet(event.target.value);
              setIsChoosingSet(false);
            }}
            onBlur={() => setIsChoosingSet(false)}
            autoFocus
            className={FIELD_CLASS}
          >
            {cutSets.map((set) => (
              <option key={set.id} value={set.id}>
                {set.name}
              </option>
            ))}
          </select>
        ) : (
          <div className="flex min-h-14 items-center justify-between gap-3 rounded-xl bg-cut-background px-3.5 py-2 text-cut-text">
            <div className="min-w-0">
              <p className="text-sm font-bold">
                {activeSet?.name ?? "No cuts cover this date"}
              </p>
              {activeSet !== null && (
                <p className="text-xs">
                  {isSetAutoPicked && "Picked for you from the date. "}
                  {activeSet.validTo !== null &&
                    `Valid to ${longDateLabel(activeSet.validTo)}.`}
                </p>
              )}
            </div>
            {cutSets.length > 1 && (
              <button
                type="button"
                onClick={() => setIsChoosingSet(true)}
                className="-mr-2 min-h-11 flex-none px-2 text-sm font-bold"
              >
                Change
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
