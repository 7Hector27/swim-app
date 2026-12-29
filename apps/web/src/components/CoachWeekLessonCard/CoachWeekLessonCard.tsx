"use client";

import Link from "next/link";

import type { CoachScheduleLessonItem } from "@swim-app/shared";

interface Props {
  item: CoachScheduleLessonItem;
  // CSS px offset from the top of the time grid. Parent sets this from the
  // lesson's start minute so the tile lines up with the grid.
  topPx: number;
  // CSS px height. Parent sets this from durationMinutes so the tile spans
  // exactly the slot it occupies.
  heightPx: number;
}

// Tablet+ week-grid lesson tile. Flat block with a 3px left bar (accent for
// approved/completed/no_show, pending tokens for requests), a soft tint
// mixed into the card surface, and three truncated lines: swimmer name,
// time range, and — only when the lesson is 1 hour or longer — the pool.
// Dark mode reads cleanly because the tint is color-mix(accent, card),
// so both inputs swap with the theme.
//
// The whole tile is one link: the Link stretches to cover the card and the
// content is pointer-events-none so clicking the time range or pool still
// activates the lesson link.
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

  // Pool line shows only when the lesson is 1 hour or longer. Reading the
  // raw durationMinutes keeps the threshold stable if pixel scale changes.
  const showPoolLine = lesson.durationMinutes >= 60;

  const barStyle = isPending
    ? { borderLeft: "3px solid var(--color-pending-border)" }
    : { borderLeft: "3px solid var(--color-accent)" };
  const fillStyle = isPending
    ? {
        background:
          "color-mix(in srgb, var(--color-pending-border) 20%, var(--color-surface-raised))",
      }
    : {
        background:
          "color-mix(in srgb, var(--color-accent) 24%, var(--color-surface-raised))",
      };
  const timeToneClass = isPending ? "text-pending-text" : "text-accent";

  return (
    <article
      className={`absolute left-[2px] right-[2px] overflow-hidden rounded-[4px] ${isMuted ? "opacity-70" : ""}`}
      style={{ top: `${topPx}px`, height: `${heightPx}px`, ...fillStyle, ...barStyle }}
    >
      <Link
        href={`/coach/lessons/${lesson.id}`}
        aria-label={`${swimmerNames}, ${timeSpan} at ${locationName}. Open lesson.`}
        className="absolute inset-0 z-0 rounded-[4px] outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      />
      <div className="pointer-events-none relative z-[1] py-[5px] pl-[10px] pr-2">
        <div
          className={`truncate text-xs font-extrabold leading-tight ${isMuted ? "italic text-text-secondary line-through" : "text-heading"}`}
        >
          {swimmerNames}
        </div>
        <div
          className={`whitespace-nowrap text-[11px] font-bold tabular-nums leading-tight ${timeToneClass}`}
        >
          {timeSpan}
          {isPending && <span> · Request</span>}
        </div>
        {showPoolLine && (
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

// "4 to 4:45" when start and end share an AM/PM. Strips ":00" from round
// hours so the tile label stays compact enough to fit the narrow column.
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
    return `${stripRoundMinutes(startClean)} to ${stripRoundMinutes(endClean)}`;
  }
  return `${stripRoundMinutes(startClean)} ${startPeriod} to ${stripRoundMinutes(endClean)} ${endPeriod}`;
}

function trimPeriod(label: string): string {
  return label.replace(/\s?(AM|PM)$/i, "");
}

function stripRoundMinutes(label: string): string {
  return label.replace(/:00$/, "");
}
