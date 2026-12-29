"use client";

import Link from "next/link";
import {
  useActionState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";

import type {
  LessonLocation,
  MonthAvailabilityResponse,
  PoolClosure,
  PoolClosureYearly,
  SwimmerCount,
  UpcomingLesson,
  WeekAvailabilityResponse,
} from "@swim-app/shared";
import {
  clampSwimmerCount,
  closureCoversDate,
  isParentBookableLength,
  resolveDefaultPool,
  shortestAllowedLength,
  todayLA,
  yearlyClosureCoversDate,
} from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import SegmentedControl from "@/components/SegmentedControl";
import WaveDivider from "@/components/WaveDivider";
import {
  fetchMonthRangeAction,
  fetchRangeAction,
  findFirstAvailableDayAction,
} from "@/content/BookCalendarContent/actions";
import MonthGrid from "@/content/BookCalendarContent/MonthGrid";
import {
  addDaysToDateStr,
  formatSlotRangeWithDate,
  formatSlotTime,
  getMondayOfWeek,
  getSlotHHMM,
  maxBookableDateLA,
} from "@/content/BookCalendarContent/helpers";
import { formatDollars } from "@/lib/formatDollars";

import {
  cancelLessonAction,
  rescheduleLessonAction,
  type RescheduleState,
} from "./actions";
import RescheduleDayStrip from "./RescheduleDayStrip";
import ReschedulePoolLength from "./ReschedulePoolLength";
import RescheduleTimeGroups from "./RescheduleTimeGroups";

// ── Types & helpers ──────────────────────────────────────────────────────────

interface Props {
  lesson: UpcomingLesson;
  locations: LessonLocation[];
  oneOffClosures?: PoolClosure[];
  yearlyClosures?: PoolClosureYearly[];
}

type CalendarView = "week" | "month";

type FetchSpec =
  | { mode: "week"; monday: string; key: number }
  | { mode: "month"; monthStr: string; key: number };

const LA = "America/Los_Angeles";

function getLessonDateLA(startsAt: string): string {
  return new Intl.DateTimeFormat("sv", { timeZone: LA }).format(new Date(startsAt));
}

function getMonthStr(dateStr: string): string {
  return dateStr.slice(0, 7);
}

function formatHeroMonthRange(mondayStr: string): string {
  const sundayStr = addDaysToDateStr(mondayStr, 6);
  const monday = new Date(`${mondayStr}T12:00:00`);
  const sunday = new Date(`${sundayStr}T12:00:00`);
  const monthFmt = new Intl.DateTimeFormat("en-US", { month: "short" });
  const startMonth = monthFmt.format(monday);
  const endMonth = monthFmt.format(sunday);
  if (startMonth === endMonth) return startMonth;
  return `${startMonth} to ${endMonth}`;
}

function formatMonthLabel(dateStr: string): string {
  const date = new Date(`${dateStr}T12:00:00`);
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
  }).format(date);
}

function formatLessonTimeRange(startsAt: string, durationMinutes: number): string {
  const start = new Date(startsAt);
  const end = new Date(start.getTime() + durationMinutes * 60 * 1000);
  const fmt = (date: Date) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone: LA,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(date);
  return `${fmt(start)} to ${fmt(end)}`;
}

function formatLessonDateFull(startsAt: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date(startsAt));
}

function formatShortDateLA(startsAt: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(startsAt));
}

function formatShortDateFromStr(dateStr: string): string {
  const date = new Date(`${dateStr}T12:00:00`);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(date);
}

function getDowAbbr(dateStr: string): string {
  const dow = new Date(`${dateStr}T12:00:00`).getDay();
  return ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"][dow] ?? "";
}

function getDayNumber(dateStr: string): number {
  return new Date(`${dateStr}T12:00:00`).getDate();
}

// ── Component ────────────────────────────────────────────────────────────────

