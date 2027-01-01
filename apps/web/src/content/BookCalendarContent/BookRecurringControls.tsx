"use client";

import { useMemo } from "react";
import type {
  WeekAvailabilityResponse,
  WeekDayAvailability,
} from "@swim-app/shared";

import BookTimeGrid from "./BookTimeGrid";
import { laIsoWeekday } from "./batchHelpers";
import { formatDayLabel } from "./helpers";

// ISO weekdays (1 = Monday ... 7 = Sunday). The mock orders the pills
// Mon → Sun left-to-right.
const WEEKDAY_PILLS: Array<{ weekday: number; abbr: string }> = [
  { weekday: 1, abbr: "Mon" },
  { weekday: 2, abbr: "Tue" },
  { weekday: 3, abbr: "Wed" },
  { weekday: 4, abbr: "Thu" },
  { weekday: 5, abbr: "Fri" },
  { weekday: 6, abbr: "Sat" },
  { weekday: 7, abbr: "Sun" },
];

interface Props {
  // The currently-viewed week — only used to derive which weekdays are
  // in the coach's weekly template (teachingWindows.length > 0). Open
  // vs. full on this specific week doesn't matter for the pill state.
  weekData: WeekAvailabilityResponse;
  // The specific LA date the time grid renders against (parent-resolved
  // via findFirstOpenWeekdayAction's hop-forward scan). Null while the
  // lookup is in flight or when no match exists in the 8-week window.
  startDay: WeekDayAvailability | null;
  // Status of the hop-forward scan — drives the between-pill-and-grid
  // messaging.
  lookupStatus: "idle" | "searching" | "empty";
  selectedWeekday: number | null;
  selectedStartsAt: string | null;
  durationMinutes: 30 | 45 | 60;
  bookingMinAdvanceHours: number | null;
  recurringWeeks: number;
  recurringStartDate: string;
  maxWeeks: number;
  onSelectWeekday: (weekday: number) => void;
  onSelectTime: (startsAt: string, state: string) => void;
  onChangeWeeks: (weeks: number) => void;
  onChangeStartDate: (date: string) => void;
}

