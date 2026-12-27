"use client";

import { useEffect, useRef, useState } from "react";
import type { AvailableSlot, WeekDayAvailability } from "@swim-app/shared";

import {
  formatSlotTime,
  groupSlotsForDisplay,
  isSlotInSelection,
} from "./helpers";

type Slot = WeekDayAvailability["slots"][number];

interface Props {
  day: WeekDayAvailability;
  durationMinutes: 30 | 45 | 60;
  selectedStartsAt: string | null;
  bookingMinAdvanceHours: number | null;
  onSlotClick: (slot: { startsAt: string; state: string }) => void;
}

export default function BookTimeGrid({
  day,
  durationMinutes,
  selectedStartsAt,
  bookingMinAdvanceHours,
  onSlotClick,
}: Props) {
  // Crossfade the grid when the day flips. Keeping it to opacity on a
  // keyed container so the incoming grid fades in over a layout that's
  // identical in shape — no height jump.
  const [fadeKey, setFadeKey] = useState(day.date);
  const [visible, setVisible] = useState(true);
  const previousDateRef = useRef(day.date);

  useEffect(() => {
    if (previousDateRef.current === day.date) return;
    previousDateRef.current = day.date;
    setVisible(false);
    const raf = requestAnimationFrame(() => {
      setFadeKey(day.date);
      setVisible(true);
    });
    return () => cancelAnimationFrame(raf);
  }, [day.date]);

  if (day.poolClosure !== undefined) {
    return (
      <div className="py-6 text-center" data-testid="time-grid-pool-closed">
        <p className="text-base font-bold text-heading">Pool closed</p>
        {day.poolClosure.note !== null && (
          <p className="mt-1 text-sm text-text-secondary">{day.poolClosure.note}</p>
        )}
      </div>
    );
  }

  if (day.slots.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-text-secondary">
        No slots for this day.
      </p>
    );
  }

  const { afternoon, evening } = groupSlotsForDisplay(day.slots);
  const tooSoonLabel = buildTooSoonLabel(bookingMinAdvanceHours);

  return (
    <div
      key={fadeKey}
      className={
        "transition-opacity duration-[180ms] [transition-timing-function:var(--ease-out)] motion-reduce:transition-none" +
        (visible ? " opacity-100" : " opacity-0")
      }
      aria-live="polite"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-base font-bold text-heading">{formatDayHeadline(day.date)}</h2>
        <span className="text-xs text-text-secondary text-right">Times are start times</span>
      </div>

      {afternoon.length > 0 && (
        <SlotGroup
          label="Afternoon"
          slots={afternoon}
          durationMinutes={durationMinutes}
          selectedStartsAt={selectedStartsAt}
          tooSoonLabel={tooSoonLabel}
          onSlotClick={onSlotClick}
          className="mt-3.5"
        />
      )}
      {evening.length > 0 && (
        <SlotGroup
          label="Evening"
          slots={evening}
          durationMinutes={durationMinutes}
          selectedStartsAt={selectedStartsAt}
          tooSoonLabel={tooSoonLabel}
          onSlotClick={onSlotClick}
          className="mt-4"
        />
      )}
    </div>
  );
}

interface SlotGroupProps {
  label: string;
  slots: readonly AvailableSlot[];
  durationMinutes: 30 | 45 | 60;
  selectedStartsAt: string | null;
  tooSoonLabel: string;
  onSlotClick: (slot: { startsAt: string; state: string }) => void;
  className?: string;
}

function SlotGroup({
  label,
  slots,
  durationMinutes,
  selectedStartsAt,
  tooSoonLabel,
  onSlotClick,
  className,
}: SlotGroupProps) {
  return (
    <div className={className}>
      <p className="text-xs font-bold tracking-[0.08em] uppercase text-text-secondary">
        {label}
      </p>
      <div
        role="radiogroup"
        aria-label={`${label} times`}
        className="mt-2.5 grid grid-cols-3 tablet:grid-cols-4 gap-2"
      >
        {slots.map((slot) => (
          <SlotChip
            key={slot.startsAt}
            slot={slot as Slot}
            durationMinutes={durationMinutes}
            selectedStartsAt={selectedStartsAt}
            tooSoonLabel={tooSoonLabel}
            onSlotClick={onSlotClick}
          />
        ))}
      </div>
    </div>
  );
}

