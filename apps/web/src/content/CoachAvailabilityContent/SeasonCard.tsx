"use client";

import type { SeasonWithIsCurrent } from "@swim-app/shared";

import {
  formatDayGroupShort,
  formatHourRange,
  formatMonthDay,
  formatTeachesDaysLiteral,
} from "./availabilityFormat";
import styles from "./CoachAvailabilityContent.module.css";

type Status = "current" | "upcoming" | "ended";

interface Props {
  season: SeasonWithIsCurrent;
  status: Status;
  onEdit: () => void;
}

const WEEKDAY_SET = new Set([1, 2, 3, 4, 5]);
const WEEKEND_SET = new Set([6, 7]);

export default function SeasonCard({ season, status, onEdit }: Props) {
  const weekdayDays = season.teachesDays.filter((day) => WEEKDAY_SET.has(day));
  const weekendDays = season.teachesDays.filter((day) => WEEKEND_SET.has(day));

  const weekdayLine =
    weekdayDays.length > 0 && season.weekdayStartTime && season.weekdayEndTime
      ? {
          label: formatDayGroupShort(weekdayDays),
          value: formatHourRange(season.weekdayStartTime, season.weekdayEndTime),
        }
      : null;
  const weekendLine =
    weekendDays.length > 0 && season.weekendStartTime && season.weekendEndTime
      ? {
          label: formatDayGroupShort(weekendDays),
          value: formatHourRange(season.weekendStartTime, season.weekendEndTime),
        }
      : null;

  return (
    <button
      type="button"
      onClick={onEdit}
      aria-label={`Edit ${season.name}`}
      className="w-full text-left p-3.5 rounded-card border border-border hover:border-text-secondary transition-colors duration-150 cursor-pointer"
    >
      <div className="flex items-center justify-between gap-2.5">
        <span className="text-base font-extrabold text-heading truncate">
          {season.name}
        </span>
        <span className="flex items-center gap-2 flex-none">
          <StatusPill status={status} />
          <span className="text-text-secondary">
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 6l6 6-6 6" />
            </svg>
          </span>
        </span>
      </div>
      <div className="flex items-center gap-1.5 mt-1 text-xs text-text-secondary">
        <svg
          aria-hidden="true"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M3 10h18M8 3v4M16 3v4" />
        </svg>
        {formatMonthDay(season.startDate)} to {formatMonthDay(season.endDate)}
      </div>
      <div className="mt-2 pt-1.5 border-t border-border border-dashed flex flex-col gap-1.5">
        <SeasonRow
          label="Teaches"
          value={formatTeachesDaysLiteral(season.teachesDays)}
        />
        {weekdayLine && (
          <SeasonRow label={weekdayLine.label} value={weekdayLine.value} />
        )}
        {weekendLine && (
          <SeasonRow label={weekendLine.label} value={weekendLine.value} />
        )}
      </div>
    </button>
  );
}

function SeasonRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[84px_1fr] gap-2">
      <span className="text-xs font-bold text-text-secondary">{label}</span>
      <span className="text-sm font-semibold text-heading">{value}</span>
    </div>
  );
}

function StatusPill({ status }: { status: Status }) {
  if (status === "current") {
    return (
      <span
        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${styles.pillAccent}`}
      >
        Current
      </span>
    );
  }
  if (status === "upcoming") {
    return (
      <span
        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${styles.pillAccent}`}
      >
        Upcoming
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${styles.pillMuted}`}
    >
      Ended
    </span>
  );
}
