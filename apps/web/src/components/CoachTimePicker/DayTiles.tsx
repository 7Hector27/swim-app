"use client";

import { useEffect, useRef } from "react";
import type { WeekDayAvailability } from "@swim-app/shared";

import {
  dayTileKind,
  dayTileLabel,
  formatDateLong,
  formatLessonTime,
  formatShortTime,
  formatWeekdayShort,
  laDateOfIso,
} from "./helpers";
import styles from "./CoachTimePicker.module.css";

interface Props {
  days: WeekDayAvailability[];
  selectedDate: string | null;
  // Picked start times (UTC ISO) to mark on their day. Pass none where a
  // pick should not be marked, like One lesson.
  markedStarts?: readonly string[];
  // The time a lesson being moved has now. Its day gets a dashed tag.
  currentStartsAt?: string;
  onSelectDay: (date: string) => void;
}

// One week as day tiles. Tablet and up: seven across. Phone: a swipeable
// strip that runs off the right edge of the card (callers give the card
// 20px of padding, which the negative margin cancels).
export default function DayTiles({
  days,
  selectedDate,
  markedStarts = [],
  currentStartsAt,
  onSelectDay,
}: Props) {
  const stripRef = useRef<HTMLDivElement>(null);
  const firstDate = days[0]?.date ?? null;

  // Bring the selected day into view when the week changes. Sets scrollLeft
  // on the strip only, so the page itself never moves.
  useEffect(() => {
    const strip = stripRef.current;
    const tile = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !tile) return;
    const tileEnd = tile.offsetLeft + tile.offsetWidth;
    const isVisible = tile.offsetLeft >= strip.scrollLeft && tileEnd <= strip.scrollLeft + strip.clientWidth;
    if (!isVisible) strip.scrollLeft = tile.offsetLeft - tile.offsetWidth - 8;
  }, [firstDate, selectedDate]);

  return (
    <div
      ref={stripRef}
      role="group"
      aria-label="Days"
      className="relative -mr-5 flex snap-x gap-2 overflow-x-auto py-1 pr-5 scrollbar-none tablet:mr-0 tablet:grid tablet:grid-cols-7 tablet:overflow-visible tablet:pr-0"
    >
      {days.map((day) => {
        const kind = dayTileKind(day);
        const isDisabled = kind !== "open" && kind !== "full";
        const isSelected = day.date === selectedDate && !isDisabled;
        const marked = markedStarts.find((startsAt) => laDateOfIso(startsAt) === day.date);
        const current =
          currentStartsAt !== undefined && laDateOfIso(currentStartsAt) === day.date
            ? currentStartsAt
            : undefined;
        const label = [
          formatDateLong(day.date),
          dayTileLabel(day),
          ...(marked !== undefined ? [`picked ${formatLessonTime(marked)}`] : []),
          ...(current !== undefined ? [`lesson now at ${formatLessonTime(current)}`] : []),
        ].join(", ");
        const surface = isSelected
          ? "border-ink bg-ink text-background dark:border-accent dark:bg-accent dark:text-on-accent"
          : isDisabled
            ? `border-transparent text-text-secondary ${styles.stripes}`
            : `bg-card-raised-bg text-heading hover:bg-card-inset-bg ${
                marked !== undefined ? "border-accent" : "border-card-raised-border"
              }`;
        return (
          <button
            key={day.date}
            type="button"
            aria-pressed={isSelected}
            aria-label={label}
            disabled={isDisabled}
            onClick={() => onSelectDay(day.date)}
            className={`flex min-h-[76px] w-[72px] flex-none snap-start flex-col items-center justify-center gap-0.5 rounded-[14px] border px-1 py-2 transition-[background-color,border-color,transform] duration-150 active:scale-[0.97] disabled:active:scale-100 motion-reduce:transition-none motion-reduce:active:scale-100 tablet:w-auto ${surface}`}
          >
            <span
              className={`text-xs font-bold uppercase tracking-[0.06em] ${
                isSelected
                  ? "text-accent-on-section dark:text-on-accent"
                  : "text-text-secondary"
              }`}
            >
              {formatWeekdayShort(day.date)}
            </span>
            <span
              className={`font-heading text-xl font-semibold leading-none ${isDisabled ? "opacity-60" : ""}`}
            >
              {Number(day.date.slice(8))}
            </span>
            {marked !== undefined ? (
              <span
                className={`rounded-full bg-accent px-2 text-xs font-bold tabular-nums text-on-accent ${
                  isSelected ? "dark:bg-background dark:text-accent" : ""
                }`}
              >
                {formatShortTime(marked)}
              </span>
            ) : current !== undefined ? (
              <span
                className={`whitespace-nowrap rounded-full border border-dashed border-current px-1 text-[11px] font-bold tabular-nums ${
                  isSelected ? "text-accent-on-section dark:text-on-accent" : "text-accent"
                }`}
              >
                Now {formatShortTime(current)}
              </span>
            ) : (
              <span
                className={`whitespace-nowrap text-xs font-semibold ${
                  isSelected ? "opacity-80 dark:opacity-100" : isDisabled ? "" : "text-text-secondary"
                }`}
              >
                {dayTileLabel(day)}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
