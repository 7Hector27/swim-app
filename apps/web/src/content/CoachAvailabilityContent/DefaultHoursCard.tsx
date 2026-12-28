"use client";

import type { AvailabilityConfig } from "@swim-app/shared";

import {
  formatDayGroupShort,
  formatHourRange,
  hoursBetween,
} from "./availabilityFormat";
import styles from "./CoachAvailabilityContent.module.css";

interface Props {
  config: AvailabilityConfig;
  // The caller still passes this so a future hint variant can use it. The
  // current card leans on "In effect" + the "Used whenever no season is
  // active." subhead to say the same thing without a second date string.
  firstSeasonDate: string | null;
  hasActiveSeason: boolean;
  onEdit: () => void;
}

export default function DefaultHoursCard({
  config,
  firstSeasonDate: _ignored,
  hasActiveSeason,
  onEdit,
}: Props) {
  void _ignored;
  const daysLabel = formatDayGroupShort(config.defaultTeachesDays);
  const hoursLabel = formatHourRange(
    config.defaultStartTime,
    config.defaultEndTime,
  );
  const perDay = hoursBetween(config.defaultStartTime, config.defaultEndTime);
  const perWeek = perDay * config.defaultTeachesDays.length;
  const perWeekLabel = formatHours(perWeek);

  return (
    <section
      aria-labelledby="default-hours-heading"
      className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6"
    >
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-2">
          <h2
            id="default-hours-heading"
            className="text-xl font-heading font-semibold text-heading"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            Default hours
          </h2>
          {!hasActiveSeason && (
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${styles.pillAccent}`}
            >
              In effect
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onEdit}
          aria-label="Edit default hours"
          className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-border text-text-secondary hover:text-text transition-colors duration-150"
        >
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
            <path d="M4 20h4L19 9l-4-4L4 16z" />
          </svg>
        </button>
      </div>
      <p className="text-xs text-text-secondary mb-3.5">
        Used whenever no season is active.
      </p>
      <div className="grid grid-cols-3 gap-3">
        <Stat label="DAYS" value={daysLabel || "No days"} />
        <Stat label="HOURS" value={hoursLabel} />
        <Stat label="PER WEEK" value={perWeekLabel} />
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] font-extrabold tracking-[0.08em] text-text-secondary">
        {label}
      </p>
      <p className="text-sm font-bold text-heading mt-0.5">{value}</p>
    </div>
  );
}

function formatHours(count: number): string {
  if (count === Math.floor(count)) return `${count} hrs`;
  return `${count.toFixed(1)} hrs`;
}
