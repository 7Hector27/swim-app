"use client";

import { useEffect, useId, useState } from "react";
import type { LessonDurationMinutes } from "@swim-app/shared";

import { mondayOf } from "@/lib/calendarDate";
import {
  detectLocalOverlap,
  formatTimeOption,
  laDateTimeToUtcIso,
  timeOptionsFor,
  type CoachWeekLesson,
} from "./helpers";

interface Props {
  initialDate: string;
  today: string;
  durationMinutes: LessonDurationMinutes;
  // The time a lesson being moved has now. It can't be picked again.
  currentStartsAt?: string;
  fetchWeekLessons: (monday: string) => Promise<CoachWeekLesson[]>;
  onUseTime: (startsAt: string) => void;
  onClose: () => void;
}

const FIELD =
  "h-12 w-full rounded-[12px] border border-card-raised-border bg-card-raised-bg px-3 text-base text-heading";
const DEFAULT_TIME = "16:00";

export default function CustomTimePanel({
  initialDate,
  today,
  durationMinutes,
  currentStartsAt,
  fetchWeekLessons,
  onUseTime,
  onClose,
}: Props) {
  const fieldId = useId();
  const [date, setDate] = useState(initialDate);
  const [chosenTime, setChosenTime] = useState(DEFAULT_TIME);
  const [lessons, setLessons] = useState<CoachWeekLesson[]>([]);

  const monday = date === "" ? null : mondayOf(date);
  const timeOptions = timeOptionsFor(date, today, Date.now());
  const time = timeOptions.includes(chosenTime) ? chosenTime : (timeOptions[0] ?? null);
  const startsAt = date === "" || time === null ? "" : laDateTimeToUtcIso(date, time);
  const isPast = startsAt !== "" && new Date(startsAt).getTime() <= Date.now();
  const isCurrent =
    startsAt !== "" &&
    currentStartsAt !== undefined &&
    Date.parse(startsAt) === Date.parse(currentStartsAt);
  const overlap =
    startsAt === ""
      ? { overlaps: false }
      : detectLocalOverlap({ startsAtUtc: startsAt, durationMinutes, existing: lessons });

  // Lessons at every pool in the chosen date's week, for the overlap check.
  useEffect(() => {
    if (monday === null) return;
    let cancelled = false;
    void fetchWeekLessons(monday).then((loaded) => {
      if (!cancelled) setLessons(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [monday, fetchWeekLessons]);

  return (
    <div className="flex flex-col gap-4 rounded-[14px] bg-card-inset-bg p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-base font-bold text-heading">Custom time</p>
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 text-sm font-bold text-link hover:text-link-hover dark:text-heading"
        >
          Close
        </button>
      </div>
      <div className="grid gap-3 tablet:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${fieldId}-date`} className="text-sm font-semibold text-text">
            Date
          </label>
          <input
            id={`${fieldId}-date`}
            type="date"
            min={today}
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className={FIELD}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${fieldId}-time`} className="text-sm font-semibold text-text">
            Time
          </label>
          <select
            id={`${fieldId}-time`}
            value={time ?? ""}
            onChange={(event) => setChosenTime(event.target.value)}
            className={FIELD}
          >
            {timeOptions.map((option) => (
              <option key={option} value={option}>
                {formatTimeOption(option)}
              </option>
            ))}
          </select>
        </div>
      </div>
      {isPast && (
        <p role="alert" className="text-sm font-semibold text-danger">
          That time has already passed. Pick a time in the future.
        </p>
      )}
      {!isPast && isCurrent && (
        <p role="alert" className="text-sm font-semibold text-danger">
          That&apos;s the current time. Pick a different one.
        </p>
      )}
      {!isPast && !isCurrent && overlap.overlaps && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {overlap.overlapLabel}
        </p>
      )}
      <button
        type="button"
        disabled={startsAt === "" || isPast || isCurrent || overlap.overlaps}
        onClick={() => onUseTime(startsAt)}
        className="inline-flex min-h-11 items-center justify-center self-start rounded-button bg-button-primary-background px-5 text-sm font-bold text-button-primary-text transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] disabled:opacity-50 motion-reduce:transition-none"
      >
        Use this time
      </button>
    </div>
  );
}