// Recurring v2 controls: weekday pills → time grid for the chosen
// weekday's start date → Starts date row → 4 / 8 / 12-week length
// pills. Lives inside its own card so it reads as one stacked form the
// user works top-down.
export default function BookRecurringControls({
  weekData,
  startDay,
  lookupStatus,
  selectedWeekday,
  selectedStartsAt,
  durationMinutes,
  bookingMinAdvanceHours,
  recurringWeeks,
  recurringStartDate,
  maxWeeks,
  onSelectWeekday,
  onSelectTime,
  onChangeWeeks,
  onChangeStartDate,
}: Props) {
  // Weekday availability comes from the coach's global weekly template
  // (`availabilityConfig.lessonDays` on the server). The /lessons/
  // available-range endpoint echoes that as teachingWindows on each
  // day — populated when the weekday is in the template, empty when
  // it isn't. Reading it off the loaded week is correct because the
  // template is week-invariant, so a one-off closure on the week we
  // happen to load doesn't disable the weekday here.
  const openWeekdays = useMemo(() => {
    const open = new Set<number>();
    for (const day of weekData.days) {
      if (day.teachingWindows.length > 0) {
        open.add(laIsoWeekday(`${day.date}T12:00:00Z`));
      }
    }
    return open;
  }, [weekData.days]);

  const closedCopy = useMemo(() => buildClosedCopy(openWeekdays), [openWeekdays]);

  const weekPills: Array<{ weeks: number; disabled: boolean }> = [4, 8, 12].map(
    (weeks) => ({ weeks, disabled: weeks > maxWeeks }),
  );

  return (
    <section
      aria-label="Recurring schedule"
      data-testid="recurring-controls"
      className="rounded-card border border-border bg-surface-raised"
    >
      <div className="p-4 tablet:p-[18px]">
        <p className="text-xs font-bold tracking-[0.08em] uppercase text-text-secondary">
          Every
        </p>
        <div
          role="group"
          aria-label="Weekday"
          className="mt-2.5 grid grid-cols-4 tablet:grid-cols-7 gap-1.5"
        >
          {WEEKDAY_PILLS.map(({ weekday, abbr }) => {
            const isOpen = openWeekdays.has(weekday);
            const isActive = selectedWeekday === weekday;
            return (
              <button
                key={weekday}
                type="button"
                aria-pressed={isActive}
                aria-disabled={!isOpen}
                disabled={!isOpen}
                data-weekday={weekday}
                onClick={() => {
                  if (!isOpen) return;
                  onSelectWeekday(weekday);
                }}
                className={
                  "min-w-0 h-12 rounded-[14px] text-sm font-bold cursor-pointer" +
                  " transition-[background-color,color,border-color,transform] duration-[160ms]" +
                  " [transition-timing-function:var(--ease-out)]" +
                  " motion-reduce:transition-none active:scale-[0.97] motion-reduce:transform-none" +
                  " disabled:cursor-not-allowed" +
                  (!isOpen
                    ? " bg-transparent border border-dashed border-border text-text-secondary/60"
                    : isActive
                      ? " bg-heading text-background"
                      : " bg-surface-raised text-heading border-[1.5px] border-[color-mix(in_srgb,var(--color-accent)_30%,transparent)] hover:bg-surface-soft")
                }
              >
                {abbr}
              </button>
            );
          })}
        </div>
        {closedCopy !== null && (
          <p className="mt-2.5 text-xs text-text-secondary">{closedCopy}</p>
        )}
      </div>

      {selectedWeekday !== null && (
        lookupStatus === "searching" ? (
          <p
            className="border-t border-border px-4 tablet:px-[18px] py-6 text-center text-sm text-text-secondary"
            data-testid="recurring-time-grid-loading"
          >
            Finding the next open day&hellip;
          </p>
        ) : lookupStatus === "empty" ? (
          <p
            className="border-t border-border px-4 tablet:px-[18px] py-6 text-center text-sm text-text-secondary"
            data-testid="recurring-time-grid-empty"
          >
            No open {pluralWeekday(selectedWeekday)} in the next 8 weeks.
          </p>
        ) : startDay !== null ? (
          <div className="border-t border-border p-4 tablet:p-[18px]">
            <BookTimeGrid
              day={startDay}
              durationMinutes={durationMinutes}
              selectedStartsAt={selectedStartsAt}
              bookingMinAdvanceHours={bookingMinAdvanceHours}
              onSlotClick={(slot) => onSelectTime(slot.startsAt, slot.state)}
            />
          </div>
        ) : null
      )}

      {selectedWeekday !== null && recurringStartDate !== "" && (
        <div className="border-t border-border p-4 tablet:p-[18px] flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold tracking-[0.08em] uppercase text-text-secondary">
              Starts
            </p>
            <p className="mt-1 text-base font-bold text-heading">
              {formatDayLabel(recurringStartDate)}
            </p>
          </div>
          <label
            className="inline-flex items-center min-h-[44px] text-sm font-bold text-link cursor-pointer"
            data-testid="recurring-start-change"
          >
            Change
            <input
              type="date"
              value={recurringStartDate}
              min={weekData.days[0]?.date ?? recurringStartDate}
              onChange={(event) => {
                if (event.target.value !== "") onChangeStartDate(event.target.value);
              }}
              className="sr-only"
            />
          </label>
        </div>
      )}

      {selectedWeekday !== null && (
        <div className="border-t border-border p-4 tablet:p-[18px]">
          <p className="text-xs font-bold tracking-[0.08em] uppercase text-text-secondary">
            For
          </p>
          <div
            role="group"
            aria-label="Length of series"
            className="mt-2.5 flex gap-2"
          >
            {weekPills.map(({ weeks, disabled }) => {
              const isActive = recurringWeeks === weeks;
              return (
                <button
                  key={weeks}
                  type="button"
                  aria-pressed={isActive}
                  aria-disabled={disabled}
                  disabled={disabled}
                  onClick={() => {
                    if (disabled) return;
                    onChangeWeeks(weeks);
                  }}
                  data-weeks={weeks}
                  className={
                    "flex-1 h-11 rounded-button text-[15px] font-bold cursor-pointer" +
                    " transition-[background-color,color,transform] duration-[160ms]" +
                    " [transition-timing-function:var(--ease-out)]" +
                    " motion-reduce:transition-none active:scale-[0.97] motion-reduce:transform-none" +
                    " disabled:cursor-not-allowed disabled:opacity-40" +
                    (isActive
                      ? " bg-heading text-background"
                      : " bg-surface-soft text-heading hover:bg-border/60")
                  }
                >
                  {weeks} weeks
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

// Summarize the closed weekdays into a single hint under the pill row.
// Returns null when every weekday is open.
function buildClosedCopy(openWeekdays: Set<number>): string | null {
  const closed = WEEKDAY_PILLS.filter((pill) => !openWeekdays.has(pill.weekday));
  if (closed.length === 0) return null;
  const labels = closed.map((pill) => `${pill.abbr}s`);
  if (labels.length === 1) return `${labels[0]} are closed.`;
  const head = labels.slice(0, -1).join(", ");
  const tail = labels[labels.length - 1];
  return `${head} and ${tail} are closed.`;
}

const WEEKDAY_PLURALS: Record<number, string> = {
  1: "Mondays",
  2: "Tuesdays",
  3: "Wednesdays",
  4: "Thursdays",
  5: "Fridays",
  6: "Saturdays",
  7: "Sundays",
};

function pluralWeekday(weekday: number): string {
  return WEEKDAY_PLURALS[weekday] ?? "days";
}
