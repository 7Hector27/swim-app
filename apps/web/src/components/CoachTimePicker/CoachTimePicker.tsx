"use client";

import { useEffect, useRef, useState } from "react";
import { bookingWindowEnd, type LessonDurationMinutes } from "@swim-app/shared";

import InlineError from "@/components/InlineError";
import { addDays, mondayOf, weekRangeLabel } from "@/lib/calendarDate";
import CustomTimePanel from "./CustomTimePanel";
import DayTiles from "./DayTiles";
import TimeButtons from "./TimeButtons";
import {
  defaultDayOfWeek,
  formatDateLong,
  laDateOfIso,
  mondaysThrough,
  openStarts,
  weekDistanceLabel,
  weekHasOpenTime,
  type CoachWeekLesson,
} from "./helpers";
import { useWeekAvailability, type FetchWeek } from "./useWeekAvailability";

interface Props {
  locationId: string | null;
  durationMinutes: LessonDurationMinutes;
  // LA date, YYYY-MM-DD.
  today: string;
  // Picked start times (UTC ISO). The caller owns them, so they survive
  // week, pool, and length changes.
  picks: readonly string[];
  // Marks each picked day with its time. On for Several dates.
  markPickedDays?: boolean;
  // Replaces "This week" under the week range.
  hint?: string;
  // Used until the availability response reports the live value.
  bookingMaxAdvanceWeeks: number;
  refreshToken?: number;
  fetchWeek: FetchWeek;
  fetchWeekLessons: (monday: string) => Promise<CoachWeekLesson[]>;
  onPick: (startsAt: string, isCustom: boolean) => void;
  // Reports the first bookable date of the week on screen, so the caller
  // can resolve pool defaults and closures for it.
  onViewedDateChange?: (date: string) => void;
  // Reports the day whose times are showing. Null while a week loads or
  // when it has no open day.
  onActiveDateChange?: (date: string | null) => void;
}

const ROUND_BUTTON =
  "inline-flex h-11 w-11 flex-none items-center justify-center rounded-full border border-card-raised-border text-heading transition-[background-color,transform] duration-150 hover:bg-card-inset-bg active:scale-[0.97] disabled:opacity-40 motion-reduce:transition-none";