export default function RescheduleContent({
  lesson,
  locations,
  oneOffClosures = [],
  yearlyClosures = [],
}: Props) {
  const today = todayLA();
  const lessonDateLA = getLessonDateLA(lesson.startsAt);
  const lessonStartHHMM = getSlotHHMM(lesson.startsAt);
  const swimmerCount = clampSwimmerCount(lesson.swimmers.length) as SwimmerCount;

  const [calendarView, setCalendarView] = useState<CalendarView>("week");
  const [currentDate, setCurrentDate] = useState<string>(lessonDateLA);
  const [locationId, setLocationId] = useState<string>(lesson.locationId);
  const [durationMinutes, setDurationMinutes] = useState<30 | 45 | 60>(
    isParentBookableLength(lesson.durationMinutes, swimmerCount)
      ? lesson.durationMinutes
      : shortestAllowedLength(swimmerCount),
  );
  const [selectedStartsAt, setSelectedStartsAt] = useState<string | null>(null);
  const [weekData, setWeekData] = useState<WeekAvailabilityResponse | null>(null);
  const [monthData, setMonthData] = useState<MonthAvailabilityResponse | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [changeOpen, setChangeOpen] = useState(false);

  const [fetchSpec, setFetchSpec] = useState<FetchSpec>({
    mode: "week",
    monday: getMondayOfWeek(lessonDateLA),
    key: 0,
  });

  const [isFetching, startFetching] = useTransition();

  const [rescheduleState, rescheduleFormAction, isRescheduling] = useActionState<
    RescheduleState,
    FormData
  >(rescheduleLessonAction, { status: "idle" });

  const [cancelState, cancelFormAction, isCanceling] = useActionState<
    RescheduleState,
    FormData
  >(cancelLessonAction, { status: "idle" });

  const confirmDialogRef = useRef<HTMLDialogElement>(null);
  const cancelDialogRef = useRef<HTMLDialogElement>(null);

  // ── Pool auto-switch (unchanged semantics from prior implementation) ──
  const resolvablePools = useMemo(
    () =>
      locations.map((location) => ({
        id: location.id,
        isActive: location.isActive,
        isHomePool: location.isHomePool,
        isDefaultHomePool: location.isDefaultHomePool,
        priority: location.priority,
      })),
    [locations],
  );
  const currentPoolClosed = useMemo(() => {
    for (const closure of oneOffClosures) {
      if (closure.locationId !== locationId) continue;
      if (closureCoversDate(closure, currentDate)) return true;
    }
    for (const closure of yearlyClosures) {
      if (closure.locationId !== locationId) continue;
      if (yearlyClosureCoversDate(closure, currentDate)) return true;
    }
    return false;
  }, [oneOffClosures, yearlyClosures, locationId, currentDate]);
  const currentPoolHidden = useMemo(
    () => !locations.some((loc) => loc.id === locationId),
    [locations, locationId],
  );
  useEffect(() => {
    if (!currentPoolClosed && !currentPoolHidden) return;
    const next = resolveDefaultPool({
      pools: resolvablePools,
      oneOffClosures,
      yearlyClosures,
      forDateLA: currentDate,
    });
    if (next === null || next === locationId) return;
    setLocationId(next);
  }, [
    currentPoolClosed,
    currentPoolHidden,
    currentDate,
    locationId,
    resolvablePools,
    oneOffClosures,
    yearlyClosures,
  ]);

  // ── Week/month nav bounds ─────────────────────────────────────────────
  const mondayStr = getMondayOfWeek(currentDate);
  const monthStr = getMonthStr(currentDate);
  const todayMondayStr = useMemo(() => getMondayOfWeek(today), [today]);
  const bookingMaxAdvanceWeeks =
    weekData?.bookingMaxAdvanceWeeks ?? monthData?.bookingMaxAdvanceWeeks ?? 10;
  const maxAdvanceDateLA = useMemo(
    () => maxBookableDateLA(bookingMaxAdvanceWeeks, Date.now()),
    [bookingMaxAdvanceWeeks],
  );
  const nextMondayStr = addDaysToDateStr(mondayStr, 7);
  const prevMondayStr = addDaysToDateStr(mondayStr, -7);
  const disableNextWeek = nextMondayStr > maxAdvanceDateLA;
  const disablePrevWeek = prevMondayStr < todayMondayStr;

  // ── Availability fetching (view / monday / location / length) ──────────
  useEffect(() => {
    setFetchError(null);
    startFetching(async () => {
      if (calendarView === "month") {
        const result = await fetchMonthRangeAction({
          date: currentDate,
          durationMinutes,
          locationId,
          excludeLessonId: lesson.id,
        });
        if (result !== null) setMonthData(result);
        else setFetchError("Could not load open times. Try again.");
        return;
      }
      if (fetchSpec.mode !== "week") return;
      const result = await fetchRangeAction({
        view: "week",
        date: fetchSpec.monday,
        durationMinutes,
        locationId,
        excludeLessonId: lesson.id,
      });
      if (result !== null) setWeekData(result);
      else setFetchError("Could not load open times. Try again.");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchSpec, locationId, durationMinutes, calendarView]);

  // ── Navigation handlers ───────────────────────────────────────────────
  function prevWeek() {
    const newMonday = addDaysToDateStr(mondayStr, -7);
    setCurrentDate(newMonday);
    setSelectedStartsAt(null);
    setFetchSpec((prev) => ({ mode: "week", monday: newMonday, key: prev.key + 1 }));
  }
  function nextWeek() {
    const newMonday = addDaysToDateStr(mondayStr, 7);
    setCurrentDate(newMonday);
    setSelectedStartsAt(null);
    setFetchSpec((prev) => ({ mode: "week", monday: newMonday, key: prev.key + 1 }));
  }
  function prevMonth() {
    const [yearStr, monthIndexStr] = monthStr.split("-").map(Number);
    const year = yearStr ?? 2026;
    const monthIndex = monthIndexStr ?? 1;
    const prevDate = new Date(year, monthIndex - 2, 1).toISOString().slice(0, 10);
    setCurrentDate(prevDate);
    setSelectedStartsAt(null);
    setFetchSpec((prev) => ({
      mode: "month",
      monthStr: getMonthStr(prevDate),
      key: prev.key + 1,
    }));
  }
  function nextMonth() {
    const [yearStr, monthIndexStr] = monthStr.split("-").map(Number);
    const year = yearStr ?? 2026;
    const monthIndex = monthIndexStr ?? 1;
    const nextDate = new Date(year, monthIndex, 1).toISOString().slice(0, 10);
    setCurrentDate(nextDate);
    setSelectedStartsAt(null);
    setFetchSpec((prev) => ({
      mode: "month",
      monthStr: getMonthStr(nextDate),
      key: prev.key + 1,
    }));
  }

  function handleDaySelect(date: string) {
    setCurrentDate(date);
    setSelectedStartsAt(null);
  }
  function handleMonthDayClick(date: string) {
    setCurrentDate(date);
    setCalendarView("week");
    setSelectedStartsAt(null);
    setFetchSpec((prev) => ({
      mode: "week",
      monday: getMondayOfWeek(date),
      key: prev.key + 1,
    }));
  }

  // ── Pool / length change handlers ─────────────────────────────────────
  const refetchFirstAvailable = useCallback(
    async (nextLocationId: string, nextDuration: 30 | 45 | 60) => {
      const result = await findFirstAvailableDayAction({
        fromDate: today,
        durationMinutes: nextDuration,
        locationId: nextLocationId,
        excludeLessonId: lesson.id,
      });
      if (result === null) return;
      if (result.firstAvailableDate !== null) {
        const newDate = result.firstAvailableDate;
        setCurrentDate(newDate);
        setWeekData(result.weekData);
        setFetchSpec((prev) => ({
          mode: "week",
          monday: getMondayOfWeek(newDate),
          key: prev.key + 1,
        }));
      } else {
        setWeekData(result.weekData);
        setFetchSpec((prev) => ({
          mode: "week",
          monday: getMondayOfWeek(today),
          key: prev.key + 1,
        }));
      }
    },
    [lesson.id, today],
  );

  function handlePoolChange(id: string) {
    if (id === locationId) return;
    setLocationId(id);
    setSelectedStartsAt(null);
    startFetching(() => refetchFirstAvailable(id, durationMinutes));
  }
  function handleLengthChange(minutes: 30 | 45 | 60) {
    if (minutes === durationMinutes) return;
    setDurationMinutes(minutes);
    // Any previously-picked time is sized to the old duration; clearing
    // it protects the "Your change" preview from showing a stale range
    // and matches the "changing length may invalidate your pick" note.
    setSelectedStartsAt(null);
    startFetching(() => refetchFirstAvailable(locationId, minutes));
  }

  function handleSlotClick(slot: { startsAt: string; state: string }) {
    if (slot.state === "available") {
      setSelectedStartsAt(slot.startsAt);
    }
  }

  function handleConfirm() {
    if (!selectedStartsAt) return;
    confirmDialogRef.current?.showModal();
  }

  // ── Derived display strings ───────────────────────────────────────────
  const swimmerNames = lesson.swimmers
    .map((swimmer) => swimmer.firstName)
    .join(", ");
  const lessonDateFull = formatLessonDateFull(lesson.startsAt);
  const lessonTimeRange = formatLessonTimeRange(lesson.startsAt, lesson.durationMinutes);
  const currentLocationName =
    locations.find((loc) => loc.id === locationId)?.name ?? lesson.locationName;

  const durationUnchanged = durationMinutes === lesson.durationMinutes;
  const locationUnchanged = locationId === lesson.locationId;
  const priceNote: string = computePriceNote({
    durationUnchanged,
    locationUnchanged,
    oldDurationMinutes: lesson.durationMinutes,
    newDurationMinutes: durationMinutes,
    oldChargeCents: lesson.chargeAmountCents ?? null,
  });

  // `weekData.needsApproval` is the authoritative signal for the chosen
  // pool: true means a booking at this location on this family currently
  // requires coach approval (shared-pool first use, drive-time flag, etc.).
  // Mirrors the gate the server applies at PATCH time.
  const willNeedApproval =
    selectedStartsAt !== null && (weekData?.needsApproval ?? false);

  // Whether the reschedule will actually move money. "N min adds/saves $X"
  // runs only when both are true: duration changed AND the lesson had an
  // outstanding charge. "Free / legacy / unchanged length" paths show no
  // dollar delta even if the pool changed, so the phone bar can safely
  // swap in the approval line without losing a useful price number.
  const hasPriceChange =
    !durationUnchanged &&
    typeof lesson.chargeAmountCents === "number" &&
    lesson.chargeAmountCents > 0;

  const oldFromLabel = `${formatShortDateLA(lesson.startsAt)} \u00B7 ${formatSlotTime(lesson.startsAt)}`;
  const newToDateLabel = selectedStartsAt
    ? formatShortDateLA(selectedStartsAt)
    : null;
  const newToRangeLabel = selectedStartsAt
    ? formatLessonTimeRange(selectedStartsAt, durationMinutes)
    : null;

  const cancelDescription = `${lessonDateFull} at ${formatSlotTime(lesson.startsAt)} at ${lesson.locationName}. This can't be undone.`;
  const rescheduleDescription = selectedStartsAt
    ? `Move to ${formatSlotRangeWithDate(selectedStartsAt, durationMinutes)} at ${currentLocationName}.`
    : "";

  const selectedDay = weekData?.days.find((day) => day.date === currentDate) ?? null;
  const dayHeading = formatShortDateFromStr(currentDate);
  const weekMonthLabel = formatHeroMonthRange(mondayStr);

  const insufficientBalance =
    rescheduleState.status === "insufficient_balance"
      ? rescheduleState
      : null;
  // Auto-close the confirm dialog on 422 so the inline shortfall block
  // the page renders isn't hidden behind the modal.
  useEffect(() => {
    if (insufficientBalance !== null) {
      confirmDialogRef.current?.close();
    }
  }, [insufficientBalance]);
  // Soft-disable Confirm while a shortfall is on screen so the parent
  // doesn't keep tapping into the same 422 — they have to top up first
  // (or change back to a cheaper length) before Confirm becomes live.
  const canConfirm =
    selectedStartsAt !== null && !isRescheduling && insufficientBalance === null;

  return (
    <>
      {/* Navy hero with back link + title. */}
      <section className="bg-section text-text-on-section">
        <div className="mx-auto max-w-content px-page pt-6 pb-8 tablet:pt-10 tablet:pb-10">
          <Link
            href={`/dashboard/lessons/${lesson.id}`}
            className="inline-flex items-center gap-1 text-sm font-semibold text-text-secondary-on-section no-underline hover:text-text-on-section focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring rounded-md"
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
            Lesson
          </Link>
          <h1 className="mt-3 m-0 font-heading text-[30px] leading-[1.1] tablet:text-[44px]">
            Reschedule lesson.
          </h1>
          <p className="mt-1.5 text-[15px] text-text-secondary-on-section">
            Your current time stays held until you confirm a new one.
          </p>
        </div>
      </section>
      <WaveDivider from="section" to="background" />

      <main
        id="main-content"
        className="bg-background pb-tab-safe tablet:pb-16"
      >
        <div className="mx-auto max-w-content px-page pt-1">
          <div className="grid gap-5 desktop:grid-cols-[1fr_340px] desktop:gap-6 desktop:items-start">
            {/* ── Left column: cards & calendar ───────────────────────── */}
            <div className="flex flex-col gap-5 min-w-0">
              {/* Current time card */}
              <section className="bg-surface-raised text-text border border-border rounded-card px-5 py-5 tablet:px-6">
                <div className="text-xs font-extrabold tracking-[0.08em] text-text-secondary">
                  CURRENT TIME
                </div>
                <div className="mt-2.5 flex items-center gap-3.5">
                  <div
                    aria-hidden="true"
                    className="flex-none w-14 text-center rounded-[14px] border-2 border-dashed border-accent py-1.5"
                  >
                    <div className="text-[11px] font-extrabold text-accent">
                      {getDowAbbr(lessonDateLA)}
                    </div>
                    <div className="font-heading font-bold text-[22px] leading-[1.1] text-heading">
                      {getDayNumber(lessonDateLA)}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[17px] font-extrabold text-heading">
                      {formatShortDateLA(lesson.startsAt)} &middot; {lessonTimeRange}
                    </div>
                    <div className="mt-0.5 text-sm text-text-secondary">
                      {swimmerNames} &middot; {lesson.durationMinutes} min &middot;{" "}
                      {lesson.locationName}
                    </div>
                  </div>
                </div>
              </section>

              {/* Pool & length */}
              <ReschedulePoolLength
                pools={locations}
                selectedPoolId={locationId}
                onSelectPool={handlePoolChange}
                durationMinutes={durationMinutes}
                onSelectLength={handleLengthChange}
                swimmerCount={swimmerCount}
                isOpen={changeOpen}
                onToggle={() => setChangeOpen((open) => !open)}
              />

              {/* Calendar card */}
              <section
                className="bg-surface-raised text-text border border-border rounded-card overflow-hidden"
                data-testid="reschedule-calendar-card"
              >
                <div className="px-5 pt-5 pb-4 tablet:px-6 flex flex-col gap-4">
                  <div className="flex justify-between items-center gap-3 flex-wrap">
                    <SegmentedControl
                      name="reschedule-view"
                      legend="Calendar view"
                      visuallyHiddenLegend
                      value={calendarView}
                      onChange={(next) => {
                        setCalendarView(next);
                        setFetchSpec((prev) =>
                          next === "week"
                            ? {
                                mode: "week",
                                monday: getMondayOfWeek(currentDate),
                                key: prev.key + 1,
                              }
                            : {
                                mode: "month",
                                monthStr: getMonthStr(currentDate),
                                key: prev.key + 1,
                              },
                        );
                      }}
                      options={[
                        { value: "week", label: "Week" },
                        { value: "month", label: "Month" },
                      ]}
                    />
                    <div className="flex items-center gap-2.5">
                      <span className="font-heading text-[22px] leading-[1.1] text-heading">
                        {calendarView === "week"
                          ? weekMonthLabel
                          : formatMonthLabel(currentDate)}
                      </span>
                      <RoundNavButton
                        onClick={calendarView === "week" ? prevWeek : prevMonth}
                        disabled={calendarView === "week" ? disablePrevWeek : false}
                        label={calendarView === "week" ? "Previous week" : "Previous month"}
                        direction="prev"
                      />
                      <RoundNavButton
                        onClick={calendarView === "week" ? nextWeek : nextMonth}
                        disabled={calendarView === "week" ? disableNextWeek : false}
                        label={calendarView === "week" ? "Next week" : "Next month"}
                        direction="next"
                      />
                    </div>
                  </div>

                  {calendarView === "week" && weekData !== null && (
                    <RescheduleDayStrip
                      days={weekData.days}
                      selectedDate={currentDate}
                      todayStr={today}
                      currentLessonDate={lessonDateLA}
                      onDaySelect={handleDaySelect}
                    />
                  )}
                </div>

                {calendarView === "week" && weekData !== null && !isFetching && (
                  <div className="border-t border-border px-5 py-5 tablet:px-6 flex flex-col gap-4">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[18px] font-extrabold text-heading">
                        {dayHeading}
                      </span>
                      <span className="text-[13px] text-text-secondary">
                        Times are start times
                      </span>
                    </div>
                    <RescheduleTimeGroups
                      day={selectedDay}
                      durationMinutes={durationMinutes}
                      selectedStartsAt={selectedStartsAt}
                      currentLessonStartHHMM={
                        currentDate === lessonDateLA ? lessonStartHHMM : null
                      }
                      currentLessonDurationMinutes={lesson.durationMinutes}
                      onSlotClick={handleSlotClick}
                    />
                    <SlotLegend />
                  </div>
                )}

                {calendarView === "month" && monthData !== null && !isFetching && (
                  <div className="border-t border-border px-5 py-5 tablet:px-6">
                    <MonthGrid
                      monthStr={monthStr}
                      days={monthData.days.map((day) => ({
                        date: day.date,
                        dayState: day.dayState,
                        openCount: day.openCount,
                        totalCount: day.totalCount,
                      }))}
                      todayStr={today}
                      onDayClick={handleMonthDayClick}
                    />
                  </div>
                )}

                {isFetching && (
                  <div className="border-t border-border px-5 py-8 flex items-center justify-center gap-3 text-text-secondary">
                    <svg
                      className="animate-spin"
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      aria-hidden="true"
                    >
                      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                    </svg>
                    <span className="text-sm">Loading open times{"\u2026"}</span>
                  </div>
                )}

                {!isFetching && fetchError !== null && (
                  <div className="border-t border-border px-5 py-6 flex flex-col items-center gap-4">
                    <p className="text-sm text-text-secondary">{fetchError}</p>
                    <button
                      type="button"
                      onClick={() =>
                        setFetchSpec((spec) => ({ ...spec, key: spec.key + 1 }))
                      }
                      className="min-h-11 px-5 rounded-full border-2 border-button-outline text-button-outline text-sm font-bold transition-opacity hover:opacity-70 active:scale-[0.97]"
                    >
                      Retry
                    </button>
                  </div>
                )}
              </section>

              {rescheduleState.status === "error" && (
                <p
                  role="alert"
                  className="text-sm text-danger text-center"
                  data-testid="reschedule-form-error"
                >
                  {rescheduleState.message}
                </p>
              )}

              {/* Phone-only: keep-current-time link above the sticky bar */}
              <div className="tablet:hidden flex justify-center">
                <Link
                  href={`/dashboard/lessons/${lesson.id}`}
                  className="min-h-11 inline-flex items-center justify-center px-3 text-[15px] font-bold text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring rounded-md"
                >
                  Keep current time
                </Link>
              </div>
            </div>

            {/* ── Right column: Your change (tablet+ sidebar) ─────────── */}
            <aside className="hidden tablet:block desktop:sticky desktop:top-6">
              <section
                className="bg-surface-raised text-text border border-border rounded-card p-5"
                data-testid="reschedule-change-card"
              >
                <div className="text-xs font-extrabold tracking-[0.08em] text-text-secondary">
                  YOUR CHANGE
                </div>
                <div className="mt-3 px-3.5 py-3 rounded-[14px] border-2 border-dashed border-border">
                  <div className="text-xs font-extrabold text-text-secondary">
                    FROM
                  </div>
                  <div className="text-[15px] font-bold text-text-secondary line-through">
                    {oldFromLabel}
                  </div>
                </div>
                <div className="flex justify-center text-accent py-1.5">
                  <svg
                    aria-hidden="true"
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="rotate-90"
                  >
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </div>
                <div
                  className={`px-3.5 py-3 rounded-[14px] ${newToDateLabel ? "bg-surface-soft" : "border border-dashed border-border"}`}
                >
                  <div className="text-xs font-extrabold text-accent">TO</div>
                  {newToDateLabel && newToRangeLabel ? (
                    <>
                      <div className="font-heading text-[20px] leading-[1.1] text-heading">
                        {newToDateLabel}
                      </div>
                      <div className="text-[15px] text-text">
                        {newToRangeLabel}
                      </div>
                      {willNeedApproval && (
                        <span
                          data-testid="reschedule-approval-pill-sidebar"
                          className="mt-2 inline-flex items-center h-[22px] px-2.5 rounded-full bg-pill-manager-background text-pill-manager-text text-xs font-bold"
                        >
                          Jason will confirm this one
                        </span>
                      )}
                    </>
                  ) : (
                    <div className="text-[15px] text-text-secondary">
                      Pick a new time
                    </div>
                  )}
                </div>
                {insufficientBalance !== null ? (
                  <div
                    role="alert"
                    data-testid="reschedule-shortfall-sidebar"
                    className="mt-3 rounded-[12px] border border-danger/50 bg-danger/5 px-3 py-2.5 flex flex-col gap-1.5"
                  >
                    <p className="text-[13px] font-bold text-danger">
                      You need{" "}
                      <span
                        data-testid="reschedule-shortfall-amount-sidebar"
                        className="tabular-nums"
                      >
                        {formatDollars(insufficientBalance.shortfallCents)}
                      </span>{" "}
                      more for this change.
                    </p>
                    <Link
                      href="/account/balance"
                      data-testid="reschedule-shortfall-link-sidebar"
                      className="text-[13px] font-bold text-accent inline-flex items-center gap-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring rounded-md"
                    >
                      Buy lessons
                      <svg
                        aria-hidden="true"
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M9 6l6 6-6 6" />
                      </svg>
                    </Link>
                  </div>
                ) : (
                  <div
                    className="mt-3 text-[13px] text-text-secondary"
                    data-testid="reschedule-price-note"
                  >
                    {priceNote}
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleConfirm}
                  disabled={!canConfirm}
                  data-testid="reschedule-confirm-sidebar"
                  className="mt-3.5 w-full h-[52px] rounded-full bg-accent text-text-on-section text-base font-bold transition-[opacity,transform] active:scale-[0.97] motion-reduce:transform-none focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isRescheduling ? "Confirming\u2026" : "Confirm new time"}
                </button>
                <Link
                  href={`/dashboard/lessons/${lesson.id}`}
                  className="mt-2 flex items-center justify-center h-11 text-[15px] font-bold text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring rounded-md"
                >
                  Keep current time
                </Link>
              </section>
            </aside>
          </div>
        </div>
      </main>

      {/* Phone-only sticky summary bar */}
      <div
        role="region"
        aria-label="Reschedule summary"
        className="tablet:hidden sticky bottom-[calc(var(--tab-bar-height)_+_env(safe-area-inset-bottom,_0px))] z-30 -mx-[var(--page-padding)] bg-surface-raised text-text border-t border-border px-4 py-3"
        data-testid="reschedule-phone-bar"
      >
        <div className="flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="text-xs text-text-secondary line-through truncate">
              {oldFromLabel}
            </div>
            <div
              className={`text-base font-extrabold truncate ${newToDateLabel ? "text-heading" : "text-text-secondary"}`}
            >
              {newToDateLabel && newToRangeLabel
                ? `${newToDateLabel} \u00B7 ${formatSlotTime(selectedStartsAt as string)}`
                : "Pick a new time"}
            </div>
            {/* Shortfall message wins over price + approval copy: it's
                the one actionable thing the parent needs to see to move
                forward. Price/approval return once they've topped up and
                tried again. */}
            {insufficientBalance !== null ? (
              <div
                role="alert"
                data-testid="reschedule-shortfall-phone"
                className="text-xs font-bold text-danger truncate"
              >
                You need{" "}
                <span
                  data-testid="reschedule-shortfall-amount-phone"
                  className="tabular-nums"
                >
                  {formatDollars(insufficientBalance.shortfallCents)}
                </span>{" "}
                more.{" "}
                <Link
                  href="/account/balance"
                  data-testid="reschedule-shortfall-link-phone"
                  className="text-accent underline underline-offset-2"
                >
                  Buy lessons
                </Link>
              </div>
            ) : willNeedApproval && !hasPriceChange ? (
              <div
                data-testid="reschedule-approval-note-phone"
                className="text-xs text-pill-manager-text truncate"
              >
                Jason will confirm this one
              </div>
            ) : (
              <>
                <div
                  className="text-xs text-text-secondary truncate"
                  data-testid="reschedule-price-note-phone"
                >
                  {priceNote}
                </div>
                {willNeedApproval && hasPriceChange && (
                  <div
                    data-testid="reschedule-approval-note-phone"
                    className="text-xs text-pill-manager-text truncate"
                  >
                    Jason will confirm this one
                  </div>
                )}
              </>
            )}
          </div>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={!canConfirm}
            data-testid="reschedule-confirm-phone"
            className="flex-none h-[52px] px-6 rounded-full bg-accent text-text-on-section text-base font-bold transition-[opacity,transform] active:scale-[0.97] motion-reduce:transform-none focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isRescheduling ? "Confirming\u2026" : "Confirm"}
          </button>
        </div>
      </div>

      {/* Hidden forms + confirm dialogs */}
      <form
        id="reschedule-confirm-form"
        action={rescheduleFormAction}
        aria-hidden="true"
        className="sr-only"
      >
        <input type="hidden" name="lessonId" value={lesson.id} />
        <input type="hidden" name="oldStartsAt" value={lesson.startsAt} />
        <input type="hidden" name="newStartsAt" value={selectedStartsAt ?? ""} />
        <input type="hidden" name="durationMinutes" value={durationMinutes} />
        <input type="hidden" name="locationId" value={locationId} />
      </form>
      <form
        id="reschedule-cancel-form"
        action={cancelFormAction}
        aria-hidden="true"
        className="sr-only"
      >
        <input type="hidden" name="lessonId" value={lesson.id} />
      </form>

      <ConfirmDialog
        dialogRef={confirmDialogRef}
        title="Confirm new time?"
        description={rescheduleDescription}
        formId="reschedule-confirm-form"
        confirmLabel="Confirm new time"
        isPending={isRescheduling}
        {...(rescheduleState.status === "error"
          ? { errorMessage: rescheduleState.message }
          : {})}
        onCancel={() => confirmDialogRef.current?.close()}
      >
        <ReschedulePriceDiff
          lesson={lesson}
          newDurationMinutes={durationMinutes}
          testid="parent-reschedule-price-diff"
        />
      </ConfirmDialog>

      <ConfirmDialog
        dialogRef={cancelDialogRef}
        title="Cancel this lesson?"
        description={cancelDescription}
        formId="reschedule-cancel-form"
        confirmLabel="Cancel lesson"
        confirmDanger
        cancelLabel="Keep it"
        isPending={isCanceling}
        {...(cancelState.status === "error"
          ? { errorMessage: cancelState.message }
          : {})}
        onCancel={() => cancelDialogRef.current?.close()}
      />
    </>
  );
}

// ── Inline legend ─────────────────────────────────────────────────────────────

// Local legend for the mock's four-key row (Open / Your new time /
// Current lesson / Taken). Inline here so the shared coach-side
// RescheduleLegend keeps its existing five-key shape.
function SlotLegend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-text-secondary">
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className="inline-block w-[14px] h-[14px] rounded-[5px] bg-surface-soft"
        />
        Open
      </span>
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className="inline-block w-[14px] h-[14px] rounded-[5px] bg-heading"
        />
        Your new time
      </span>
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className="inline-block w-[14px] h-[14px] rounded-[5px] border-2 border-dashed border-accent"
        />
        Current lesson
      </span>
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className="inline-block w-[14px] h-[14px] rounded-[5px] border border-dashed border-border"
        />
        <span className="line-through">Taken</span>
      </span>
    </div>
  );
}

// ── Round nav button (prev/next circle) ──────────────────────────────────────

function RoundNavButton({
  onClick,
  disabled,
  label,
  direction,
}: {
  onClick: () => void;
  disabled: boolean;
  label: string;
  direction: "prev" | "next";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="w-11 h-11 rounded-full border border-border flex items-center justify-center text-heading transition-colors hover:bg-surface-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:opacity-40 disabled:cursor-not-allowed"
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
        {direction === "prev" ? (
          <path d="M15 6l-6 6 6 6" />
        ) : (
          <path d="M9 6l6 6-6 6" />
        )}
      </svg>
    </button>
  );
}

// ── Price note computation ───────────────────────────────────────────────────

// Returns the muted one-liner shown under the "TO" tile / in the phone
// sticky bar. The delta mirrors the server's reprice math (ADR 043 §4,
// apps/api/src/routes/lessons.ts:2174-2199): on a duration change, the
// API refunds the outstanding `lesson_charge` and writes a NEW charge
// pro-rated from the stored amount, never recomputed at the current
// priceForLesson rate card. So we also pro-rate here — `priceForLesson`
// is not the source of truth for existing lessons, since a family on
// `always_charge_one_kid_rate` or a pre-change rate card can have an
// outstanding charge that doesn't match today's card. Pro-rating from
// `oldChargeCents` keeps the displayed delta identical to what the API
// will actually move.
//
// Package families (Cannonball / Deep End) are unaffected: the discount
// is on the top-up purchase, not the per-lesson charge. The stored
// charge is still full rate, so the delta comes out the same.
//
// Cases:
//   - "Same pool and length, so no change to the price." — neither changed.
//   - "Same length, pool only." — pool only; price is not pool-dependent.
//   - "N min adds $X." / "N min saves $X." — length changed with an
//     outstanding charge.
//   - "N min changes the price." — length changed on a free/legacy
//     lesson with no outstanding charge (API applies no money move).
function computePriceNote(args: {
  durationUnchanged: boolean;
  locationUnchanged: boolean;
  oldDurationMinutes: 30 | 45 | 60;
  newDurationMinutes: 30 | 45 | 60;
  oldChargeCents: number | null;
}): string {
  const {
    durationUnchanged,
    locationUnchanged,
    oldDurationMinutes,
    newDurationMinutes,
    oldChargeCents,
  } = args;
  if (durationUnchanged && locationUnchanged) {
    return "Same pool and length, so no change to the price.";
  }
  if (durationUnchanged) {
    return "Same length, pool only.";
  }
  if (oldChargeCents === null || oldChargeCents <= 0) {
    return `${newDurationMinutes} min changes the price.`;
  }
  // Pro-rate the stored charge to the new length — matches the API.
  const newChargeCents = Math.round(
    (Math.abs(oldChargeCents) * newDurationMinutes) / oldDurationMinutes,
  );
  const delta = newChargeCents - Math.abs(oldChargeCents);
  if (delta === 0) return "Same length tier, so no change to the price.";
  if (delta > 0) {
    return `${newDurationMinutes} min adds ${formatDollars(delta)}.`;
  }
  return `${newDurationMinutes} min saves ${formatDollars(-delta)}.`;
}

// Price-diff preview inside the confirm-reschedule dialog. Mirrors the
// server-side reprice math (pro-ration from the stored charge) so the
// dialog never promises a dollar move the API won't actually make.
function ReschedulePriceDiff({
  lesson,
  newDurationMinutes,
  testid,
}: {
  lesson: UpcomingLesson;
  newDurationMinutes: 30 | 45 | 60;
  testid: string;
}) {
  if (newDurationMinutes === lesson.durationMinutes) return null;
  if (
    typeof lesson.chargeAmountCents !== "number" ||
    lesson.chargeAmountCents <= 0
  ) {
    return null;
  }
  const oldCharge = Math.abs(lesson.chargeAmountCents);
  const newChargeCents = Math.round(
    (oldCharge * newDurationMinutes) / lesson.durationMinutes,
  );
  const deltaCents = newChargeCents - oldCharge;
  if (deltaCents === 0) return null;
  return (
    <p className="text-sm text-text leading-relaxed" data-testid={testid}>
      {deltaCents > 0 ? (
        <>
          <span className="font-semibold">{formatDollars(deltaCents)}</span> more
          will come from your balance.
        </>
      ) : (
        <>
          <span className="font-semibold">{formatDollars(-deltaCents)}</span> will
          go back to your balance.
        </>
      )}
    </p>
  );
}

