"use client";

import type { WeekDayAvailability } from "@swim-app/shared";

import { getSlotHHMM, isSlotInSelection } from "@/content/BookCalendarContent/helpers";
import { handleRadioGroupKeyDown } from "@/content/BookCalendarContent/radioGroupKeys";

// Grouped time-pill grid (AFTERNOON / EVENING) for the reschedule
// calendar card. Mocks: docs/mocks/lessons/reschedule/reschedule-phone-
// light.html, reschedule-desktop-light.html — phone is 3-up, desktop is
// 4-up.
//
// - available: soft fill. Picks the slot.
// - unavailable, past, too soon, not open yet: dashed, struck through, disabled.
// - the lesson's own start time: dashed accent border and a "Current" tag. It can
//   be picked only when the pool or length changed. Otherwise nothing would change.

interface Props {
  day: WeekDayAvailability | null;
  durationMinutes: 30 | 45 | 60;
  selectedStartsAt: string | null;
  currentStartsAt: string;
  canKeepCurrentStart: boolean;
  onSlotClick: (slot: { startsAt: string; state: string }) => void;
}

interface Slot {
  startsAt: string;
  state: string;
}

function isSameInstant(left: string, right: string): boolean {
  return new Date(left).getTime() === new Date(right).getTime();
}

function formatPillLabel(startsAt: string): { time: string; suffix: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(new Date(startsAt));
  const hour = parts.find((part) => part.type === "hour")?.value ?? "";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "";
  const suffix = parts.find((part) => part.type === "dayPeriod")?.value ?? "";
  return { time: `${hour}:${minute}`, suffix };
}

export default function RescheduleTimeGroups({
  day,
  durationMinutes,
  selectedStartsAt,
  currentStartsAt,
  canKeepCurrentStart,
  onSlotClick,
}: Props) {
  if (day === null || day.slots.length === 0) {
    return (
      <p className="text-sm text-text-secondary py-6 text-center">
        No times for this day.
      </p>
    );
  }

  const afternoon: Slot[] = [];
  const evening: Slot[] = [];
  for (const slot of day.slots) {
    const hour = Number(getSlotHHMM(slot.startsAt).slice(0, 2));
    if (hour < 18) afternoon.push(slot);
    else evening.push(slot);
  }

  const isCurrentStart = (startsAt: string) => isSameInstant(startsAt, currentStartsAt);
  const isSelectable = (slot: Slot) =>
    slot.state === "available" && (canKeepCurrentStart || !isCurrentStart(slot.startsAt));
  // One Tab stop for the whole group: the chosen time, or the first open one.
  const tabStop =
    day.slots.find(
      (slot) => selectedStartsAt !== null && isSameInstant(slot.startsAt, selectedStartsAt),
    ) ?? day.slots.find(isSelectable);

  return (
    <div
      role="radiogroup"
      aria-label="Open times"
      onKeyDown={handleRadioGroupKeyDown}
      className="flex flex-col gap-3"
    >
      {afternoon.length > 0 && (
        <TimeGroup
          heading="AFTERNOON"
          slots={afternoon}
          durationMinutes={durationMinutes}
          selectedStartsAt={selectedStartsAt}
          isCurrentStart={isCurrentStart}
          isSelectable={isSelectable}
          tabStopStartsAt={tabStop?.startsAt ?? null}
          onSlotClick={onSlotClick}
        />
      )}
      {evening.length > 0 && (
        <TimeGroup
          heading="EVENING"
          slots={evening}
          durationMinutes={durationMinutes}
          selectedStartsAt={selectedStartsAt}
          isCurrentStart={isCurrentStart}
          isSelectable={isSelectable}
          tabStopStartsAt={tabStop?.startsAt ?? null}
          onSlotClick={onSlotClick}
        />
      )}
    </div>
  );
}

interface GroupProps {
  heading: string;
  slots: Slot[];
  durationMinutes: 30 | 45 | 60;
  selectedStartsAt: string | null;
  isCurrentStart: (startsAt: string) => boolean;
  isSelectable: (slot: Slot) => boolean;
  tabStopStartsAt: string | null;
  onSlotClick: (slot: { startsAt: string; state: string }) => void;
}

function TimeGroup({
  heading,
  slots,
  durationMinutes,
  selectedStartsAt,
  isCurrentStart,
  isSelectable,
  tabStopStartsAt,
  onSlotClick,
}: GroupProps) {
  return (
    <div className="flex flex-col gap-2">
      <div className="text-xs font-extrabold tracking-[0.08em] text-text-secondary">
        {heading}
      </div>
      <div className="grid grid-cols-3 tablet:grid-cols-4 gap-2">
        {slots.map((slot) => (
          <SlotPill
            key={slot.startsAt}
            slot={slot}
            durationMinutes={durationMinutes}
            selectedStartsAt={selectedStartsAt}
            isCurrent={isCurrentStart(slot.startsAt)}
            isSelectable={isSelectable(slot)}
            isTabStop={slot.startsAt === tabStopStartsAt}
            onSlotClick={onSlotClick}
          />
        ))}
      </div>
    </div>
  );
}

interface PillProps {
  slot: Slot;
  durationMinutes: 30 | 45 | 60;
  selectedStartsAt: string | null;
  isCurrent: boolean;
  isSelectable: boolean;
  isTabStop: boolean;
  onSlotClick: (slot: { startsAt: string; state: string }) => void;
}

const PILL_BASE =
  "flex items-center justify-center gap-1 h-12 rounded-full text-base font-bold transition-[color,background-color,transform] motion-reduce:transform-none";
const PILL_ACTIVE =
  "focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[0.97]";

function SlotPill({
  slot,
  durationMinutes,
  selectedStartsAt,
  isCurrent,
  isSelectable,
  isTabStop,
  onSlotClick,
}: PillProps) {
  const { time, suffix } = formatPillLabel(slot.startsAt);
  const isChosen = selectedStartsAt !== null && isSameInstant(slot.startsAt, selectedStartsAt);
  // A 60 minute lesson fills four tiles. All four are highlighted, one is checked.
  const isCovered =
    selectedStartsAt !== null &&
    isSlotInSelection(slot.startsAt, selectedStartsAt, durationMinutes);

  let look: string;
  let testId: string;
  if (isCovered) {
    look = "bg-heading text-background";
    testId = "reschedule-slot-picked";
  } else if (isCurrent) {
    look = "text-accent border-2 border-dashed border-accent";
    testId = "reschedule-slot-current";
  } else if (isSelectable) {
    look = "bg-surface-soft text-heading hover:bg-accent/10";
    testId = "reschedule-slot-open";
  } else {
    look = "text-text-secondary line-through border border-dashed border-border";
    testId = "reschedule-slot-taken";
  }

  return (
    <button
      type="button"
      role="radio"
      aria-checked={isChosen}
      aria-disabled={!isSelectable}
      disabled={!isSelectable}
      tabIndex={isTabStop ? 0 : -1}
      data-testid={testId}
      onClick={() => onSlotClick(slot)}
      className={`${PILL_BASE} ${look} ${isSelectable ? PILL_ACTIVE : "cursor-not-allowed"} ${isCurrent ? "flex-col gap-0 leading-tight" : ""}`}
    >
      <span>
        {time} <span className="text-xs">{suffix}</span>
      </span>
      {isCurrent && <span className="text-xs">Current</span>}
    </button>
  );
}