// Week nav, day tiles, and one day's open times, plus the custom time
// panel. Used by coach booking; it takes its data loaders as props so other
// coach pages (reschedule) can pass their own.
export default function CoachTimePicker({
  locationId,
  durationMinutes,
  today,
  picks,
  markPickedDays = false,
  hint,
  bookingMaxAdvanceWeeks,
  refreshToken = 0,
  fetchWeek,
  fetchWeekLessons,
  onPick,
  onViewedDateChange,
  onActiveDateChange,
}: Props) {
  const currentMonday = mondayOf(today);
  const [monday, setMonday] = useState(() => {
    const firstPick = picks[0];
    return firstPick === undefined ? currentMonday : mondayOf(laDateOfIso(firstPick));
  });
  const [chosenDate, setChosenDate] = useState<string | null>(() => {
    const firstPick = picks[0];
    return firstPick === undefined ? null : laDateOfIso(firstPick);
  });
  const [isCustomOpen, setIsCustomOpen] = useState(false);
  // The first load skips ahead to the first week with an open time. Any
  // manual navigation turns that off.
  const isWeekSettledRef = useRef(picks.length > 0);

  const lastDate = bookingWindowEnd(new Date(), bookingMaxAdvanceWeeks);
  const { week, isLoading, hasError, retry, loadWeek } = useWeekAvailability({
    monday,
    locationId,
    durationMinutes,
    lastDate,
    fetchWeek,
    refreshToken,
  });

  useEffect(() => {
    if (week === null || isWeekSettledRef.current) return;
    if (weekHasOpenTime(week)) {
      isWeekSettledRef.current = true;
      return;
    }
    let cancelled = false;
    void (async () => {
      for (const laterMonday of mondaysThrough(addDays(monday, 7), lastDate)) {
        const laterWeek = await loadWeek(laterMonday);
        if (cancelled || isWeekSettledRef.current) return;
        if (laterWeek !== null && weekHasOpenTime(laterWeek)) {
          isWeekSettledRef.current = true;
          setMonday(laterMonday);
          return;
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [week, monday, lastDate, loadWeek]);

  const viewedDate = monday > today ? monday : today;
  useEffect(() => {
    onViewedDateChange?.(viewedDate);
  }, [viewedDate, onViewedDateChange]);

  const weekDays = week?.days ?? [];
  const isChosenDateInWeek = chosenDate !== null && mondayOf(chosenDate) === monday;
  const activeDate = isChosenDateInWeek ? chosenDate : week === null ? null : defaultDayOfWeek(week);
  const activeDay = weekDays.find((day) => day.date === activeDate) ?? null;
  const opens = openStarts(activeDay);
  const picksOnActiveDay = picks.filter((startsAt) => laDateOfIso(startsAt) === activeDate);
  // A picked custom time isn't an open slot, so fold it in to keep it
  // visible and removable.
  const shownStarts = Array.from(new Set([...opens, ...picksOnActiveDay])).sort();

  useEffect(() => {
    onActiveDateChange?.(activeDate);
  }, [activeDate, onActiveDateChange]);

  function goToWeek(nextMonday: string) {
    isWeekSettledRef.current = true;
    setMonday(nextMonday);
    setIsCustomOpen(false);
  }

  function handleSelectDay(date: string) {
    isWeekSettledRef.current = true;
    setChosenDate(date);
    setIsCustomOpen(false);
  }

  function handlePick(startsAt: string, isCustom: boolean) {
    const date = laDateOfIso(startsAt);
    isWeekSettledRef.current = true;
    setMonday(mondayOf(date));
    setChosenDate(date);
    setIsCustomOpen(false);
    onPick(startsAt, isCustom);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          aria-label="Previous week"
          disabled={monday <= currentMonday}
          onClick={() => goToWeek(addDays(monday, -7))}
          className={ROUND_BUTTON}
        >
          <ChevronIcon direction="left" />
        </button>
        <div className="min-w-0 text-center" aria-live="polite">
          <p className="font-heading text-xl font-semibold leading-tight text-heading">
            {weekRangeLabel(monday)}
          </p>
          <p className="text-xs text-text-secondary">{hint ?? weekDistanceLabel(monday, today)}</p>
        </div>
        <button
          type="button"
          aria-label="Next week"
          disabled={addDays(monday, 7) > lastDate}
          onClick={() => goToWeek(addDays(monday, 7))}
          className={ROUND_BUTTON}
        >
          <ChevronIcon direction="right" />
        </button>
      </div>

      {hasError ? (
        <InlineError message="Couldn't load open times." onRetry={retry} />
      ) : isLoading ? (
        <p role="status" className="py-10 text-center text-sm text-text-secondary">
          Loading open times…
        </p>
      ) : (
        <DayTiles
          days={weekDays}
          selectedDate={activeDate}
          markedStarts={markPickedDays ? picks : []}
          onSelectDay={handleSelectDay}
        />
      )}

      {/* Phone order: heading, times, custom link. From tablet up the link
          moves beside the heading. */}
      <div className="grid gap-3 tablet:grid-cols-[1fr_auto] tablet:items-center">
        {!isLoading && !hasError && (
          <p className="text-base text-text-secondary">
            {activeDate === null ? (
              "No open days this week"
            ) : (
              <>
                <span className="font-bold text-heading">{formatDateLong(activeDate)}</span>
                {` · ${opens.length} open`}
              </>
            )}
          </p>
        )}
        {!isLoading && !hasError && !isCustomOpen && activeDate !== null && (
          <div className="tablet:col-span-2 tablet:row-start-2">
            {shownStarts.length > 0 ? (
              <TimeButtons
                starts={shownStarts}
                selectedStarts={picksOnActiveDay}
                durationMinutes={durationMinutes}
                onPick={(startsAt) => handlePick(startsAt, !opens.includes(startsAt))}
              />
            ) : (
              <p className="py-3 text-sm text-text-secondary">
                No open times left this day. Try another day or a custom time.
              </p>
            )}
          </div>
        )}
        {isCustomOpen ? (
          <div className="tablet:col-span-2">
            <CustomTimePanel
              initialDate={activeDate !== null && activeDate >= today ? activeDate : viewedDate}
              today={today}
              durationMinutes={durationMinutes}
              fetchWeekLessons={fetchWeekLessons}
              onUseTime={(startsAt) => handlePick(startsAt, true)}
              onClose={() => setIsCustomOpen(false)}
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setIsCustomOpen(true)}
            className="min-h-11 justify-self-start text-sm font-bold text-link transition-colors duration-150 hover:text-link-hover tablet:col-start-2 tablet:row-start-1 tablet:justify-self-end"
          >
            Pick a custom time
          </button>
        )}
      </div>
    </div>
  );
}

function ChevronIcon({ direction }: { direction: "left" | "right" }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={direction === "left" ? "M15 6l-6 6 6 6" : "M9 6l6 6-6 6"} />
    </svg>
  );
}
