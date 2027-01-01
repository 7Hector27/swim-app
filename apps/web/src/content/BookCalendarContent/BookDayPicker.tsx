"use client";

import { useEffect, useRef } from "react";
import type { WeekDayAvailability } from "@swim-app/shared";

type Mode = "single" | "multi";

interface Props {
  days: readonly WeekDayAvailability[];
  selectedDate: string | null;
  todayStr: string;
  // Multi mode adds a second visual state per card: "picked" (date has a
  // confirmed pick in multiplePicks). The day card becomes a checkbox
  // with a check badge; the day whose time grid is currently open uses
  // the ink fill.
  mode?: Mode;
  pickedDates?: ReadonlySet<string>;
  onDaySelect: (date: string) => void;
}

const DOW_ABBRS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function BookDayPicker({
  days,
  selectedDate,
  todayStr,
  mode = "single",
  pickedDates,
  onDaySelect,
}: Props) {
  const stripRef = useRef<HTMLDivElement>(null);
  const firstMountRef = useRef(true);

  useEffect(() => {
    if (selectedDate === null) return;
    const node = stripRef.current;
    if (node === null) return;
    const card = node.querySelector<HTMLElement>(`[data-date="${selectedDate}"]`);
    const isFirst = firstMountRef.current;
    firstMountRef.current = false;
    if (!card) return;
    // Moves only the strip, sideways. scrollIntoView would also scroll the
    // page down to the strip each time the page opens.
    const stripBox = node.getBoundingClientRect();
    const cardBox = card.getBoundingClientRect();
    const fromCenter = cardBox.left + cardBox.width / 2 - (stripBox.left + stripBox.width / 2);
    node.scrollTo?.({
      left: node.scrollLeft + fromCenter,
      behavior: isFirst ? "auto" : "smooth",
    });
  }, [selectedDate]);

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const selectableDays = days.filter((day) => !isUnavailable(day));
    if (selectableDays.length === 0) return;
    const currentIndex = selectableDays.findIndex((day) => day.date === selectedDate);
    const delta = event.key === "ArrowRight" ? 1 : -1;
    const nextIndex =
      currentIndex === -1
        ? delta > 0
          ? 0
          : selectableDays.length - 1
        : (currentIndex + delta + selectableDays.length) % selectableDays.length;
    const next = selectableDays[nextIndex];
    if (next !== undefined) onDaySelect(next.date);
  }

  return (
    <div
      ref={stripRef}
      role="group"
      aria-label={mode === "multi" ? "Days to book" : "Day"}
      onKeyDown={handleKeyDown}
      className={
        // Phone: horizontal swipe. Tablet/desktop: 7-col grid, equal width.
        "flex gap-2 overflow-x-auto scroll-smooth scrollbar-none snap-x snap-mandatory" +
        " tablet:grid tablet:grid-cols-7 tablet:gap-2 tablet:overflow-visible tablet:snap-none" +
        " pb-1 -mb-1"
      }
    >
      {days.map((day) => (
        <DayCard
          key={day.date}
          day={day}
          mode={mode}
          selected={day.date === selectedDate}
          picked={pickedDates?.has(day.date) ?? false}
          isToday={day.date === todayStr}
          onClick={() => {
            if (isUnavailable(day)) return;
            onDaySelect(day.date);
          }}
        />
      ))}
    </div>
  );
}

interface DayCardProps {
  day: WeekDayAvailability;
  mode: Mode;
  selected: boolean;
  picked: boolean;
  isToday: boolean;
  onClick: () => void;
}

function DayCard({ day, mode, selected, picked, isToday, onClick }: DayCardProps) {
  const unavailable = isUnavailable(day);
  const dow = isToday ? "Today" : getDowAbbr(day.date);
  const dayNum = getDayNumber(day.date);
  const status = openLabel(day);

  // State vocabulary per v2 mock:
  //   single  selected  → ink fill, inverse text, dim sub
  //   multi   current   → ink fill, inverse text (focused for time pick)
  //   multi   picked    → accent-soft bg + ink border + check badge
  //   open              → raised card + soft-blue outline, blue count
  //   closed/full/past  → soft surface, dim text, no border
  let cardClass: string;
  let numberColor = "text-heading";
  let statusColor = "text-text-secondary";
  if (selected) {
    cardClass = "bg-heading text-background border-[1.5px] border-heading";
    numberColor = "text-background";
    statusColor = "text-background/70";
  } else if (mode === "multi" && picked) {
    cardClass =
      "bg-surface-soft text-heading border-[1.5px] border-heading";
    statusColor = "text-heading";
  } else if (unavailable) {
    cardClass =
      "bg-surface-soft text-text-secondary border-[1.5px] border-transparent";
    numberColor = "text-text-secondary";
    statusColor = "text-text-secondary/70";
  } else {
    cardClass =
      "bg-surface-raised text-heading border-[1.5px] " +
      "border-[color-mix(in_srgb,var(--color-accent)_30%,transparent)] hover:bg-surface-soft";
    statusColor = "text-accent";
  }

  const todayRing = isToday && !selected ? " ring-1 ring-heading/40 ring-offset-0" : "";

  const ariaProps =
    mode === "multi"
      ? ({ role: "checkbox", "aria-checked": picked } as const)
      : ({ "aria-pressed": selected } as const);

  return (
    <button
      type="button"
      {...ariaProps}
      aria-disabled={unavailable}
      disabled={unavailable}
      data-date={day.date}
      onClick={onClick}
      className={
        "relative flex-none w-[68px] h-[84px] tablet:w-auto tablet:min-w-0 snap-center" +
        " flex flex-col items-center justify-center gap-0.5 rounded-[16px] cursor-pointer" +
        " transition-[background-color,border-color,color,transform] duration-[160ms]" +
        " [transition-timing-function:var(--ease-out)]" +
        " motion-reduce:transition-none active:scale-[0.97] motion-reduce:transform-none" +
        " disabled:cursor-not-allowed" +
        ` ${cardClass}${todayRing}`
      }
    >
      {mode === "multi" && picked && (
        <span
          aria-hidden="true"
          className={
            "absolute top-1/2 right-1 -translate-y-1/2 w-4 h-4 rounded-full inline-flex items-center justify-center" +
            (selected ? " bg-background text-heading" : " bg-heading text-background")
          }
        >
          <svg
            width="10"
            height="10"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
      )}
      <span className="text-xs font-bold">{dow}</span>
      <span
        className={`font-heading text-[24px] leading-[1.15] ${numberColor}`}
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {dayNum}
      </span>
      <span className={`text-xs font-bold ${statusColor}`}>{status}</span>
    </button>
  );
}

function getDowAbbr(dateStr: string): string {
  const dow = new Date(`${dateStr}T12:00:00`).getDay();
  return DOW_ABBRS[dow] ?? "";
}

function getDayNumber(dateStr: string): number {
  return new Date(`${dateStr}T12:00:00`).getDate();
}

function openLabel(day: WeekDayAvailability): string {
  if (day.poolClosure !== undefined) return "Pool closed";
  if (day.dayState === "past") return "Past";
  if (day.dayState === "closed") return "Closed";
  if (day.dayState === "not_open_yet") return "Not open";
  if (day.openCount === 0) return "Full";
  return `${day.openCount} open`;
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
