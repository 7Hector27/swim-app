"use client";

import { useEffect, useState } from "react";

import { startsInLabel } from "./helpers";

interface Props {
  startsAt: string;
  durationMinutes: number;
  swimmerNames: string;
  poolName: string;
  city: string | null;
  directionsHref: string | null;
  // "Tomorrow" / "Fri" / etc. when the next lesson isn't today; null
  // when it is (the clock time alone implies "today"). Rendered inline
  // with the time.
  dayPrefix: string | null;
  // Server-provided "now" to drive the countdown on first paint.
  // Switched to a client Date.now() after mount so the label updates
  // each minute.
  nowIso: string;
}

function PaperAirplane() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3 11l18-8-8 18-2-8z"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function formatClockTime(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export default function NextLessonCard({
  startsAt,
  durationMinutes,
  swimmerNames,
  poolName,
  city,
  directionsHref,
  dayPrefix,
  nowIso,
}: Props) {
  const initialNowMs = Date.parse(nowIso);
  const [nowMs, setNowMs] = useState(initialNowMs);

  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const countdown = startsInLabel(startsAt, nowMs);
  const clockTime = formatClockTime(startsAt);
  const timeLine = dayPrefix === null ? clockTime : `${dayPrefix} at ${clockTime}`;
  const locationLine = city ? `${poolName} · ${city}` : poolName;

  return (
    <div
      className="rounded-card border p-5 tablet:min-w-[360px]"
      style={{
        background: "color-mix(in srgb, var(--color-accent-on-section) 14%, var(--color-section))",
        borderColor:
          "color-mix(in srgb, var(--color-accent-on-section) 45%, var(--color-section))",
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-extrabold uppercase tracking-[0.1em] text-accent-on-section">
          Next lesson
        </span>
        <span className="text-sm font-bold text-text-secondary-on-section">{countdown}</span>
      </div>
      <div className="mt-2 font-heading text-[1.75rem] leading-none tabular-nums text-text-on-section">
        {timeLine}
      </div>
      <p className="mt-1.5 text-sm text-text-secondary-on-section">
        {swimmerNames} · {durationMinutes} min
      </p>
      <p className="mt-1 text-sm text-text-secondary-on-section">{locationLine}</p>
      {directionsHref !== null && (
        <div className="mt-3.5">
          <a
            href={directionsHref}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Directions to ${poolName}`}
            className="inline-flex h-10 items-center gap-1.5 rounded-button bg-accent-on-section px-4 text-sm font-extrabold text-on-accent transition-opacity duration-150 hover:opacity-90"
          >
            <PaperAirplane />
            Directions
          </a>
        </div>
      )}
    </div>
  );
}