interface SlotChipProps {
  slot: Slot;
  durationMinutes: 30 | 45 | 60;
  selectedStartsAt: string | null;
  tooSoonLabel: string;
  onSlotClick: (slot: { startsAt: string; state: string }) => void;
}

function SlotChip({
  slot,
  durationMinutes,
  selectedStartsAt,
  tooSoonLabel,
  onSlotClick,
}: SlotChipProps) {
  const fullTime = formatSlotTime(slot.startsAt);
  const [timePart = fullTime, meridiem] = fullTime.split(" ");
  const selected =
    selectedStartsAt !== null &&
    isSlotInSelection(slot.startsAt, selectedStartsAt, durationMinutes);

  if (slot.state === "past" || slot.state === "unavailable" || slot.state === "not_open_yet") {
    const lineThrough = slot.state === "unavailable" ? "line-through " : "";
    return (
      <div
        className={
          "h-11 px-1.5 flex items-center justify-center rounded-button text-[15px] font-bold " +
          lineThrough +
          "bg-surface-soft text-text-secondary border border-border opacity-60"
        }
        style={{ fontVariantNumeric: "tabular-nums" }}
        aria-label={fullTime}
        aria-disabled="true"
        data-slot-state={slot.state}
        {...(slot.state === "not_open_yet" && {
          "data-not-open-yet": "true",
          title: "Not open yet",
        })}
      >
        <SlotTimeLabel timePart={timePart} meridiem={meridiem} meridiemClassName="text-text-secondary/70" />
      </div>
    );
  }

  const isSelectedChip = selected && slot.state !== "too_soon";

  return (
    <button
      type="button"
      aria-pressed={isSelectedChip}
      aria-label={
        slot.state === "too_soon"
          ? `${fullTime} \u2014 ${tooSoonLabel}`
          : fullTime
      }
      onClick={() => onSlotClick(slot)}
      data-slot-state={slot.state}
      className={
        "h-11 px-1.5 flex items-center justify-center rounded-button text-[15px] font-bold border" +
        " transition-[background-color,color,border-color,transform] duration-[160ms]" +
        " [transition-timing-function:var(--ease-out)]" +
        " motion-reduce:transition-none active:scale-[0.97] motion-reduce:transform-none" +
        " hover:border-[color-mix(in_srgb,var(--color-accent)_30%,transparent)]" +
        (slot.state === "too_soon"
          ? " cursor-not-allowed"
          : " cursor-pointer") +
        (isSelectedChip
          ? " bg-heading text-background border-heading"
          : slot.state === "too_soon"
            ? " bg-surface-soft text-text-secondary border-border line-through opacity-70"
            : " bg-surface-soft text-heading border-border")
      }
      style={{ fontVariantNumeric: "tabular-nums" }}
    >
      <SlotTimeLabel
        timePart={timePart}
        meridiem={meridiem}
        meridiemClassName={isSelectedChip ? "text-background/70" : "text-text-secondary"}
      />
    </button>
  );
}

function SlotTimeLabel({
  timePart,
  meridiem,
  meridiemClassName,
}: {
  timePart: string;
  meridiem: string | undefined;
  meridiemClassName: string;
}) {
  return (
    <span className="whitespace-nowrap">
      {timePart}
      {meridiem !== undefined && (
        <>
          {" "}
          <span className={`text-[12px] font-semibold ${meridiemClassName}`}>{meridiem}</span>
        </>
      )}
    </span>
  );
}

function formatDayHeadline(dateStr: string): string {
  const date = new Date(`${dateStr}T12:00:00`);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(date);
}

function buildTooSoonLabel(bookingMinAdvanceHours: number | null): string {
  if (bookingMinAdvanceHours === null) return "Too close to the lesson";
  const unit = bookingMinAdvanceHours === 1 ? "hour" : "hours";
  return `Less than ${bookingMinAdvanceHours} ${unit} away`;
}
