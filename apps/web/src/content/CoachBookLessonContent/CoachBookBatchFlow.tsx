"use client";

// Coach Multiple + Weekly booking flow. Mirrors the parent batch flow on
// /dashboard/book (tap slots on the week calendar, running total in the
// bottom bar, review step with flagged picks) but POSTs to the coach
// batch endpoints and threads the three coach differences:
//   - no 16-hour notice; same-day allowed (bypassNotice on the range fetch)
//   - a "Charge balance / Free lessons" choice for the whole batch, with
//     the "Family is short by $X" banner in the Review sheet
//   - per-lesson pool shown in Review with the "Egret → Swallows (closed
//     this day)" marker when the resolver swaps
//
// Reuses the parent's WeekNav + WeekGrid + PhoneDayStrip + PhoneTimeList
// + Legend + useWeekPrefetch + batchHelpers directly. Parent batch logic
// (balance resume, policy redirects, InsufficientBalanceModal) is NOT
// reused — it's parent-only and stays in BookCalendarContent.

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import type {
  BatchConflictPick,
  BatchPatternPair,
  CoachBatchPreviewBody,
  CoachBatchPreviewPick,
  CoachBatchSubmitBody,
  CoachChargeType,
  CoachHouseholdSearchResult,
  LessonDurationMinutes,
  LessonLocation,
  PoolClosure,
  PoolClosureYearly,
  WeekAvailabilityResponse,
} from "@swim-app/shared";
import {
  BATCH_LESSON_MAX,
  BATCH_LESSON_MIN,
  LESSON_DURATION_MINUTES,
  closureCoversDate,
  priceForLesson,
  resolveDefaultPool,
  yearlyClosureCoversDate,
} from "@swim-app/shared";

import WeekGrid from "@/content/BookCalendarContent/WeekGrid";
import PhoneDayStrip from "@/content/BookCalendarContent/PhoneDayStrip";
import PhoneTimeList from "@/content/BookCalendarContent/PhoneTimeList";
import WeekNav, { type WeekNavDot } from "@/content/BookCalendarContent/WeekNav";
import Legend from "@/content/BookCalendarContent/Legend";
import {
  addDaysToDateStr,
  formatDayLabel,
  getMondayOfWeek,
  maxBookableDateLA,
} from "@/content/BookCalendarContent/helpers";
import { useWeekPrefetch } from "@/content/BookCalendarContent/useWeekPrefetch";
import {
  findPickContainingSlot,
  formatLaDisplay,
  formatLaTime,
  laIsoWeekday,
  laTimeOfDay,
  pickReasonCopy,
  type MultiplePick,
  type PickWithDuration,
} from "@/content/BookCalendarContent/batchHelpers";

import {
  fetchCoachRangeAction,
  previewCoachBatchAction,
  submitCoachBatchAction,
} from "./actions";
import { activeSwimmers, buildLocationOptions, todayLA } from "./helpers";

export type CoachBatchMode = "manual" | "weekly";

interface Props {
  mode: CoachBatchMode;
  household: CoachHouseholdSearchResult;
  initialSwimmerIds: string[];
  namedPools: LessonLocation[];
  homePools: LessonLocation[];
  defaultLocationId: string | null;
  oneOffClosures: PoolClosure[];
  yearlyClosures: PoolClosureYearly[];
  onBack: () => void;
  onBooked: (result: { batchId: string; lessonCount: number }) => void;
}

