"use client";

import { useEffect, useRef } from "react";

import type { WeekDayAvailability } from "@swim-app/shared";

// Week-row of day tiles for the reschedule calendar card (mocks:
// docs/mocks/lessons/reschedule/reschedule-desktop-light.html, line 11).
// Four states:
//   - closed:   muted fill, "Closed" sub, no pointer events
//   - open:     card background, accent border, "N open" in accent
//   - current:  dashed accent border, "Current" in accent (the lesson
//               being rescheduled — still clickable so the parent can
//               keep the same day and pick a different time)
//   - selected: filled heading-ink background, white text
// Today picks up an "aria-current=date" marker, independent of the
// visible state above.

interface Props {
  days: WeekDayAvailability[];
  selectedDate: string;
  todayStr: string;
  currentLessonDate: string;
  onDaySelect: (date: string) => void;
}

const DOW_ABBRS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function getDowAbbr(dateStr: string): string {
  const dow = new Date(`${dateStr}T12:00:00`).getDay();
  return DOW_ABBRS[dow] ?? "";
}

function getDayNumber(dateStr: string): number {
  return new Date(`${dateStr}T12:00:00`).getDate();
}

function isUnavailable(day: WeekDayAvailability): boolean {
  if (day.poolClosure !== undefined) return true;
  if (
    day.dayState === "past" ||
    day.dayState === "closed" ||
    day.dayState === "not_open_yet"
  ) {
    return true;
  }
  return day.openCount === 0;
}

function subLabel(day: WeekDayAvailability): string {
  if (day.poolClosure !== undefined) return "Pool closed";
  if (day.dayState === "past") return "Past";
  if (day.dayState === "closed") return "Closed";
  if (day.dayState === "not_open_yet") return "Not open";
  if (day.openCount === 0) return "Full";
  return `${day.openCount} open`;
}

export default function RescheduleDayStrip({
  days,
  selectedDate,
  todayStr,
  currentLessonDate,
  onDaySelect,
}: Props) {
  const stripRef = useRef<HTMLDivElement>(null);

  // On a phone the week is wider than the card, so bring the chosen day into view.
  useEffect(() => {
    const strip = stripRef.current;
    const chosen = strip?.querySelector<HTMLElement>('[data-selected="true"]');
    if (!strip || !chosen) return;
    strip.scrollLeft = chosen.offsetLeft - (strip.clientWidth - chosen.clientWidth) / 2;
  }, [selectedDate, days]);

  return (
    <div
      ref={stripRef}
      role="group"
      aria-label="Day"
      className="relative -m-1 flex gap-2 overflow-x-auto p-1 scrollbar-none tablet:grid tablet:grid-cols-7"
    >
      {days.map((day) => {
        const isSelected = day.date === selectedDate;
        const isCurrent = day.date === currentLessonDate;
        const isToday = day.date === todayStr;
        const unavailable = isUnavailable(day);

        // Priority order for visual state: selected > current > open > closed.
        // Container carries the safe-fallback text token so the
        // darkSectionContrast guard is happy; each inner span declares
        // its own color so light mode doesn't render white-on-white.
        let stateClass: string;
        let dowClass: string;
        let numberClass: string;
        let subClass: string;
        if (isSelected) {
          stateClass = "bg-heading text-background border border-heading";
          dowClass = "text-background";
          numberClass = "text-background";
          subClass = "text-background";
        } else if (isCurrent) {
          stateClass =
            "bg-surface-raised text-text border-2 border-dashed border-accent";
          dowClass = "text-heading";
          numberClass = "text-heading";
          subClass = "text-accent font-extrabold";
        } else if (unavailable) {
          stateClass =
            "bg-surface-soft text-text-secondary border border-transparent";
          dowClass = "text-text-secondary";
          numberClass = "text-text-secondary";
          subClass = "text-text-secondary";
        } else {
          stateClass =
            "bg-surface-raised text-text border border-border hover:border-accent/60";
          dowClass = "text-heading";
          numberClass = "text-heading";
          subClass = "text-accent font-bold";
        }

        const disabled = unavailable && !isCurrent;

        return (
          <button
            key={day.date}
            type="button"
            data-date={day.date}
            data-selected={isSelected ? "true" : undefined}
            data-current={isCurrent ? "true" : undefined}
            onClick={() => (disabled ? undefined : onDaySelect(day.date))}
            disabled={disabled}
            aria-pressed={isSelected}
            aria-current={isToday ? "date" : undefined}
            className={`relative min-h-[76px] w-[68px] flex-none tablet:w-auto flex flex-col items-center justify-center gap-0.5 rounded-[14px] px-1 py-2 text-sm font-bold transition-colors duration-150 motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed ${stateClass}`}
          >
            <span className={`text-[13px] font-bold ${dowClass}`}>
              {getDowAbbr(day.date)}
            </span>
            <span
              className={`font-heading font-bold text-[22px] leading-[1.15] ${numberClass}`}
            >
              {getDayNumber(day.date)}
            </span>
            <span className={`text-[12px] ${subClass}`}>
              {isCurrent ? "Current" : subLabel(day)}
            </span>
          </button>
        );
      })}
    </div>
  );
}
