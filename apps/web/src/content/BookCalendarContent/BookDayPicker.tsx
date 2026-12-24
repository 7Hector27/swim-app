"use client";

import { useEffect, useRef } from "react";
import type { WeekDayAvailability } from "@swim-app/shared";

interface Props {
  days: readonly WeekDayAvailability[];
  selectedDate: string | null;
  todayStr: string;
  onDaySelect: (date: string) => void;
}

const DOW_ABBRS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function BookDayPicker({
  days,
  selectedDate,
  todayStr,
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
    card?.scrollIntoView({
      behavior: isFirst ? "auto" : "smooth",
      inline: "center",
      block: "nearest",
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
      role="radiogroup"
      aria-label="Day"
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
          selected={day.date === selectedDate}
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
  selected: boolean;
  isToday: boolean;
  onClick: () => void;
}

function DayCard({ day, selected, isToday, onClick }: DayCardProps) {
  const unavailable = isUnavailable(day);
  const dow = isToday ? "Today" : getDowAbbr(day.date);
  const dayNum = getDayNumber(day.date);
  const status = openLabel(day);

  // State vocabulary per v2 mock:
  //   selected  → ink fill, inverse text, dimmed sub (via opacity)
  //   open      → raised card + soft-blue outline, blue count
  //   closed/full/past/not_open_yet → soft surface, dim text, no border
  let cardClass: string;
  let numberColor = "text-heading";
  let statusColor = "text-text-secondary";
  if (selected) {
    cardClass =
      "bg-heading text-background border-[1.5px] border-heading";
    numberColor = "text-background";
    statusColor = "text-background/70";
  } else if (unavailable) {
    cardClass =
      "bg-surface-soft text-text-secondary border-[1.5px] border-transparent";
    numberColor = "text-text-secondary";
    statusColor = "text-text-secondary/70";
  } else {
    cardClass =
      "bg-surface-raised text-heading border-[1.5px] " +
      "border-[color-mix(in_srgb,var(--color-accent)_30%,transparent)]";
    statusColor = "text-accent";
  }

  const todayRing = isToday && !selected ? " ring-1 ring-heading/40 ring-offset-0" : "";

  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-disabled={unavailable}
      disabled={unavailable}
      data-date={day.date}
      onClick={onClick}
      className={
        "relative flex-none w-[68px] h-[84px] tablet:w-auto tablet:min-w-0 snap-center" +
        " flex flex-col items-center justify-center gap-0.5 rounded-[16px]" +
        " transition-[background-color,border-color,color,transform] duration-[160ms]" +
        " [transition-timing-function:var(--ease-out)]" +
        " motion-reduce:transition-none active:scale-[0.97] motion-reduce:transform-none" +
        " disabled:cursor-default" +
        ` ${cardClass}${todayRing}`
      }
    >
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
