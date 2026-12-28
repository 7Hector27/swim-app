"use client";

import type { WeekDayAvailability } from "@swim-app/shared";

import { getSlotHHMM, isSlotInSelection } from "@/content/BookCalendarContent/helpers";

// Grouped time-pill grid (AFTERNOON / EVENING) for the reschedule
// calendar card. Mocks: docs/mocks/lessons/reschedule/reschedule-phone-
// light.html, reschedule-desktop-light.html — phone is 3-up, desktop is
// 4-up.
//
// Slot states translate to visual states like this:
//   - available / too_soon: soft fill, heading ink. Picks the slot.
//     (too_soon still renders enabled so the parent can tap it and see
//     the "too soon" response from the server; same as the booking flow.)
//   - unavailable (taken by another lesson): dashed border, strikethrough,
//     disabled. Rendered with role=radio aria-disabled so it stays part of
//     the group but can't be focused as a choice.
//   - past / not_open_yet: muted, disabled, same shape as taken.
//   - the slot that overlaps the current lesson: dashed accent border,
//     "Current" tag. Rendered as role=radio but inert (aria-disabled);
//     tapping doesn't change the selection — the parent is already on
//     that time.

interface Props {
  day: WeekDayAvailability | null;
  durationMinutes: 30 | 45 | 60;
  selectedStartsAt: string | null;
  // Current lesson start HHMM — used to mark the overlapping slot on
  // the current lesson day. Null means the lesson is not on this day,
  // so no slot gets the "Current" treatment.
  currentLessonStartHHMM: string | null;
  currentLessonDurationMinutes: number;
  onSlotClick: (slot: { startsAt: string; state: string }) => void;
}

interface Slot {
  startsAt: string;
  state: string;
}

function toMinutes(hhmm: string): number {
  const [hour, minute] = hhmm.split(":").map(Number);
  return (hour ?? 0) * 60 + (minute ?? 0);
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
  currentLessonStartHHMM,
  currentLessonDurationMinutes,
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

  const isCurrentOverlap = (hhmm: string): boolean => {
    if (currentLessonStartHHMM === null) return false;
    const slotMin = toMinutes(hhmm);
    const startMin = toMinutes(currentLessonStartHHMM);
    return (
      slotMin >= startMin && slotMin < startMin + currentLessonDurationMinutes
    );
  };

  return (
    <div
      role="radiogroup"
      aria-label="Open times"
      className="flex flex-col gap-3"
    >
      {afternoon.length > 0 && (
        <TimeGroup
          heading="AFTERNOON"
          slots={afternoon}
          durationMinutes={durationMinutes}
          selectedStartsAt={selectedStartsAt}
          isCurrentOverlap={isCurrentOverlap}
          onSlotClick={onSlotClick}
        />
      )}
      {evening.length > 0 && (
        <TimeGroup
          heading="EVENING"
          slots={evening}
          durationMinutes={durationMinutes}
          selectedStartsAt={selectedStartsAt}
          isCurrentOverlap={isCurrentOverlap}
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
  isCurrentOverlap: (hhmm: string) => boolean;
  onSlotClick: (slot: { startsAt: string; state: string }) => void;
}

function TimeGroup({
  heading,
  slots,
  durationMinutes,
  selectedStartsAt,
  isCurrentOverlap,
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
            isCurrent={isCurrentOverlap(getSlotHHMM(slot.startsAt))}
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
  onSlotClick: (slot: { startsAt: string; state: string }) => void;
}

function SlotPill({
  slot,
  durationMinutes,
  selectedStartsAt,
  isCurrent,
  onSlotClick,
}: PillProps) {
  const { time, suffix } = formatPillLabel(slot.startsAt);
  const isPicked =
    selectedStartsAt !== null &&
    isSlotInSelection(slot.startsAt, selectedStartsAt, durationMinutes);
  const isTaken =
    slot.state === "unavailable" ||
    slot.state === "past" ||
    slot.state === "not_open_yet" ||
    slot.state === "too_soon";

  // The overlap tile for the current lesson gets its own look and is
  // inert (role=radio aria-disabled). Priority over "taken" because a
  // taken-looking slot that's actually "your current time" would mislead.
  if (isCurrent) {
    return (
      <span
        role="radio"
        aria-checked={false}
        aria-disabled="true"
        data-testid="reschedule-slot-current"
        className="flex items-center justify-center gap-1 h-12 rounded-full text-sm font-bold text-accent border-2 border-dashed border-accent"
      >
        <span className="text-[13px] tracking-wide">Current</span>
      </span>
    );
  }

  if (isTaken) {
    return (
      <span
        role="radio"
        aria-checked={false}
        aria-disabled="true"
        data-testid="reschedule-slot-taken"
        className="flex items-center justify-center gap-1 h-12 rounded-full text-base font-bold text-text-secondary line-through border border-dashed border-border"
      >
        {time}
        <span className="text-xs font-bold opacity-75">{suffix}</span>
      </span>
    );
  }

  if (isPicked) {
    return (
      <button
        type="button"
        role="radio"
        aria-checked={true}
        data-testid="reschedule-slot-picked"
        onClick={() => onSlotClick(slot)}
        className="flex items-center justify-center gap-1 h-12 rounded-full text-base font-bold bg-heading text-text-on-section focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background transition-transform active:scale-[0.97] motion-reduce:transform-none"
      >
        {time}
        <span className="text-xs font-bold opacity-80">{suffix}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      role="radio"
      aria-checked={false}
      data-testid="reschedule-slot-open"
      onClick={() => onSlotClick(slot)}
      className="flex items-center justify-center gap-1 h-12 rounded-full text-base font-bold bg-surface-soft text-heading hover:bg-accent/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background transition-colors active:scale-[0.97] motion-reduce:transform-none"
    >
      {time}
      <span className="text-xs font-bold opacity-75">{suffix}</span>
    </button>
  );
}