const WEEKDAY_SHORT: readonly string[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function formatMoney(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}$${(abs / 100).toFixed(2)}`;
}

function laDateFromIso(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export default function CoachBookBatchFlow({
  mode,
  household,
  initialSwimmerIds,
  namedPools,
  homePools,
  defaultLocationId,
  oneOffClosures,
  yearlyClosures,
  onBack,
  onBooked,
}: Props) {
  const today = todayLA();
  const todayMondayStr = useMemo(() => getMondayOfWeek(today), [today]);

  const locationOptions = useMemo(
    () => buildLocationOptions(household, namedPools, homePools),
    [household, namedPools, homePools],
  );

  const [locationId, setLocationId] = useState<string | null>(() => {
    if (defaultLocationId && locationOptions.some((option) => option.id === defaultLocationId)) {
      return defaultLocationId;
    }
    return locationOptions[0]?.id ?? null;
  });
  const [pickedByUser, setPickedByUser] = useState(false);
  const [durationMinutes, setDurationMinutes] = useState<LessonDurationMinutes>(30);
  const [swimmerIds, setSwimmerIds] = useState<string[]>(initialSwimmerIds.slice(0, 4));
  const [mondayStr, setMondayStr] = useState<string>(todayMondayStr);
  const [selectedPhoneDay, setSelectedPhoneDay] = useState<string>(today);
  const [initialWeekSettled, setInitialWeekSettled] = useState(false);

  // Multiple-mode picks: each pick captures its own duration + swimmers
  // at tap time (ADR 030 phase 2). Weekly-mode pattern: each (weekday,
  // time, duration, swimmers) entry seeds the N-week expansion.
  const [multiplePicks, setMultiplePicks] = useState<MultiplePick[]>([]);
  const [pattern, setPattern] = useState<BatchPatternPair[]>([]);
  const [weeks, setWeeks] = useState<number>(6);
  const [weeklyStartDate, setWeeklyStartDate] = useState<string>("");

  const [weekData, setWeekData] = useState<WeekAvailabilityResponse | null>(null);
  const [isFetching, startFetching] = useTransition();
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  // Review + submit
  const [reviewPicks, setReviewPicks] = useState<CoachBatchPreviewPick[] | null>(null);
  const [reviewMeta, setReviewMeta] = useState<{
    totalCents: number;
    balanceCents: number;
    insufficientBalance: boolean;
    shortfallCents?: number;
  } | null>(null);
  const [chargeType, setChargeType] = useState<CoachChargeType>("balance");
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [skippedIndexes, setSkippedIndexes] = useState<Set<number>>(new Set());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitConflicts, setSubmitConflicts] = useState<BatchConflictPick[]>([]);

  const bookingMaxAdvanceWeeks = weekData?.bookingMaxAdvanceWeeks ?? 10;
  const maxAdvanceDateLA = useMemo(
    () => maxBookableDateLA(bookingMaxAdvanceWeeks, Date.now()),
    [bookingMaxAdvanceWeeks],
  );
  const nextMondayStr = addDaysToDateStr(mondayStr, 7);
  const prevMondayStr = addDaysToDateStr(mondayStr, -7);
  const disableNextWeek = nextMondayStr > maxAdvanceDateLA;
  const disablePrevWeek = prevMondayStr < todayMondayStr;

  const weekMondays = useMemo(() => {
    const list: string[] = [];
    let monday = todayMondayStr;
    while (monday <= maxAdvanceDateLA) {
      list.push(monday);
      monday = addDaysToDateStr(monday, 7);
    }
    return list;
  }, [todayMondayStr, maxAdvanceDateLA]);

  const weekPrefetch = useWeekPrefetch({
    windowStart: todayMondayStr,
    windowEnd: maxAdvanceDateLA,
    fetchWeek: useCallback(
      (monday: string) => {
        if (locationId === null) return Promise.resolve(null);
        return fetchCoachRangeAction({
          date: monday,
          durationMinutes,
          locationId,
        });
      },
      [locationId, durationMinutes],
    ),
  });

  useEffect(() => {
    if (locationId === null) return;
    setFetchError(null);
    const cached = weekPrefetch.readFromCache(mondayStr);
    if (cached !== null) setWeekData(cached);
    const fetchEpoch = weekPrefetch.beginFetch();
    startFetching(async () => {
      const result = await fetchCoachRangeAction({
        date: mondayStr,
        durationMinutes,
        locationId,
      });
      if (result === null) {
        setFetchError("Could not load availability. Try again.");
        return;
      }
      setWeekData(result);
      weekPrefetch.onWeekFetched(mondayStr, result, fetchEpoch);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mondayStr, durationMinutes, locationId, retryTick]);

  const weekDots = useMemo<WeekNavDot[]>(() => {
    return weekMondays.map((weekMonday) => {
      const hasOpenValue = weekPrefetch.hasOpenByMonday.get(weekMonday);
      return {
        mondayStr: weekMonday,
        ...(hasOpenValue !== undefined && { hasOpen: hasOpenValue }),
      };
    });
  }, [weekMondays, weekPrefetch.hasOpenByMonday]);

  // Auto-jump to the first week that has an open slot on mount. Any
  // manual nav sets initialWeekSettled so the user's choice sticks.
  useEffect(() => {
    if (initialWeekSettled) return;
    const currentHasOpen = weekPrefetch.hasOpenByMonday.get(mondayStr);
    if (currentHasOpen === undefined) return;
    if (currentHasOpen === true) {
      setInitialWeekSettled(true);
      return;
    }
    const nextOpenMonday = weekMondays.find((monday) => {
      if (monday <= mondayStr) return false;
      return weekPrefetch.hasOpenByMonday.get(monday) === true;
    });
    if (nextOpenMonday !== undefined) {
      setMondayStr(nextOpenMonday);
      setInitialWeekSettled(true);
    }
  }, [initialWeekSettled, mondayStr, weekMondays, weekPrefetch.hasOpenByMonday]);

  const resolvablePools = useMemo(
    () =>
      locationOptions.map((option) => ({
        id: option.id,
        isActive: true,
        isHomePool: option.isHomePool,
        isDefaultHomePool: option.isDefaultHomePool,
        priority: option.priority ?? 999,
      })),
    [locationOptions],
  );
  const defaultForDate = useMemo(
    () =>
      resolveDefaultPool({
        pools: resolvablePools,
        oneOffClosures,
        yearlyClosures,
        forDateLA: mondayStr,
      }),
    [resolvablePools, oneOffClosures, yearlyClosures, mondayStr],
  );
  const closedLocationIds = useMemo(() => {
    const set = new Set<string>();
    for (const closure of oneOffClosures) {
      if (closureCoversDate(closure, mondayStr)) set.add(closure.locationId);
    }
    for (const closure of yearlyClosures) {
      if (yearlyClosureCoversDate(closure, mondayStr)) set.add(closure.locationId);
    }
    return set;
  }, [oneOffClosures, yearlyClosures, mondayStr]);

  useEffect(() => {
    if (pickedByUser) return;
    if (defaultForDate === null) return;
    if (defaultForDate === locationId) return;
    weekPrefetch.reset();
    setLocationId(defaultForDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultForDate, pickedByUser]);

  function handleLocationChange(id: string) {
    weekPrefetch.reset();
    setLocationId(id);
    setPickedByUser(true);
  }

  function handleDurationChange(next: LessonDurationMinutes) {
    weekPrefetch.reset();
    setDurationMinutes(next);
  }

  function handleWeekPrev() {
    setMondayStr(addDaysToDateStr(mondayStr, -7));
    setInitialWeekSettled(true);
  }
  function handleWeekNext() {
    setMondayStr(addDaysToDateStr(mondayStr, 7));
    setInitialWeekSettled(true);
  }
  function handleJumpToMonday(monday: string) {
    if (monday === mondayStr) return;
    setMondayStr(monday);
    setInitialWeekSettled(true);
  }

  function toggleSwimmer(id: string) {
    setSwimmerIds((current) => {
      if (current.includes(id)) return current.filter((s) => s !== id);
      if (current.length >= 4) return current;
      return [...current, id];
    });
  }

  // Slot tap: Multiple adds / removes a pick; Weekly adds / removes a
  // (weekday, time) pattern entry. Mirrors parent's handleSlotClick.
  function handleSlotClick(slot: { startsAt: string; state: string }) {
    if (mode === "manual") {
      const containing = findPickContainingSlot(slot.startsAt, multiplePicks);
      if (containing !== null) {
        setMultiplePicks((current) =>
          current.filter((pick) => pick.startsAt !== containing.startsAt),
        );
        return;
      }
      if (slot.state !== "available") return;
      if (swimmerIds.length === 0) return;
      setMultiplePicks((current) => {
        if (current.length >= BATCH_LESSON_MAX) return current;
        const next: MultiplePick[] = [
          ...current,
          { startsAt: slot.startsAt, durationMinutes, swimmerIds: [...swimmerIds] },
        ];
        return next.sort((a, b) =>
          a.startsAt < b.startsAt ? -1 : a.startsAt > b.startsAt ? 1 : 0,
        );
      });
      return;
    }
    // weekly
    const containing = findPickContainingSlot(slot.startsAt, plannedWeeklyPicks);
    if (containing !== null) {
      const containingWeekday = laIsoWeekday(containing.startsAt);
      const containingTime = laTimeOfDay(containing.startsAt);
      const nextPattern = pattern.filter(
        (pair) =>
          !(pair.weekday === containingWeekday && pair.timeOfDay === containingTime),
      );
      setPattern(nextPattern);
      if (nextPattern.length === 0) setWeeklyStartDate("");
      return;
    }
    if (slot.state !== "available") return;
    if (swimmerIds.length === 0) return;
    const weekday = laIsoWeekday(slot.startsAt);
    const timeOfDay = laTimeOfDay(slot.startsAt);
    const key = `${weekday}@${timeOfDay}`;
    const laDate = laDateFromIso(slot.startsAt);
    setWeeklyStartDate((currentStart) =>
      currentStart === "" || currentStart > laDate ? laDate : currentStart,
    );
    const existingIndex = pattern.findIndex(
      (pair) => `${pair.weekday}@${pair.timeOfDay}` === key,
    );
    if (existingIndex >= 0) {
      const nextPattern = pattern.filter((_pair, index) => index !== existingIndex);
      setPattern(nextPattern);
      if (nextPattern.length === 0) setWeeklyStartDate("");
      return;
    }
    setPattern((current) => [
      ...current,
      { weekday, timeOfDay, durationMinutes, swimmerIds: [...swimmerIds] },
    ]);
  }

  // Expand weekly pattern into { startsAt, durationMinutes } entries for
  // display as "planned" dashed slots on the calendar.
  const plannedWeeklyPicks: PickWithDuration[] = useMemo(() => {
    if (mode !== "weekly") return [];
    if (pattern.length === 0 || !weeklyStartDate) return [];
    const list: PickWithDuration[] = [];
    for (let w = 0; w < weeks; w++) {
      for (const pair of pattern) {
        const mondayOfSeries = getMondayOfWeek(weeklyStartDate);
        const dayOffset = (pair.weekday - 1 + w * 7);
        const laDate = addDaysToDateStr(mondayOfSeries, dayOffset);
        const startsAt = new Date(`${laDate}T${pair.timeOfDay}:00`).toISOString();
        list.push({ startsAt, durationMinutes: pair.durationMinutes });
      }
    }
    return list;
  }, [mode, pattern, weeklyStartDate, weeks]);

  const pickStartsSet = useMemo(() => {
    if (mode === "manual") return new Set(multiplePicks.map((p) => p.startsAt));
    return new Set(plannedWeeklyPicks.map((p) => p.startsAt));
  }, [mode, multiplePicks, plannedWeeklyPicks]);

  // Running totals for the sticky bottom bar.
  const totalPickCount = mode === "manual" ? multiplePicks.length : plannedWeeklyPicks.length;
  const totalPriceCents = useMemo(() => {
    if (mode === "manual") {
      return multiplePicks.reduce(
        (sum, pick) =>
          sum +
          priceForLesson(
            pick.durationMinutes,
            Math.max(1, Math.min(4, pick.swimmerIds.length)) as 1 | 2 | 3 | 4,
          ),
        0,
      );
    }
    let sum = 0;
    for (const pair of pattern) {
      const perLesson = priceForLesson(
        pair.durationMinutes,
        Math.max(1, Math.min(4, pair.swimmerIds.length)) as 1 | 2 | 3 | 4,
      );
      sum += perLesson * weeks;
    }
    return sum;
  }, [mode, multiplePicks, pattern, weeks]);

  function clearReview() {
    setReviewPicks(null);
    setReviewMeta(null);
    setPreviewError(null);
    setSubmitError(null);
    setSubmitConflicts([]);
    setSkippedIndexes(new Set());
  }

  function buildPreviewBody(): CoachBatchPreviewBody | null {
    if (locationId === null) return null;
    if (mode === "manual") {
      if (multiplePicks.length < BATCH_LESSON_MIN) return null;
      if (multiplePicks.some((p) => p.swimmerIds.length === 0)) return null;
      return {
        mode: "manual" as const,
        householdId: household.householdId,
        locationId,
        picks: multiplePicks.map((pick) => ({
          startsAt: pick.startsAt,
          durationMinutes: pick.durationMinutes,
          swimmerIds: pick.swimmerIds,
        })),
        chargeType,
      };
    }
    if (pattern.length === 0 || !weeklyStartDate) return null;
    if (weeks < 1 || weeks > BATCH_LESSON_MAX) return null;
    return {
      mode: "weekly" as const,
      householdId: household.householdId,
      locationId,
      pattern,
      startDate: weeklyStartDate,
      weeks,
      chargeType,
    };
  }

  async function handleOpenReview() {
    const body = buildPreviewBody();
    if (body === null) return;
    setIsPreviewLoading(true);
    setPreviewError(null);
    const result = await previewCoachBatchAction(body);
    setIsPreviewLoading(false);
    if (result.kind === "error") {
      setPreviewError(result.message);
      return;
    }
    setReviewPicks(result.data.picks);
    setReviewMeta({
      totalCents: result.data.totalCents,
      balanceCents: result.data.balanceCents,
      insufficientBalance: result.data.insufficientBalance,
      ...(result.data.shortfallCents !== undefined
        ? { shortfallCents: result.data.shortfallCents }
        : {}),
    });
    setSkippedIndexes(new Set());
  }

  async function handleSubmit() {
    if (!reviewPicks || !reviewMeta || locationId === null) return;
    const body = buildPreviewBody();
    if (body === null) return;
    const confirmedPoolMoves = reviewPicks
      .filter((pick) => pick.poolMoved && !skippedIndexes.has(pick.index))
      .map((pick) => ({
        pickIndex: pick.index,
        resolvedLocationId: pick.resolvedLocationId,
      }));
    const skips = mode === "weekly" ? [...skippedIndexes] : [];
    // For Multiple, skipping means removing from the submission entirely.
    const submitBody: CoachBatchSubmitBody =
      body.mode === "manual"
        ? {
            mode: "manual" as const,
            householdId: body.householdId,
            locationId: body.locationId,
            picks: body.picks.filter((_pick, index) => !skippedIndexes.has(index)),
            chargeType,
            confirmedPoolMoves,
          }
        : {
            mode: "weekly" as const,
            householdId: body.householdId,
            locationId: body.locationId,
            pattern: body.pattern,
            startDate: body.startDate,
            weeks: body.weeks,
            overrides: [],
            skips,
            chargeType,
            confirmedPoolMoves,
          };
    setIsSubmitting(true);
    setSubmitError(null);
    setSubmitConflicts([]);
    const result = await submitCoachBatchAction(submitBody);
    setIsSubmitting(false);
    if (result.kind === "created") {
      onBooked({ batchId: result.data.batchId, lessonCount: result.data.lessonIds.length });
      clearReview();
      setMultiplePicks([]);
      setPattern([]);
      setWeeklyStartDate("");
      return;
    }
    if (result.kind === "insufficient_balance") {
      setChargeType("balance");
      setReviewMeta({
        totalCents: result.priceCents,
        balanceCents: result.balanceCents,
        insufficientBalance: true,
        shortfallCents: result.shortfallCents,
      });
      setSubmitError(
        `Family is short by ${formatMoney(result.shortfallCents)}. Switch to Free lessons.`,
      );
      return;
    }
    if (result.kind === "picks_conflict") {
      setSubmitConflicts(result.conflicts);
      setSubmitError(
        `${result.conflicts.length} ${result.conflicts.length === 1 ? "pick is" : "picks are"} no longer available. Skip them or go back to adjust.`,
      );
      return;
    }
    setSubmitError(result.message);
  }

  // Pool display map for the Review sheet.
  const poolById = useMemo(() => {
    const map = new Map<string, string>();
    for (const option of locationOptions) map.set(option.id, option.name);
    return map;
  }, [locationOptions]);

  const selectedPhoneDayData =
    weekData?.days.find((day) => day.date === selectedPhoneDay) ?? null;

  const activeChip = "bg-accent text-on-accent border-accent";
  const inactiveChip = "border-border text-text hover:bg-surface-soft";

  const swimmers = activeSwimmers(household);

  const canPreview =
    mode === "manual"
      ? multiplePicks.length > 0 && swimmerIds.length > 0 && locationId !== null
      : pattern.length > 0 && weeks > 0 && weeklyStartDate !== "" && locationId !== null;

  const showReview = reviewPicks !== null && reviewMeta !== null;
  const activePicks = showReview
    ? reviewPicks!.filter((pick) => !skippedIndexes.has(pick.index))
    : [];
  const availableActivePicks = activePicks.filter((pick) => pick.state === "available");
  const canSubmit =
    showReview &&
    availableActivePicks.length === activePicks.length &&
    activePicks.length > 0 &&
    !(chargeType === "balance" && reviewMeta!.insufficientBalance) &&
    !isSubmitting;
  const effectiveTotal = showReview
    ? activePicks.reduce((sum, pick) => sum + pick.priceCents, 0)
    : 0;
  const effectiveShortfall = showReview
    ? Math.max(0, effectiveTotal - reviewMeta!.balanceCents)
    : 0;

  return (
    <div className="flex flex-col gap-5">
      {/* Config row: pool + duration + swimmers chips for new picks */}
      <div className="flex flex-col gap-4 rounded-card border border-border p-4">
        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide">
            Pool
          </p>
          <div className="flex flex-wrap gap-2">
            {locationOptions.map((option) => {
              const isActive = option.id === locationId;
              const isClosed = closedLocationIds.has(option.id);
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => handleLocationChange(option.id)}
                  aria-pressed={isActive}
                  disabled={isClosed}
                  className={`min-h-[40px] px-4 rounded-button border text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none active:scale-[0.97] inline-flex items-center gap-2 ${
                    isActive ? activeChip : inactiveChip
                  } ${isClosed ? "opacity-50 cursor-not-allowed" : ""}`}
                >
                  {option.name}
                  {option.isHomePool && (
                    <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
                      Home pool
                    </span>
                  )}
                  {isClosed && (
                    <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
                      Closed
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide">
            Length (new picks)
          </p>
          <div className="flex flex-wrap gap-2">
            {LESSON_DURATION_MINUTES.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => handleDurationChange(option)}
                aria-pressed={option === durationMinutes}
                className={`min-h-[40px] px-4 rounded-button border text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none active:scale-[0.97] ${
                  option === durationMinutes ? activeChip : inactiveChip
                }`}
              >
                {option} min
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide">
            Swimmers (new picks)
          </p>
          <div className="flex flex-wrap gap-2">
            {swimmers.map((swimmer) => {
              const isActive = swimmerIds.includes(swimmer.id);
              return (
                <button
                  key={swimmer.id}
                  type="button"
                  onClick={() => toggleSwimmer(swimmer.id)}
                  aria-pressed={isActive}
                  className={`min-h-[40px] px-4 rounded-button border text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none active:scale-[0.97] ${
                    isActive ? activeChip : inactiveChip
                  }`}
                >
                  {swimmer.firstName}
                </button>
              );
            })}
          </div>
          {swimmerIds.length === 0 && (
            <p className="text-xs text-text-secondary">
              Pick at least one swimmer before tapping slots.
            </p>
          )}
        </div>

        {mode === "weekly" && pattern.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide">
              Weeks
            </p>
            <input
              type="number"
              min={1}
              max={BATCH_LESSON_MAX}
              value={weeks}
              onChange={(event) => setWeeks(Math.max(1, Math.min(BATCH_LESSON_MAX, Number(event.target.value) || 1)))}
              className="h-11 w-24 px-3 rounded-button border border-border bg-background text-text text-sm focus:outline focus:outline-2 focus:outline-focus-ring"
            />
            <p className="text-xs text-text-secondary">
              Pattern: {pattern.map((pair) => `${WEEKDAY_SHORT[pair.weekday - 1]} ${formatLaTime(`2026-01-01T${pair.timeOfDay}:00Z`)} · ${pair.durationMinutes}m`).join(", ")}
            </p>
          </div>
        )}
      </div>

      {/* Calendar */}
      <section
        aria-label="Calendar"
        className="rounded-card border border-border bg-background p-4 tablet:p-5 flex flex-col gap-4"
      >
        <WeekNav
          mondayStr={mondayStr}
          onPrev={handleWeekPrev}
          onNext={handleWeekNext}
          todayStr={today}
          disablePrev={disablePrevWeek}
          disableNext={disableNextWeek}
          dots={{ weeks: weekDots, onJump: handleJumpToMonday }}
        />
        {locationId === null && (
          <p className="text-sm text-text-secondary py-6 text-center" role="status">
            Pick a pool to see available times.
          </p>
        )}
        {locationId !== null && isFetching && (
          <p className="text-sm text-text-secondary py-6 text-center">
            Loading availability…
          </p>
        )}
        {locationId !== null && !isFetching && fetchError !== null && (
          <div className="flex flex-col items-center gap-3 py-6">
            <p className="text-sm text-text-secondary">{fetchError}</p>
            <button
              type="button"
              onClick={() => setRetryTick((tick) => tick + 1)}
              className="min-h-[44px] px-5 rounded-button border-2 border-button-outline text-button-outline text-sm font-semibold"
            >
              Retry
            </button>
          </div>
        )}
        {locationId !== null && !isFetching && fetchError === null && weekData !== null && (
          <>
            <div className="hidden tablet:grid grid-cols-7 gap-1 w-full">
              {Array.from({ length: 7 }, (_, index) => (
                <div
                  key={index}
                  className="text-center text-xs text-text-secondary py-2"
                >
                  {formatDayLabel(addDaysToDateStr(mondayStr, index))}
                </div>
              ))}
            </div>
            <div className="hidden tablet:block">
              <WeekGrid
                days={weekData.days}
                durationMinutes={durationMinutes}
                selectedStartsAt={null}
                plannedStartsAtSet={pickStartsSet}
                todayStr={today}
                onSlotClick={handleSlotClick}
              />
            </div>
            <div className="tablet:hidden flex flex-col gap-4">
              <PhoneDayStrip
                days={weekData.days}
                selectedDayDate={selectedPhoneDay}
                todayStr={today}
                onDaySelect={setSelectedPhoneDay}
              />
              <PhoneTimeList
                day={selectedPhoneDayData}
                durationMinutes={durationMinutes}
                selectedStartsAt={null}
                plannedStartsAtSet={pickStartsSet}
                onSlotClick={handleSlotClick}
              />
            </div>
            <Legend />
          </>
        )}
      </section>

      {/* Sticky bottom bar — running total + Preview button */}
      <div className="sticky bottom-[calc(var(--tab-bar-height)_+_env(safe-area-inset-bottom,_0px)_+_1rem)] tablet:bottom-4 z-10 flex items-center justify-between gap-3 rounded-card border border-border bg-background px-4 py-3 shadow-sm">
        <div className="flex flex-col gap-0.5">
          <p className="text-sm font-semibold text-text">
            {totalPickCount} {totalPickCount === 1 ? "lesson" : "lessons"}
            {totalPickCount > 0 ? ` · ${formatMoney(totalPriceCents)}` : ""}
          </p>
          <p className="text-xs text-text-secondary">
            {mode === "manual" ? "Tap slots to add" : "Tap a slot to seed the weekly pattern"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] px-4 rounded-button border-2 border-button-outline text-button-outline text-sm font-semibold"
          >
            Back
          </button>
          <button
            type="button"
            onClick={handleOpenReview}
            disabled={!canPreview || isPreviewLoading}
            className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-button bg-button-primary-background text-button-primary-text text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isPreviewLoading ? "Loading…" : "Review"}
          </button>
        </div>
      </div>

      {previewError !== null && (
        <p role="alert" className="text-sm text-danger text-center">
          {previewError}
        </p>
      )}

      {/* Review sheet */}
      {showReview && reviewMeta !== null && reviewPicks !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Review booking"
          className="fixed inset-0 z-50 flex items-end tablet:items-center justify-center bg-black/40 p-0 tablet:p-6"
        >
          <div className="flex flex-col gap-4 w-full tablet:max-w-2xl max-h-[calc(100vh-env(safe-area-inset-bottom,0px))] overflow-y-auto rounded-t-card tablet:rounded-card bg-background border border-border p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-heading text-xl text-heading">Review</h2>
              <button
                type="button"
                onClick={clearReview}
                className="text-sm font-semibold text-text-secondary hover:text-text min-h-[44px] px-2"
                disabled={isSubmitting}
              >
                Close
              </button>
            </div>
            <p className="text-sm text-text-secondary">
              {activePicks.length === reviewPicks.length
                ? `${activePicks.length} ${activePicks.length === 1 ? "lesson" : "lessons"} to book.`
                : `${activePicks.length} of ${reviewPicks.length} will be booked. Skip picks you don't want.`}
            </p>

            <ul className="flex flex-col gap-2">
              {reviewPicks.map((pick) => {
                const isSkipped = skippedIndexes.has(pick.index);
                const conflict = submitConflicts.find((c) => c.index === pick.index);
                const movedTo = pick.poolMoved ? poolById.get(pick.resolvedLocationId) : null;
                const fromPool = locationId ? poolById.get(locationId) : null;
                const stateCopy =
                  pick.state === "available"
                    ? null
                    : pickReasonCopy(pick.state, weekData?.bookingMinAdvanceHours ?? null);
                return (
                  <li
                    key={pick.index}
                    className={`flex flex-col gap-1 rounded-card border px-3 py-2 ${
                      isSkipped
                        ? "border-dashed border-border opacity-60"
                        : pick.state === "available"
                          ? "border-border bg-surface-soft"
                          : "border-danger bg-danger/5"
                    }`}
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-text">
                        {formatLaDisplay(pick.startsAt)}
                      </span>
                      <span className="text-xs text-text-secondary">
                        {pick.durationMinutes} min · {formatMoney(pick.priceCents)}
                      </span>
                    </div>
                    <div className="text-xs text-text-secondary">
                      Pool:{" "}
                      {movedTo
                        ? `${fromPool ?? ""} to ${movedTo} (closed this day)`
                        : poolById.get(pick.resolvedLocationId) ?? fromPool ?? ""}
                    </div>
                    {stateCopy !== null && (
                      <div className="text-xs text-danger font-semibold">{stateCopy}</div>
                    )}
                    {conflict !== undefined && (
                      <div className="text-xs text-danger">
                        Submit rejected: {conflict.reason ?? conflict.state}
                      </div>
                    )}
                    {pick.state !== "available" && mode === "weekly" && !isSkipped && (
                      <button
                        type="button"
                        onClick={() =>
                          setSkippedIndexes((set) => {
                            const next = new Set(set);
                            next.add(pick.index);
                            return next;
                          })
                        }
                        className="self-start text-xs font-semibold text-link hover:text-link-hover underline min-h-[32px]"
                      >
                        Skip this week
                      </button>
                    )}
                    {isSkipped && (
                      <button
                        type="button"
                        onClick={() =>
                          setSkippedIndexes((set) => {
                            const next = new Set(set);
                            next.delete(pick.index);
                            return next;
                          })
                        }
                        className="self-start text-xs font-semibold text-link hover:text-link-hover underline min-h-[32px]"
                      >
                        Unskip
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>

            <div className="flex flex-col gap-2 rounded-card border border-border p-3">
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-text">Total</span>
                <span className="font-semibold text-text">{formatMoney(effectiveTotal)}</span>
              </div>
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-text-secondary">Family balance</span>
                <span className="text-text-secondary">{formatMoney(reviewMeta.balanceCents)}</span>
              </div>
              {chargeType === "balance" && effectiveShortfall > 0 && (
                <p
                  role="alert"
                  className="rounded-md border border-danger bg-danger/10 px-2 py-1 text-xs font-semibold text-danger"
                >
                  Family is short by {formatMoney(effectiveShortfall)}. Switch to Free, or remove picks.
                </p>
              )}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setChargeType("balance")}
                  aria-pressed={chargeType === "balance"}
                  disabled={effectiveShortfall > 0 && chargeType !== "balance"}
                  className={`flex-1 min-h-[44px] rounded-button border text-sm font-semibold ${
                    chargeType === "balance"
                      ? "bg-accent text-on-accent border-accent"
                      : "border-border text-text hover:bg-surface-soft"
                  }`}
                >
                  Charge balance
                </button>
                <button
                  type="button"
                  onClick={() => setChargeType("free")}
                  aria-pressed={chargeType === "free"}
                  className={`flex-1 min-h-[44px] rounded-button border text-sm font-semibold ${
                    chargeType === "free"
                      ? "bg-accent text-on-accent border-accent"
                      : "border-border text-text hover:bg-surface-soft"
                  }`}
                >
                  Free {activePicks.length === 1 ? "lesson" : "lessons"}
                </button>
              </div>
            </div>

            {submitError !== null && (
              <p role="alert" className="text-sm text-danger text-center">
                {submitError}
              </p>
            )}

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={clearReview}
                disabled={isSubmitting}
                className="min-h-[44px] px-5 rounded-button border-2 border-button-outline text-button-outline text-sm font-semibold"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={!canSubmit}
                className="inline-flex items-center justify-center min-h-[52px] px-6 rounded-button bg-button-primary-background text-button-primary-text text-sm font-bold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSubmitting
                  ? "Booking…"
                  : `Book ${activePicks.length} ${activePicks.length === 1 ? "lesson" : "lessons"}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
