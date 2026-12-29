"use client";

import type {
  AvailabilityOverride,
  AvailabilityPreviewDay,
  AvailabilityPreviewResponse,
} from "@swim-app/shared";

import {
  addDaysIso,
  dayOfMonth,
  formatHourRange,
  formatMonthDay,
  hoursBetween,
  weekdayShort,
} from "./availabilityFormat";
import styles from "./CoachAvailabilityContent.module.css";

interface Props {
  weekStart: string;
  preview: AvailabilityPreviewResponse;
  overrides: readonly AvailabilityOverride[];
  today: string;
  isLoading: boolean;
  onPrev: () => void;
  onNext: () => void;
}

type DayKind = "open" | "custom-hours" | "day-off" | "off";

interface DayRowView {
  date: string;
  kind: DayKind;
  hoursLabel: string | null;
  rightLabel: string | null;
  note: string | null;
  isToday: boolean;
}

export default function WeekPreview({
  weekStart,
  preview,
  overrides,
  today,
  isLoading,
  onPrev,
  onNext,
}: Props) {
  const rangeLabel = `${formatMonthDay(weekStart)} to ${formatMonthDay(addDaysIso(weekStart, 6))}`;

  const rows: DayRowView[] = preview.days.map((day) => classify(day, overrides, today));

  return (
    <section
      aria-labelledby="week-preview-title"
      className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6"
    >
      <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous week"
            className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-border text-text-secondary hover:text-text transition-colors duration-150 cursor-pointer"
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
              <path d="M15 6l-6 6 6 6" />
            </svg>
          </button>
          <h2
            id="week-preview-title"
            className="text-xl font-heading font-semibold text-heading mx-1.5"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            What parents see
          </h2>
          <button
            type="button"
            onClick={onNext}
            aria-label="Next week"
            className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-border text-text-secondary hover:text-text transition-colors duration-150 cursor-pointer"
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
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
        </div>
        <span className="text-xs text-text-secondary">{rangeLabel}</span>
      </div>

      <ul
        className={`flex flex-col gap-1.5 ${isLoading ? "opacity-60" : ""}`}
        aria-busy={isLoading}
      >
        {rows.map((row) => (
          <li
            key={row.date}
            className={`${styles.dayRow} ${rowClass(row)}`}
            data-today={row.isToday || undefined}
          >
            <div className="flex items-baseline gap-2 tablet:w-[90px] flex-none">
              <span
                className={`text-xs font-extrabold tracking-[0.08em] w-9 ${
                  row.isToday || row.kind === "open" || row.kind === "custom-hours"
                    ? "text-accent"
                    : "text-text-secondary"
                }`}
              >
                {weekdayShort(row.date).toUpperCase()}
              </span>
              <span
                className="font-heading font-semibold text-lg leading-none text-heading"
                style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
              >
                {dayOfMonth(row.date)}
              </span>
            </div>
            <div className="flex-1 min-w-0">
              {row.kind === "day-off" ? (
                <p className="text-sm font-extrabold text-pending-text">Day off</p>
              ) : row.hoursLabel ? (
                <p className="text-sm font-extrabold text-heading leading-tight">
                  {row.hoursLabel}
                </p>
              ) : (
                <p className="text-sm font-bold text-text-secondary">
                  Off
                  {row.isToday && (
                    <span className="ml-2 text-[11px] font-extrabold tracking-[0.06em] text-accent">
                      TODAY
                    </span>
                  )}
                </p>
              )}
            </div>
            <div className="text-right ml-auto">
              {row.rightLabel && (
                <span
                  className={`text-xs ${
                    row.kind === "custom-hours"
                      ? "font-extrabold text-accent"
                      : "text-text-secondary"
                  }`}
                >
                  {row.rightLabel}
                </span>
              )}
              {row.note && !row.rightLabel && (
                <span className="text-xs text-text-secondary">{row.note}</span>
              )}
            </div>
            {row.isToday && (row.kind === "open" || row.kind === "off") && (
              <span className="sr-only">Today</span>
            )}
            {row.isToday && (row.kind === "open" || row.kind === "custom-hours") && (
              <span
                aria-hidden="true"
                className="absolute -top-2 right-3 text-[11px] font-extrabold tracking-[0.06em] text-accent bg-surface-raised px-1"
              >
                TODAY
              </span>
            )}
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap gap-4 mt-3 text-xs text-text-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className={styles.legendOpen} aria-hidden="true" />
          Open
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className={styles.legendChanged} aria-hidden="true" />
          Changed for one day
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className={styles.legendDayOff} aria-hidden="true" />
          Day off
        </span>
      </div>
    </section>
  );
}

function rowClass(row: DayRowView): string {
  if (row.kind === "day-off") return styles.dayRowDayOff ?? "";
  if (row.kind === "custom-hours") return styles.dayRowCustom ?? "";
  if (row.kind === "open") {
    return row.isToday ? (styles.dayRowOpenToday ?? "") : (styles.dayRowOpen ?? "");
  }
  return row.isToday ? (styles.dayRowOffToday ?? "") : (styles.dayRowOff ?? "");
}

function overrideForDate(
  overrides: readonly AvailabilityOverride[],
  date: string,
): AvailabilityOverride | null {
  for (const override of overrides) {
    if (date >= override.startDate && date <= override.endDate) return override;
  }
  return null;
}

function classify(
  day: AvailabilityPreviewDay,
  overrides: readonly AvailabilityOverride[],
  today: string,
): DayRowView {
  const isToday = day.date === today;
  const override = overrideForDate(overrides, day.date);
  if (override && override.kind === "day_off") {
    return {
      date: day.date,
      kind: "day-off",
      hoursLabel: null,
      rightLabel: null,
      note: override.note,
      isToday,
    };
  }
  if (override && override.kind === "custom_hours" && day.windows.length > 0) {
    const first = day.windows[0]!;
    const total = day.windows.reduce(
      (sum, window) => sum + hoursBetween(window.start, window.end),
      0,
    );
    return {
      date: day.date,
      kind: "custom-hours",
      hoursLabel: formatHourRange(first.start, first.end),
      rightLabel: "Custom hours",
      note: total > 0 ? formatHours(total) : null,
      isToday,
    };
  }
  if (day.state === "open" && day.windows.length > 0) {
    const first = day.windows[0]!;
    const total = day.windows.reduce(
      (sum, window) => sum + hoursBetween(window.start, window.end),
      0,
    );
    return {
      date: day.date,
      kind: "open",
      hoursLabel: formatHourRange(first.start, first.end),
      rightLabel: total > 0 ? formatHours(total) : null,
      note: null,
      isToday,
    };
  }
  return {
    date: day.date,
    kind: "off",
    hoursLabel: null,
    rightLabel: null,
    note: null,
    isToday,
  };
}

function formatHours(count: number): string {
  if (count === Math.floor(count)) return `${count} hrs`;
  return `${count.toFixed(1)} hrs`;
}
