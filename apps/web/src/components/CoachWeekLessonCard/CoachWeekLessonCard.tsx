"use client";

import Link from "next/link";

import type { CoachScheduleLessonItem } from "@swim-app/shared";

interface Props {
  item: CoachScheduleLessonItem;
  // CSS px offset from the top of the time grid; set by the parent so the
  // card lines up with its start time. Top of column = 0.
  topPx: number;
  // Rendered height in CSS px. The parent sizes from durationMinutes so the
  // card visually spans the exact block.
  heightPx: number;
}

// Compact lesson card for the tablet+ week-view time grid. The grid places
// each card absolutely (top + height set from startsAt + durationMinutes),
// so the card itself is a thin tile that fills the given slot. Pending
// bookings swap the fill for a dashed amber frame; canceled/declined rows
// fade back without any border accent.
//
// The whole card is one link via a stretched overlay so the entire slot
// is tappable through to the lesson detail page.
export default function CoachWeekLessonCard({ item, topPx, heightPx }: Props) {
  const { lesson, locationName } = item;

  const timeSpan = formatTimeSpan(lesson.startsAt, lesson.durationMinutes);
  const isAnonymized = lesson.anonymizedAt != null;
  const swimmerNames = isAnonymized
    ? "Deleted family"
    : lesson.swimmers.map((swimmer) => swimmer.firstName).join(" & ") ||
      "No swimmers";

  const isPending = lesson.status === "pending" && !isAnonymized;
  const isCanceled = lesson.status === "canceled" || lesson.status === "declined";
  const isMuted = isCanceled || isAnonymized;

  const frameClass = isPending
    ? "border-[1.5px] border-dashed border-pending-border bg-pending-soft shadow-[inset_3px_0_0_var(--color-pending-border)]"
    : isMuted
      ? "border border-border bg-surface-raised opacity-70"
      : "border border-border bg-surface-raised shadow-[inset_3px_0_0_var(--color-accent)]";

  const timeToneClass = isPending ? "text-pending-text" : "text-accent";

  return (
    <article
      className={`absolute left-1 right-1 overflow-hidden rounded-card ${frameClass}`}
      style={{ top: `${topPx}px`, height: `${heightPx}px` }}
    >
      <Link
        href={`/coach/lessons/${lesson.id}`}
        aria-label={`${swimmerNames}, ${timeSpan} at ${locationName}. Open lesson.`}
        className="absolute inset-0 z-0 rounded-card outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      />
      <div className="pointer-events-none relative z-[1] px-2 py-1.5">
        <div className={`text-[11px] font-extrabold tabular-nums leading-tight ${timeToneClass}`}>
          {timeSpan}
          {isPending && <span> · Request</span>}
        </div>
        <div className={`truncate text-xs font-extrabold leading-tight ${isMuted ? "italic text-text-secondary line-through" : "text-heading"}`}>
          {swimmerNames}
        </div>
        {heightPx >= 56 && (
          <div className="truncate text-[11px] leading-tight text-text-secondary">
            {locationName}
          </div>
        )}
      </div>
    </article>
  );
}

const LA_TIMEZONE = "America/Los_Angeles";
const TIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: LA_TIMEZONE,
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

// "2:30 to 3 PM" when start and end share an AM/PM; falls back to showing
// both suffixes when they cross noon/midnight. Strips the ":00" off round
// hours so the label matches the mock.
function formatTimeSpan(startIso: string, durationMinutes: number): string {
  const start = new Date(startIso);
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  const startLabel = TIME_FORMATTER.format(start);
  const endLabel = TIME_FORMATTER.format(end);
  const startPeriod = startLabel.slice(-2);
  const endPeriod = endLabel.slice(-2);
  const startClean = trimPeriod(startLabel);
  const endClean = trimPeriod(endLabel);
  if (startPeriod === endPeriod) {
    return `${stripRoundMinutes(startClean)} to ${stripRoundMinutes(endClean)} ${endPeriod}`;
  }
  return `${stripRoundMinutes(startClean)} ${startPeriod} to ${stripRoundMinutes(endClean)} ${endPeriod}`;
}

function trimPeriod(label: string): string {
  return label.replace(/\s?(AM|PM)$/i, "");
}

function stripRoundMinutes(label: string): string {
  return label.replace(/:00$/, "");
}
