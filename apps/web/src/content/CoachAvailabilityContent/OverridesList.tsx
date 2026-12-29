"use client";

import type { AvailabilityOverride, BlockedTime } from "@swim-app/shared";

import {
  formatHourRange,
  formatMonthDay,
  weekdayShort,
} from "./availabilityFormat";
import styles from "./CoachAvailabilityContent.module.css";

interface OverridesListProps {
  overrides: AvailabilityOverride[];
  blockedTimes: BlockedTime[];
  defaultStartTime: string;
  defaultEndTime: string;
  onEdit: (override: AvailabilityOverride) => void;
  onDelete: (override: AvailabilityOverride) => void;
  onAddClick: () => void;
}

type Row =
  | { type: "override"; sortKey: string; data: AvailabilityOverride }
  | { type: "blocked"; sortKey: string; data: BlockedTime };

function toLADateString(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function timeOnlyLA(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  })
    .format(new Date(iso))
    .toLowerCase();
}

export default function OverridesList({
  overrides,
  blockedTimes,
  defaultStartTime,
  defaultEndTime,
  onEdit,
  onDelete,
  onAddClick,
}: OverridesListProps) {
  const rows: Row[] = [
    ...overrides.map((override): Row => ({
      type: "override",
      sortKey: override.startDate,
      data: override,
    })),
    ...blockedTimes.map((blocked): Row => ({
      type: "blocked",
      sortKey: toLADateString(blocked.startsAt),
      data: blocked,
    })),
  ].sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  return (
    <section
      aria-labelledby="overrides-heading"
      className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6"
    >
      <div className="flex items-center justify-between mb-1">
        <h2
          id="overrides-heading"
          className="text-xl font-heading font-semibold text-heading"
          style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
        >
          Time off and changes
        </h2>
        <button
          type="button"
          onClick={onAddClick}
          className="inline-flex items-center gap-1.5 text-sm font-extrabold text-accent hover:opacity-80 transition-opacity duration-150 cursor-pointer"
        >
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
            <path d="M12 5v14M5 12h14" />
          </svg>
          Add
        </button>
      </div>
      <p className="text-xs text-text-secondary mb-2">
        One-off changes on top of your regular hours.
      </p>

      {rows.length === 0 ? (
        <p className="text-sm text-text-secondary py-4 border-t border-border">
          None yet. Use Add to block a date or shift the hours for a single day.
        </p>
      ) : (
        <ul>
          {rows.map((row) => {
            if (row.type === "override") {
              const override = row.data;
              return (
                <li
                  key={`override-${override.id}`}
                  className="flex gap-3 items-start py-3.5 border-t border-border"
                >
                  <OverrideIcon kind={override.kind} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-extrabold text-heading">
                      {overrideTitle(override)}
                    </p>
                    <p className="text-xs text-text-secondary mt-0.5">
                      {overrideDetail(override, defaultStartTime, defaultEndTime)}
                    </p>
                    {override.note && override.kind === "day_off" && (
                      <p className="text-xs text-text-secondary mt-0.5">
                        {override.note}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1 flex-none">
                    <button
                      type="button"
                      onClick={() => onEdit(override)}
                      aria-label="Edit one-off change"
                      className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-border text-text-secondary hover:text-text transition-colors duration-150 cursor-pointer"
                    >
                      <PencilIcon />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(override)}
                      aria-label="Delete one-off change"
                      className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-border text-text-secondary hover:text-danger transition-colors duration-150 cursor-pointer"
                    >
                      <TrashIcon />
                    </button>
                  </div>
                </li>
              );
            }
            const blocked = row.data;
            const date = formatMonthDay(toLADateString(blocked.startsAt));
            return (
              <li
                key={`blocked-${blocked.id}`}
                className="flex gap-3 items-start py-3.5 border-t border-border"
              >
                <span
                  className={`flex-none w-9 h-9 rounded-xl grid place-items-center ${styles.overrideIconTileCustom}`}
                >
                  <ClockIcon />
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-extrabold text-heading">
                    Blocked · {date}
                  </p>
                  <p className="text-xs text-text-secondary mt-0.5">
                    {timeOnlyLA(blocked.startsAt)} to {timeOnlyLA(blocked.endsAt)}
                  </p>
                  {blocked.note && (
                    <p className="text-xs text-text-secondary mt-0.5">
                      {blocked.note}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="pt-3.5 mt-1 border-t border-border">
        <button
          type="button"
          onClick={onAddClick}
          className="inline-flex items-center justify-center gap-2 w-full h-12 rounded-button border-[1.5px] border-border text-heading text-sm font-extrabold hover:border-text-secondary transition-colors duration-150 cursor-pointer"
        >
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
            <path d="M12 5v14M5 12h14" />
          </svg>
          Add a day off or custom hours
        </button>
      </div>
    </section>
  );
}

function OverrideIcon({ kind }: { kind: AvailabilityOverride["kind"] }) {
  if (kind === "custom_hours") {
    return (
      <span
        className={`flex-none w-9 h-9 rounded-xl grid place-items-center ${styles.overrideIconTileCustom}`}
      >
        <ClockIcon />
      </span>
    );
  }
  return (
    <span
      className={`flex-none w-9 h-9 rounded-xl grid place-items-center ${styles.overrideIconTileDayOff}`}
    >
      <CircleSlashIcon />
    </span>
  );
}

function overrideTitle(override: AvailabilityOverride): string {
  if (override.kind === "custom_hours") {
    const date = `${weekdayShort(override.startDate)}, ${formatMonthDay(override.startDate)}`;
    return `${date} · Custom hours`;
  }
  const spansMultipleDays = override.startDate !== override.endDate;
  const label = spansMultipleDays
    ? `${formatMonthDay(override.startDate)} to ${formatMonthDay(override.endDate)}`
    : `${weekdayShort(override.startDate)}, ${formatMonthDay(override.startDate)}`;
  return `${label} · ${spansMultipleDays ? "Days off" : "Day off"}`;
}

function overrideDetail(
  override: AvailabilityOverride,
  defaultStartTime: string,
  defaultEndTime: string,
): string {
  if (override.kind === "custom_hours" && override.startTime && override.endTime) {
    return `${formatHourRange(override.startTime, override.endTime)} instead of ${formatHourRange(defaultStartTime, defaultEndTime)}`;
  }
  return override.note ?? "Blocks every lesson that day";
}

function ClockIcon() {
  return (
    <svg
      aria-hidden="true"
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}

function CircleSlashIcon() {
  return (
    <svg
      aria-hidden="true"
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="8.5" />
      <path d="M6 6l12 12" />
    </svg>
  );
}

function PencilIcon() {
  return (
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
  );
}

function TrashIcon() {
  return (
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
      <path d="M4 6h16M8 6V4h8v2M6 6l1 14h10l1-14" />
    </svg>
  );
}
