"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition, useActionState, startTransition } from "react";
import { useRouter } from "next/navigation";

import { SESSION_EXPIRED_MESSAGE } from "@/lib/sessionExpired";
import SessionErrorText from "@/components/SessionErrorText";
import { redirectToPolicyUpdated } from "@/lib/policyAcceptanceRedirect";
import {
  BATCH_LESSON_MAX,
  BATCH_LESSON_MIN,
  bookingShortfallCents,
  closureCoversDate,
  isParentBookableLength,
  priceForLessonGroups,
  resolveDefaultPool,
  SHORT_LESSON_MINUTES,
  shortestAllowedLength,
  todayLA,
  maxRecurringWeeksInWindow,
  MIN_RECURRING_WEEKS,
  yearlyClosureCoversDate,
  type BatchPatternPair,
  type BatchPickState,
  type BatchPreviewBody,
  type BatchPreviewPick,
  type BatchSubmitBody,
  type BatchSubmitSuccessResponse,
  type LessonDurationMinutes,
  type MonthAvailabilityResponse,
  type ParentSwimmer,
  type PoolClosure,
  type PoolClosureYearly,
  type WeekAvailabilityResponse,
  type WeekDayAvailability,
} from "@swim-app/shared";

import {
  createBookingAction,
  fetchBalanceForBookPageAction,
  fetchMonthRangeAction,
  fetchRangeAction,
  findFirstAvailableDayAction,
  findFirstOpenWeekdayAction,
  previewBatchAction,
  submitBatchAction,
} from "./actions";
import {
  addDaysToDateStr,
  formatDayLabel,
  formatSlotRangeWithDate,
  formatSwimmerListShort,
  getMondayOfWeek,
  maxBookableDateLA,
  type BookingState,
} from "./helpers";
import {
  doesSlotOverlapAnyPick,
  expandRecurring,
  findPickContainingSlot,
  isWithinAnyPickSpan,
  laDateFromIso,
  laIsoWeekday,
  laTimeOfDay,
  patternTimeAvailableOnDay,
  wouldExceedDailyCap,
  type BookingMode,
  type MultiplePick,
  type PickWithDuration,
} from "./batchHelpers";
import {
  bookingBlock as findBookingBlock,
  buildScheduleRows,
  groupLessons,
  isSameInstant,
  lastLessonStart,
  lessonPriceCents,
  resolveRecurringWeeks,
  SERIES_DOES_NOT_FIT_MESSAGE,
  shortLessonSwimmerNames,
  swimmerDisplayNames,
} from "./bookingRules";
import BookHero from "./BookHero";
import BookModeSwitch from "./BookModeSwitch";
import WaveDivider from "@/components/WaveDivider";
import BookSetupCard from "./BookSetupCard";
import BookDayPicker from "./BookDayPicker";
import BookTimeGrid from "./BookTimeGrid";
import BookEmptyDay from "./BookEmptyDay";
import BookConfirmBar from "./BookConfirmBar";
import BookSummaryCard from "./BookSummaryCard";
import BookDatesList from "./BookDatesList";
import BookRecurringControls from "./BookRecurringControls";
import BookRecurringSchedule from "./BookRecurringSchedule";
import CalendarViewToggle, { type CalendarView } from "./CalendarViewToggle";
import CreditReturnNotice from "./CreditReturnNotice";
import WeekNav from "./WeekNav";
import { useCreditReturn } from "./useCreditReturn";
import { useWeekPrefetch } from "./useWeekPrefetch";
import MonthGrid from "./MonthGrid";
import ReviewSheet from "./ReviewSheet";
import ConfirmDiscardDialog from "./ConfirmDiscardDialog";
import InsufficientBalanceModal, {
  stashPendingBooking,
  readPendingBookingForFamily,
  clearPendingBooking,
  RESUME_BOOKING_PATH,
} from "./InsufficientBalanceModal";
import BookResumeBanner from "./BookResumeBanner";
import { startBatchShortfallCheckoutAction } from "@/content/AccountBalanceContent/actions";
import { formatDollars } from "@/lib/formatDollars";

interface Location {
  id: string;
  name: string;
  isHomePool: boolean;
  // Priority + isActive + createdAt + isDefaultHomePool let
  // resolveDefaultPool run on the parent side with the exact same
  // semantics as the coach side. Missing on older call sites that only
  // had the display-row fields.
  isActive?: boolean;
  priority?: number;
  createdAt?: string;
  isDefaultHomePool?: boolean;
}

interface Props {
  householdId: string | null;
  locations: Location[];
  swimmers: ParentSwimmer[];
  isViewer: boolean;
  householdFailed?: boolean;
  initialView?: "week" | "month";
  initialDate?: string;
  initialSwimmerId?: string;
  // Authoritative household balance in cents, fetched server-side and
  // passed down so the bottom bar and review sheet can show a pre-submit
  // shortfall guard. `null` means the fetch failed; the UI falls back to
  // "balance unknown" and relies on the server's 422 insufficient_balance
  // response.
  balanceCents?: number | null;
  // Resolved on the server using: coach default → first. Null when the
  // household has no locations at all. Falls back to the first location
  // id when omitted (older test callers).
  preselectedLocationId?: string | null;
  // Closure data threaded through so the picker can disable pools that are
  // closed on the currently viewed date and the resolver can re-pick a
  // default when the date changes. Both default to [] for older test
  // callers that pre-date the resolver.
  oneOffClosures?: PoolClosure[];
  yearlyClosures?: PoolClosureYearly[];
  // ADR 043: household billing flag. When false, a parent who selects
  // 4 swimmers sees a hint pointing them to Coach Jason; the
  // length-for-group chips still apply.
  allowFourKidLessons?: boolean;
  // ADR 043: families on this rate pay the 1-swimmer price for any group.
  alwaysChargeOneKidRate?: boolean;
  // True when the household has at least one home pool approved or
  // pending; drives the "Add your home pool" nudge under the Pool row.
  // Defaults to true so test callers that don't thread this prop don't
  // flash the nudge.
  hasHomePool?: boolean;
}

const PREVIEW_DEBOUNCE_MS = 350;
const DEFAULT_RECURRING_WEEKS = 4;

function formatMonthLabel(dateStr: string): string {
  const date = new Date(`${dateStr}T12:00:00`);
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(date);
}

const LA_TZ = "America/Los_Angeles";

function formatDateOnly(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA_TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

function formatTimeRangeOnly(iso: string, durationMinutes: number): string {
  const start = new Date(iso);
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  const fmt = (date: Date) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone: LA_TZ,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(date);
  const startStr = fmt(start);
  const endStr = fmt(end);
  const startMeridiem = startStr.slice(-2);
  const endMeridiem = endStr.slice(-2);
  if (startMeridiem === endMeridiem) {
    return `${startStr.slice(0, -3)} to ${endStr}`;
  }
  return `${startStr} to ${endStr}`;
}

function buildTooSoonHeadline(bookingMinAdvanceHours: number | null): string {
  if (bookingMinAdvanceHours === null) return "Too close to the lesson";
  const unit = bookingMinAdvanceHours === 1 ? "hour" : "hours";
  return `Less than ${bookingMinAdvanceHours} ${unit} away`;
}

// Compact "Dec 25" label used in the Multi bar's dates list.
function shortMonthDay(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA_TZ,
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

// "Tuesdays" / "Mondays" / etc. keyed by ISO weekday (1 = Mon).
const WEEKDAY_PLURALS: Record<number, string> = {
  1: "Mondays",
  2: "Tuesdays",
  3: "Wednesdays",
  4: "Thursdays",
  5: "Fridays",
  6: "Saturdays",
  7: "Sundays",
};

function weekdayPlural(weekday: number): string {
  return WEEKDAY_PLURALS[weekday] ?? "";
}

// "16:30" -> "4:30 PM".
function formatHHMMto12h(hhmm: string): string {
  const [hStr = "0", mStr = "0"] = hhmm.split(":");
  const hour = Number(hStr);
  const min = Number(mStr);
  const meridiem = hour >= 12 ? "PM" : "AM";
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour}:${String(min).padStart(2, "0")} ${meridiem}`;
}

interface NavChevronProps {
  direction: "prev" | "next";
  disabled: boolean;
  onClick: () => void;
  label: string;
}

function NavChevron({ direction, disabled, onClick, label }: NavChevronProps) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={
        "w-11 h-11 rounded-full border border-border inline-flex items-center justify-center cursor-pointer" +
        " text-heading transition-colors duration-[160ms] [transition-timing-function:var(--ease-out)]" +
        " motion-reduce:transition-none hover:bg-surface-soft" +
        " disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
      }
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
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

// Identifies a recurring series by what decides its dates and times.
function seriesKeyOf(pattern: readonly BatchPatternPair[], startDate: string): string {
  const pairs = pattern.map((pair) => `${pair.weekday}@${pair.timeOfDay}`).join(",");
  return `${startDate}|${pairs}`;
}

function getMonthStr(dateStr: string): string {
  return dateStr.slice(0, 7);
}

// Shift a YYYY-MM month string forward by N months (negative for backward).
// Pure string + modular arithmetic so no TZ libraries are involved.
function addMonthsToMonthStr(monthStr: string, months: number): string {
  const [yearStr, monthDigits] = monthStr.split("-");
  const year = Number(yearStr);
  const monthIndex = Number(monthDigits) - 1 + months;
  const nextYear = year + Math.floor(monthIndex / 12);
  const nextMonth = ((monthIndex % 12) + 12) % 12;
  return `${nextYear}-${String(nextMonth + 1).padStart(2, "0")}`;
}

export default function BookCalendarContent({
  householdId,
  locations,
  swimmers,
  isViewer,
  householdFailed = false,
  initialView = "week",
  initialDate,
  initialSwimmerId,
  balanceCents: initialBalanceCents = null,
  preselectedLocationId,
  oneOffClosures = [],
  yearlyClosures = [],
  allowFourKidLessons = true,
  alwaysChargeOneKidRate = false,
  hasHomePool = true,
}: Props) {
  const router = useRouter();
  const today = todayLA();

  // The server page renders this prop once; after any booking the stored
  // value is stale. Hold it in state and refetch after each success so a
  // second booking in the same session sees the live balance, not the
  // one that was true at page load. Null = balance unknown (initial
  // fetch failed, or a post-success refetch failed); the UI falls back
  // to the server's 422 insufficient_balance.
  const [balanceCents, setBalanceCents] = useState<number | null>(initialBalanceCents);

  async function refreshBalanceAfterBooking(): Promise<void> {
    try {
      const fresh = await fetchBalanceForBookPageAction();
      if (fresh !== null) setBalanceCents(fresh);
    } catch {
      // Network error, auth loss, or any other transient failure — keep
      // the previous value so the UI never flashes "balance unknown"
      // after a known-good reading. The next pre-submit guard still
      // defers to the server's authoritative 422.
    }
  }

  const [calendarView, setCalendarView] = useState<CalendarView>(initialView);
  // Clamp any deep-link / saved initial date so a past week or month opens
  // on the current one instead. The simple `< today` check covers both: a
  // date in a prior week or prior month lands before today's YYYY-MM-DD
  // string; a date in today's week on or after today passes through.
  const resolvedInitialDate =
    initialDate !== undefined && initialDate < today ? today : initialDate ?? today;
  const [currentDate, setCurrentDate] = useState<string>(resolvedInitialDate);
  const [locationId, setLocationId] = useState<string | null>(() => {
    if (preselectedLocationId && locations.some((loc) => loc.id === preselectedLocationId)) {
      return preselectedLocationId;
    }
    return locations[0]?.id ?? null;
  });
  // Once the parent picks a pool from the Change menu, stop re-resolving on
  // date change. Otherwise their intentional override would snap back to the
  // resolver's winner the next time they navigated a week.
  const [pickedByUser, setPickedByUser] = useState(false);
  const [durationMinutes, setDurationMinutes] = useState<30 | 45 | 60>(30);
  const [swimmerIds, setSwimmerIds] = useState<string[]>(() => {
    if (initialSwimmerId !== undefined) return [initialSwimmerId];
    return swimmers.length === 1 ? [swimmers[0]!.id] : [];
  });
  // Nonce (not a boolean): CalendarConfigRow re-plays scroll + highlight +
  // focus on every new value, so repeated Confirm / Review taps keep working
  // after the user has already seen the message once.
  const [swimmerErrorNonce, setSwimmerErrorNonce] = useState(0);
  function flagMissingSwimmer() {
    setSwimmerErrorNonce((prev) => prev + 1);
  }
  // Nonce for the "no picks yet" state. Both bottom bars already show the
  // reason text persistently; keying the aria-live wrapper by this nonce
  // re-announces it to screen readers on every empty-picks Review tap so
  // the tap doesn't feel silent.
  const [, setEmptyPicksNonce] = useState(0);
  const [selectedStartsAt, setSelectedStartsAt] = useState<string | null>(null);
  const [tooSoon, setTooSoon] = useState(false);
  const [weekData, setWeekData] = useState<WeekAvailabilityResponse | null>(null);
  const [monthData, setMonthData] = useState<MonthAvailabilityResponse | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [selectedPhoneDay, setSelectedPhoneDay] = useState<string | null>(null);
  const [noAvailability, setNoAvailability] = useState(false);

  // ── Booking mode state ─────────────────────────────────────────────────────
  const [bookingMode, setBookingMode] = useState<BookingMode>("single");
  const [pendingMode, setPendingMode] = useState<BookingMode | null>(null);
  const [pendingLocationId, setPendingLocationId] = useState<string | null>(null);
  const [multiplePicks, setMultiplePicks] = useState<MultiplePick[]>([]);
  const [pattern, setPattern] = useState<BatchPatternPair[]>([]);
  const [recurringWeeks, setRecurringWeeks] = useState<number>(DEFAULT_RECURRING_WEEKS);
  // Shown under the week count when it had to be changed for the parent.
  const [weeksNotice, setWeeksNotice] = useState<string | null>(null);
  // Empty string = no pick yet. Once the parent taps a slot in recurring
  // mode, this becomes the LA date of the earliest tapped slot. The
  // expander keys off this, so initializing to today anchored the series
  // one week before the viewed week whenever the parent was browsing a
  // future week — see the "start from the picked week" fix.
  const [recurringStartDate, setRecurringStartDate] = useState<string>("");
  const [, setShowPickList] = useState(false);

  // ── Review-sheet state ─────────────────────────────────────────────────────
  const [reviewOpen, setReviewOpen] = useState(false);
  const [previewPicks, setPreviewPicks] = useState<BatchPreviewPick[]>([]);
  const [previewNeedsApproval, setPreviewNeedsApproval] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [skippedIndexes, setSkippedIndexes] = useState<Set<number>>(new Set());
  const [removedIndexes, setRemovedIndexes] = useState<Set<number>>(new Set());
  const [overridesMap, setOverridesMap] = useState<Map<number, string>>(new Map());
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{
    confirmedCount: number;
    pendingCount: number;
    calendarToken: string | null;
    lessons: {
      startsAt: string;
      durationMinutes: LessonDurationMinutes;
      status: "approved" | "pending";
    }[];
  } | null>(null);
  const [isPreviewLoading, startPreviewLoading] = useTransition();
  const [isSubmitting, startSubmitting] = useTransition();

  type FetchSpec =
    | { mode: "search"; key: number }
    | { mode: "week"; monday: string; key: number }
    | { mode: "month"; monthStr: string; key: number };

  const [fetchSpec, setFetchSpec] = useState<FetchSpec>({ mode: "search", key: 0 });
  const [isFetching, startFetching] = useTransition();
  const [bookingState, bookingFormAction, isBooking] = useActionState(
    createBookingAction,
    { status: "idle" } as BookingState,
  );

  const mondayStr = getMondayOfWeek(currentDate);
  const monthStr = getMonthStr(currentDate);
  // ── Who's swimming: names and group rules ──────────────────────────────────

  const nameBySwimmerId = useMemo(
    () => swimmerDisplayNames(swimmers, today),
    [swimmers, today],
  );
  const namedSwimmers = useMemo(
    () =>
      swimmers.map((swimmer) => ({
        ...swimmer,
        displayName: nameBySwimmerId.get(swimmer.id) ?? swimmer.firstName,
      })),
    [swimmers, nameBySwimmerId],
  );
  // Age is taken on the lesson's date: the earliest one picked, or the day
  // being looked at when nothing is picked yet.
  const ageCheckDate = ((): string => {
    if (bookingMode === "multiple" && multiplePicks[0] !== undefined) {
      return laDateFromIso(multiplePicks[0].startsAt);
    }
    if (bookingMode === "recurring" && recurringStartDate !== "") return recurringStartDate;
    const isPhoneDayInView =
      selectedPhoneDay !== null && getMondayOfWeek(selectedPhoneDay) === mondayStr;
    return isPhoneDayInView ? selectedPhoneDay : currentDate;
  })();
  const shortLessonNames = shortLessonSwimmerNames(
    namedSwimmers
      .filter((swimmer) => swimmerIds.includes(swimmer.id))
      .map((swimmer) => ({ name: swimmer.displayName, birthDate: swimmer.birthDate })),
    ageCheckDate,
  );
  const bookingBlock = findBookingBlock({
    swimmerCount: swimmerIds.length,
    allowFourKidLessons,
    shortLessonNames,
  });
  const isBookingBlocked = bookingBlock !== null;
  const needsShortLength = swimmerIds.length === 1 && shortLessonNames.length > 0;

  const todayMondayStr = useMemo(() => getMondayOfWeek(today), [today]);

  const isWindowKnown = weekData !== null || monthData !== null;
  const bookingMaxAdvanceWeeks =
    weekData?.bookingMaxAdvanceWeeks ?? monthData?.bookingMaxAdvanceWeeks ?? 10;
  // The Zod schema on both responses marks bookingMinAdvanceHours as
  // required, so when either response is loaded this is a number. Before
  // the first load lands, it is null — never a hardcoded 16, because the
  // coach-editable setting may differ from the old default.
  const bookingMinAdvanceHours =
    weekData?.bookingMinAdvanceHours ?? monthData?.bookingMinAdvanceHours ?? null;
  const maxAdvanceDateLA = useMemo(
    () => maxBookableDateLA(bookingMaxAdvanceWeeks, Date.now()),
    [bookingMaxAdvanceWeeks],
  );
  const nextMondayStr = addDaysToDateStr(mondayStr, 7);
  const prevMondayStr = addDaysToDateStr(mondayStr, -7);
  const disableNextWeek = nextMondayStr > maxAdvanceDateLA;
  const disablePrevWeek = prevMondayStr < todayMondayStr;

  const weekPrefetch = useWeekPrefetch({
    windowStart: todayMondayStr,
    windowEnd: maxAdvanceDateLA,
    fetchWeek: useCallback(
      (monday: string) => {
        if (!locationId) return Promise.resolve(null);
        return fetchRangeAction({
          view: "week",
          date: monday,
          durationMinutes,
          locationId,
        });
      },
      [locationId, durationMinutes],
    ),
  });

  // Month-nav flags mirror the week-nav rules in LA. Previous is blocked on
  // the current month; next is blocked once the next month's first day is
  // already past the booking window (no day in that month would be bookable).
  const todayMonthStr = getMonthStr(today);
  const disablePrevMonth = monthStr === todayMonthStr;
  const nextMonthFirstDate = `${addMonthsToMonthStr(monthStr, 1)}-01`;
  const disableNextMonth = nextMonthFirstDate > maxAdvanceDateLA;

  // ── Availability fetch ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!locationId) return;
    setNoAvailability(false);
    setFetchError(null);

    // Hydrate instantly from the prefetch cache when flipping to a week we
    // already have. The fresh fetch still runs below so stale data gets
    // overwritten.
    if (calendarView === "week" && fetchSpec.mode === "week") {
      const cached = weekPrefetch.readFromCache(fetchSpec.monday);
      if (cached !== null) setWeekData(cached);
    }

    // The pool, length or dates changed while this was loading, so a newer
    // load follows and this answer would show the wrong open times.
    let isStale = false;
    const fetchEpoch = weekPrefetch.beginFetch();
    startFetching(async () => {
      if (calendarView === "month") {
        const result = await fetchMonthRangeAction({
          date: currentDate,
          durationMinutes,
          locationId,
        });
        if (isStale) return;
        if (result !== null) setMonthData(result);
        else setFetchError("Could not load availability. Try again.");
        return;
      }

      if (fetchSpec.mode === "search") {
        const result = await findFirstAvailableDayAction({
          fromDate: today,
          durationMinutes,
          locationId,
        });
        if (isStale) return;
        if (result === null) {
          setFetchError("Could not load availability. Try again.");
          return;
        }
        setWeekData(result.weekData);
        const resolvedDate =
          result.firstAvailableDate !== null ? result.firstAvailableDate : today;
        const resolvedMonday = getMondayOfWeek(resolvedDate);
        weekPrefetch.onWeekFetched(resolvedMonday, result.weekData, fetchEpoch);
        if (result.firstAvailableDate !== null) {
          setCurrentDate(result.firstAvailableDate);
          setSelectedPhoneDay(result.firstAvailableDate);
        } else {
          setCurrentDate(today);
          setSelectedPhoneDay(null);
          setNoAvailability(true);
        }
      } else if (fetchSpec.mode === "week") {
        const result = await fetchRangeAction({
          view: "week",
          date: fetchSpec.monday,
          durationMinutes,
          locationId,
        });
        if (isStale) return;
        if (result !== null) {
          setWeekData(result);
          weekPrefetch.onWeekFetched(fetchSpec.monday, result, fetchEpoch);
        } else setFetchError("Could not load availability. Try again.");
      }
    });
    return () => {
      isStale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchSpec, locationId, durationMinutes, calendarView]);

  // Single-mode booking success → navigate
  useEffect(() => {
    if (bookingState.status !== "success") return;
    // Refresh on the way out: if the parent bounces back (resume, back
    // button), the remounted page already has fresh data queued.
    void refreshBalanceAfterBooking();
    router.push(`/dashboard?booked=${bookingState.lessonId}`);
  }, [bookingState, router]);

  // ADR 036 Phase 8 Part B Stop 3 piece 3: if the API gated this
  // booking on a stale policy acceptance, bounce to the re-acceptance
  // interstitial. The parent lands back here after they accept via
  // the `?next=` round-trip.
  useEffect(() => {
    const isSessionExpired =
      bookingState.status === "error" && bookingState.message === SESSION_EXPIRED_MESSAGE;
    if (bookingState.status !== "policy_acceptance_required" && !isSessionExpired) return;
    if (selectedStartsAt !== null && locationId !== null) {
      stashPendingBooking({ startsAt: selectedStartsAt, durationMinutes, locationId, swimmerIds });
    }
    // An ended session shows a "Sign in" link instead, which comes back here.
    if (isSessionExpired) return;
    redirectToPolicyUpdated(RESUME_BOOKING_PATH);
    // Only a new answer from the server should redirect, not a later pick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingState]);

  // Imperative state for the Phase-5 insufficient-balance modal — either
  // fed from a fresh POST /lessons 422 (bookingState.status) or from the
  // resume-banner path, which runs the same server action from the top
  // of the page.
  const [shortfall, setShortfall] = useState<
    Extract<BookingState, { status: "insufficient_balance" }> | null
  >(null);
  useEffect(() => {
    if (bookingState.status === "insufficient_balance") {
      setShortfall(bookingState);
    }
  }, [bookingState]);

  // Server-authoritative shortfall for a batch submit (Multiple / Recurring).
  // Set when POST /lessons/batch returns 422 insufficient_balance, so the
  // review sheet flips from "Book" to the insufficient-funds view with the
  // same numbers the server used to reject the batch.
  const [batchShortfall, setBatchShortfall] = useState<{
    balanceCents: number;
    priceCents: number;
    shortfallCents: number;
  } | null>(null);
  // Picks or pattern changed → the server's last "short by $N" number is
  // stale. Clearing lets the client-side derived guard take over so the
  // parent can get back to Book once they drop or shrink picks.
  useEffect(() => {
    setBatchShortfall(null);
  }, [multiplePicks, pattern, recurringWeeks]);

  const creditReturn = useCreditReturn({
    balanceCents,
    onBalance: setBalanceCents,
    onLanded: (freshBalanceCents) => {
      // The "not enough" numbers were from before the payment.
      setBatchShortfall(null);
      setShortfall((current) => {
        if (current === null || freshBalanceCents >= current.priceCents) return null;
        return {
          ...current,
          balanceCents: freshBalanceCents,
          shortfallCents: current.priceCents - freshBalanceCents,
        };
      });
    },
  });

  // ADR 036 Phase 5 — resume. Tracks the "Add credit" top-up button so
  // the review sheet can show "Starting checkout…" while we wait for
  // the server to open the Stripe session.
  const [isAddingCredit, setIsAddingCredit] = useState(false);

  // Batch-mode resume. Runs once on mount when the URL carries ?resume=1
  // and a non-expired batch stash exists — rehydrates mode / picks /
  // pattern / weeks / pool and pops the review sheet open so the parent
  // picks up exactly where they were before the Stripe hop. "Nothing
  // books automatically" per ADR 036 Phase 5: the parent still has to
  // tap Book inside the sheet.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("resume") !== "1") return;
    const stored = readPendingBookingForFamily(
      new Set(swimmers.map((swimmer) => swimmer.id)),
    );
    if (stored === null) return;
    if (stored.mode === "single") return; // Handled by BookResumeBanner.
    setLocationId(stored.locationId);
    // These picks were made for this pool, so browsing dates can't change it.
    setPickedByUser(true);
    if (stored.mode === "multiple") {
      const [firstPick] = stored.picks;
      if (firstPick === undefined) return;
      setBookingMode("multiple");
      setMultiplePicks(stored.picks);
      setDurationMinutes(firstPick.durationMinutes);
      setSwimmerIds(firstPick.swimmerIds);
    } else {
      const [firstPair] = stored.pattern;
      if (firstPair === undefined) return;
      restoredSeriesKeyRef.current = seriesKeyOf(stored.pattern, stored.startDate);
      setBookingMode("recurring");
      setPattern(stored.pattern);
      setRecurringStartDate(stored.startDate);
      setRecurringWeeks(stored.weeks);
      setSkippedIndexes(new Set(stored.skips));
      setOverridesMap(new Map(stored.overrides.map(({ index, startsAt }) => [index, startsAt])));
      setDurationMinutes(firstPair.durationMinutes);
      setSwimmerIds(firstPair.swimmerIds);
      void loadRecurringStartWeek(stored.startDate, firstPair.durationMinutes, stored.locationId);
    }
    setReviewOpen(true);
    // Keep the stash until the parent books or starts over — a dropped
    // network on the preview could otherwise lose their picks if the
    // user refreshes the page mid-resume.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Derived values ─────────────────────────────────────────────────────────

  // The most weeks that fit inside the booking window from the start date, also
  // capped by the 20-lesson batch limit. Before a time is picked there is no
  // pattern yet, and the start date itself falls on the picked weekday.
  const maxRecurringWeeks = useMemo(() => {
    if (recurringStartDate === "") return BATCH_LESSON_MAX;
    const weekdays =
      pattern.length > 0
        ? pattern.map((pair) => pair.weekday)
        : [laIsoWeekday(`${recurringStartDate}T12:00:00Z`)];
    return maxRecurringWeeksInWindow({
      weekdays,
      startDate: recurringStartDate,
      windowEndDate: maxAdvanceDateLA,
      maxLessons: BATCH_LESSON_MAX,
    });
  }, [pattern, recurringStartDate, maxAdvanceDateLA]);
  // Coach's real booking window isn't known until the calendar loads.
  const isSeriesTooShort =
    bookingMode === "recurring" && isWindowKnown && maxRecurringWeeks < MIN_RECURRING_WEEKS;

  // A new start date, or a booking put back after Stripe, can leave a length
  // that no longer fits.
  useEffect(() => {
    if (!isWindowKnown || maxRecurringWeeks < MIN_RECURRING_WEEKS) return;
    if (recurringWeeks > maxRecurringWeeks) {
      setRecurringWeeks(maxRecurringWeeks);
      setWeeksNotice(
        `Shortened to ${maxRecurringWeeks} weeks, the most that fit from this start date.`,
      );
    } else if (recurringWeeks < MIN_RECURRING_WEEKS) {
      setRecurringWeeks(MIN_RECURRING_WEEKS);
    }
  }, [isWindowKnown, maxRecurringWeeks, recurringWeeks]);

  // Expand recurring pattern into { startsAt, durationMinutes } entries. Any
  // slot whose LA date falls past the booking window is dropped so planned
  // markers never appear outside the window.
  const plannedStartsAt = useMemo<PickWithDuration[]>(() => {
    if (bookingMode !== "recurring") return [];
    if (pattern.length === 0 || recurringWeeks < 1) return [];
    const expanded = expandRecurring({
      startDate: recurringStartDate,
      pattern,
      weeks: recurringWeeks,
    });
    return expanded.filter((pick) => laDateFromIso(pick.startsAt) <= maxAdvanceDateLA);
  }, [bookingMode, pattern, recurringStartDate, recurringWeeks, maxAdvanceDateLA]);

  // Recurring picks filtered to the ones that will actually submit —
  // "Skip this week" in the review sheet drops a pick from the payload,
  // so the money, headers, and cap check all key off this list, not the
  // raw expansion. plannedStartsAt's window filter only trims trailing
  // out-of-window entries, so positional index still matches the
  // skippedIndexes keys the server would see.
  const effectiveRecurringPicks = useMemo(
    () => plannedStartsAt.filter((_pick, index) => !skippedIndexes.has(index)),
    [plannedStartsAt, skippedIndexes],
  );
  // Every lesson that would actually be booked, grouped by length and group
  // size. Skipped weeks are left out. The server prices the booking itself;
  // this is what the page shows, and it has to match.
  const lessonGroups = useMemo(() => {
    if (bookingMode === "multiple") {
      return groupLessons(
        multiplePicks.map((pick) => ({
          durationMinutes: pick.durationMinutes,
          swimmerCount: pick.swimmerIds.length,
        })),
        alwaysChargeOneKidRate,
      );
    }
    if (bookingMode === "recurring") {
      return groupLessons(
        effectiveRecurringPicks.map((pick) => ({
          durationMinutes: pick.durationMinutes,
          swimmerCount: pattern[0]?.swimmerIds.length ?? 0,
        })),
        alwaysChargeOneKidRate,
      );
    }
    if (selectedStartsAt === null) return [];
    return groupLessons(
      [{ durationMinutes, swimmerCount: swimmerIds.length }],
      alwaysChargeOneKidRate,
    );
  }, [
    bookingMode,
    selectedStartsAt,
    swimmerIds,
    durationMinutes,
    multiplePicks,
    effectiveRecurringPicks,
    pattern,
    alwaysChargeOneKidRate,
  ]);
  const totalPriceCents = priceForLessonGroups(lessonGroups);

  const batchShortBy =
    balanceCents !== null && totalPriceCents > balanceCents
      ? totalPriceCents - balanceCents
      : 0;

  // Flat per-pick list for span, overlap, and daily-cap feedback. Each entry
  // carries its own duration so a shorter new pick can land inside a longer
  // existing pick's span (and vice versa).
  const pickList = useMemo<PickWithDuration[]>(() => {
    if (bookingMode === "multiple") return multiplePicks;
    if (bookingMode === "recurring") return plannedStartsAt;
    return [];
  }, [bookingMode, multiplePicks, plannedStartsAt]);

  const pickStartsSet = useMemo<Set<string>>(
    () => new Set(pickList.map((pick) => pick.startsAt)),
    [pickList],
  );

  const maxDailyLessonMinutes = weekData?.maxDailyLessonMinutes ?? 240;

  const takenByPicksSet = useMemo<Set<string>>(() => {
    const result = new Set<string>();
    if (weekData === null || pickList.length === 0) return result;
    for (const day of weekData.days) {
      for (const slot of day.slots) {
        if (pickStartsSet.has(slot.startsAt)) continue;
        if (isWithinAnyPickSpan(slot.startsAt, pickList)) continue;
        const overlaps = doesSlotOverlapAnyPick(slot.startsAt, pickList, durationMinutes);
        const capBlocked = wouldExceedDailyCap(
          slot.startsAt,
          pickList,
          durationMinutes,
          maxDailyLessonMinutes,
        );
        if (overlaps || capBlocked) result.add(slot.startsAt);
      }
    }
    return result;
  }, [weekData, pickList, pickStartsSet, durationMinutes, maxDailyLessonMinutes]);

  // Build body for preview/submit from current state. Each pick / pattern
  // pair carries its own durationMinutes so the server validates lengths
  // independently.
  const buildBatchBody = useCallback((): BatchPreviewBody | null => {
    if (!locationId || householdId === null || isBookingBlocked) return null;
    if (bookingMode === "multiple") {
      if (multiplePicks.length < BATCH_LESSON_MIN) return null;
      // Every pick carries its own swimmerIds — the server validates each
      // pick independently and derives private vs family per lesson.
      if (multiplePicks.some((pick) => pick.swimmerIds.length === 0)) return null;
      return {
        mode: "manual",
        householdId,
        locationId,
        picks: multiplePicks.map((pick) => ({
          startsAt: pick.startsAt,
          durationMinutes: pick.durationMinutes,
          swimmerIds: pick.swimmerIds,
        })),
      };
    }
    if (bookingMode === "recurring") {
      if (pattern.length === 0 || isSeriesTooShort) return null;
      if (pattern.some((pair) => pair.swimmerIds.length === 0)) return null;
      return {
        mode: "weekly",
        householdId,
        locationId,
        pattern,
        startDate: recurringStartDate,
        weeks: recurringWeeks,
      };
    }
    return null;
  }, [
    isBookingBlocked,
    isSeriesTooShort,
    householdId,
    locationId,
    bookingMode,
    multiplePicks,
    pattern,
    recurringStartDate,
    recurringWeeks,
  ]);

  // The preview has no way to say "this week at a different time", so once a
  // week's time was swapped it asks about the exact dates instead. Positions
  // stay the same either way.
  const buildPreviewBody = useCallback((): BatchPreviewBody | null => {
    const body = buildBatchBody();
    const firstPair = pattern[0];
    if (body === null || body.mode === "manual" || overridesMap.size === 0) return body;
    if (firstPair === undefined) return body;
    return {
      mode: "manual",
      householdId: body.householdId,
      locationId: body.locationId,
      picks: plannedStartsAt.map((pick, index) => ({
        startsAt: overridesMap.get(index) ?? pick.startsAt,
        durationMinutes: pick.durationMinutes,
        swimmerIds: firstPair.swimmerIds,
      })),
    };
  }, [buildBatchBody, overridesMap, pattern, plannedStartsAt]);

  // Debounced preview that runs on every batch-input change (picks, pattern,
  // weeks, duration, pool, swimmers). The flagged picks it returns feed the
  // live red cells on the calendar, so the parent sees conflicts without
  // opening the review sheet. The sheet re-uses the same previewPicks when
  // open.
  useEffect(() => {
    if (bookingMode === "single") return;
    const body = buildPreviewBody();
    if (body === null) {
      // Not enough picks to preview yet; clear any stale flags.
      setPreviewPicks([]);
      setPreviewError(null);
      return;
    }
    let isStale = false;
    const handle = setTimeout(() => {
      setPreviewError(null);
      startPreviewLoading(async () => {
        const result = await previewBatchAction(body);
        // The picks changed while this was checking; a newer check follows.
        if (isStale) return;
        if (result.kind === "ok") {
          setPreviewPicks(result.data.picks);
          setPreviewNeedsApproval(result.data.needsApproval);
        } else if (result.kind === "forbidden") {
          setPreviewError(
            "You do not have permission to book lessons. Ask the household owner for access.",
          );
        } else {
          setPreviewError(result.message);
        }
      });
    }, PREVIEW_DEBOUNCE_MS);
    return () => {
      isStale = true;
      clearTimeout(handle);
    };
  }, [bookingMode, buildPreviewBody]);

  // Keep overrides/skips bounded to the current expansion. Recurring: trim
  // indexes beyond the newly-expanded list length.
  useEffect(() => {
    // Single has no list. Without this, the first render would also clear the
    // skips just put back after Stripe.
    if (bookingMode === "single" || !isWindowKnown) return;
    const total =
      bookingMode === "recurring" ? plannedStartsAt.length : multiplePicks.length;
    setSkippedIndexes((current) => {
      const next = new Set<number>();
      for (const index of current) if (index < total) next.add(index);
      return next;
    });
    setRemovedIndexes((current) => {
      const next = new Set<number>();
      for (const index of current) if (index < total) next.add(index);
      return next;
    });
    setOverridesMap((current) => {
      const next = new Map<number, string>();
      for (const [index, value] of current.entries()) {
        if (index < total) next.set(index, value);
      }
      return next;
    });
  }, [bookingMode, isWindowKnown, plannedStartsAt.length, multiplePicks.length]);

  // Skips and swapped times are stored by position in the series. When the
  // weekday, time or start date changes, those positions are different lessons,
  // so they're dropped. A change of swimmers or length keeps the same weeks.
  // A series put back after Stripe keeps its saved skips.
  const seriesKey = bookingMode === "recurring" ? seriesKeyOf(pattern, recurringStartDate) : "";
  const restoredSeriesKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (bookingMode !== "recurring") return;
    if (restoredSeriesKeyRef.current === seriesKey) return;
    restoredSeriesKeyRef.current = null;
    setSkippedIndexes(new Set());
    setRemovedIndexes(new Set());
    setOverridesMap(new Map());
    setPreviewPicks([]);
    setPreviewNeedsApproval(false);
    setPreviewError(null);
    setSubmitError(null);
  }, [bookingMode, seriesKey]);

  // ── Mode-switch handling ───────────────────────────────────────────────────

  const hasInProgressWork =
    (bookingMode === "multiple" && multiplePicks.length > 0) ||
    (bookingMode === "recurring" && pattern.length > 0);

  function requestModeChange(next: BookingMode) {
    if (next === bookingMode) return;
    if (hasInProgressWork) {
      setPendingMode(next);
      return;
    }
    applyModeChange(next);
  }

  function applyModeChange(next: BookingMode) {
    setBookingMode(next);
    clearPicks();
    setSelectedStartsAt(null);
    setShowPickList(false);
    setPendingMode(null);
    // Switching modes is a "start over" gesture — the resume stash
    // belonged to the picks the parent is now discarding.
    clearPendingBooking();
  }

  // Drops every picked date, in both Multiple and Recurring. The weekday and
  // start date go too, so a fresh pick never inherits the last one's.
  function clearPicks() {
    // A start date still being looked up was for the old pool or mode.
    recurringLookupRef.current += 1;
    setMultiplePicks([]);
    setPattern([]);
    setSkippedIndexes(new Set());
    setRemovedIndexes(new Set());
    setOverridesMap(new Map());
    setPreviewPicks([]);
    setRecurringStartDate("");
    setWeeksNotice(null);
    setRecurringStartDayWeek(null);
    setRecurringLookupStatus("idle");
    setExplicitRecurringWeekday(null);
  }

  function cancelModeChange() {
    setPendingMode(null);
  }

  // ── Slot click (mode-aware) ────────────────────────────────────────────────

  function handleSlotClick(slot: { startsAt: string; state: string }) {
    if (bookingMode === "single") {
      if (slot.state === "available") {
        setSelectedStartsAt(slot.startsAt);
        setTooSoon(false);
      } else if (slot.state === "too_soon") {
        setSelectedStartsAt(null);
        setTooSoon(true);
      }
      return;
    }
    if (bookingMode === "multiple") {
      if (slot.state !== "available") return;
      // Block clicks on slots already blocked by our own picks (overlap or
      // daily-cap). The visual is already non-interactive but keep the guard.
      if (takenByPicksSet.has(slot.startsAt)) return;
      // Every date shares the length and swimmers chosen at the top.
      // Removing a day's pick happens via the X in "Your dates", not by
      // re-clicking a slot here.
      if (swimmerIds.length === 0) {
        flagMissingSwimmer();
        return;
      }
      const pickSwimmerIds = [...swimmerIds];
      const dateKey = laDateFromIso(slot.startsAt);
      const existingForDay = multiplePicks.findIndex(
        (pick) => laDateFromIso(pick.startsAt) === dateKey,
      );
      if (
        existingForDay >= 0 &&
        multiplePicks[existingForDay]?.startsAt === slot.startsAt
      ) {
        // The exact pick is already stored; tapping it is a no-op (the
        // parent sees it as the day's selected time).
        return;
      }
      setMultiplePicks((current) => {
        const sameDayIndex = current.findIndex(
          (pick) => laDateFromIso(pick.startsAt) === dateKey,
        );
        if (sameDayIndex >= 0) {
          // Replace the day's existing pick with the newly-tapped time.
          const next = [...current];
          next[sameDayIndex] = {
            startsAt: slot.startsAt,
            durationMinutes,
            swimmerIds: pickSwimmerIds,
          };
          return next.sort((a, b) =>
            a.startsAt < b.startsAt ? -1 : a.startsAt > b.startsAt ? 1 : 0,
          );
        }
        if (current.length >= BATCH_LESSON_MAX) return current;
        return [
          ...current,
          { startsAt: slot.startsAt, durationMinutes, swimmerIds: pickSwimmerIds },
        ].sort((a, b) =>
          a.startsAt < b.startsAt ? -1 : a.startsAt > b.startsAt ? 1 : 0,
        );
      });
      return;
    }
    if (bookingMode === "recurring") {
      // Tap inside a planned slot's span removes that (weekday, time) pair
      // from the pattern. Lengths are per-pair, so the match is still by
      // (weekday, timeOfDay) since no two pairs can share both.
      const containing = findPickContainingSlot(slot.startsAt, plannedStartsAt);
      if (containing !== null) {
        const containingWeekday = laIsoWeekday(containing.startsAt);
        const containingTime = laTimeOfDay(containing.startsAt);
        const nextPattern = pattern.filter(
          (pair) =>
            !(pair.weekday === containingWeekday && pair.timeOfDay === containingTime),
        );
        setPattern(nextPattern);
        // Removing the last pair clears the anchor so a future click in
        // a different week doesn't inherit a stale earlier startDate
        // and extend the series backward again.
        if (nextPattern.length === 0) setRecurringStartDate("");
        return;
      }
      if (slot.state !== "available") return;
      if (takenByPicksSet.has(slot.startsAt)) return;
      const weekday = laIsoWeekday(slot.startsAt);
      const timeOfDay = laTimeOfDay(slot.startsAt);
      const key = `${weekday}@${timeOfDay}`;
      const laDate = laDateFromIso(slot.startsAt);
      setRecurringStartDate((currentStart) =>
        currentStart === "" || currentStart > laDate ? laDate : currentStart,
      );
      // Pattern entries pick up the length AND swimmer set from the current
      // chips. Each pattern entry carries its own swimmers so one series can
      // run different kids on different (weekday, time) slots.
      if (swimmerIds.length === 0) {
        flagMissingSwimmer();
        return;
      }
      const entrySwimmerIds = [...swimmerIds];
      const existingIndex = pattern.findIndex(
        (pair) => `${pair.weekday}@${pair.timeOfDay}` === key,
      );
      if (existingIndex >= 0) {
        const nextPattern = pattern.filter(
          (_unused, index) => index !== existingIndex,
        );
        setPattern(nextPattern);
        if (nextPattern.length === 0) setRecurringStartDate("");
        return;
      }
      setPattern([
        ...pattern,
        { weekday, timeOfDay, durationMinutes, swimmerIds: entrySwimmerIds },
      ]);
    }
  }

  // ── Review flow ────────────────────────────────────────────────────────────

  function openReview() {
    // Tapping Review with no swimmer selected should always replay the
    // scroll + highlight (ADR 030 phase 2) — the chip governs new picks, so
    // if it's empty the parent can't add any more. This fires regardless of
    // pick count so repeated taps always get fresh feedback.
    if (swimmerIds.length === 0) {
      flagMissingSwimmer();
      return;
    }
    if (isBookingBlocked) return;
    const hasPicks = multiplePicks.length > 0 || pattern.length > 0;
    if (!hasPicks) {
      // Don't open the sheet, but bump the nonce so the "Add at least one
      // lesson" reason under the Review button re-announces via aria-live.
      // Repeated taps always re-fire so a screen-reader user hears it each
      // time, not just once.
      setEmptyPicksNonce((prev) => prev + 1);
      return;
    }
    setSubmitError(null);
    setSuccess(null);
    setReviewOpen(true);
  }

  function closeReview() {
    setReviewOpen(false);
    setSubmitError(null);
    if (success !== null) {
      // After a successful booking, exiting the sheet clears state so the
      // calendar starts fresh.
      applyModeChange("single");
    }
  }

  function handleApplySuggestion(index: number, startsAt: string) {
    if (bookingMode === "multiple") {
      setMultiplePicks((current) => {
        const next = [...current];
        const existing = next[index];
        if (existing !== undefined) {
          // A suggestion only moves a pick to a different time; its own
          // length AND swimmer set stay the same.
          next[index] = {
            startsAt,
            durationMinutes: existing.durationMinutes,
            swimmerIds: existing.swimmerIds,
          };
        }
        return next.sort((a, b) =>
          a.startsAt < b.startsAt ? -1 : a.startsAt > b.startsAt ? 1 : 0,
        );
      });
    } else {
      setOverridesMap((current) => {
        const next = new Map(current);
        next.set(index, startsAt);
        return next;
      });
      setPreviewPicks((current) =>
        current.map((pick) =>
          pick.index === index
            ? {
                ...pick,
                startsAt,
                state: "available" as const,
                suggestions: undefined,
                reason: undefined,
              }
            : pick,
        ),
      );
    }
  }

  function handleSkipIndex(index: number) {
    setSkippedIndexes((current) => {
      const next = new Set(current);
      next.add(index);
      return next;
    });
  }

  function handleUnskipIndex(index: number) {
    setSkippedIndexes((current) => {
      const next = new Set(current);
      next.delete(index);
      return next;
    });
  }

  function handleRemoveIndex(index: number) {
    if (bookingMode === "multiple") {
      setMultiplePicks((current) => {
        if (current.length <= BATCH_LESSON_MIN) {
          // Keep the removal visible in the sheet so the parent sees why Book
          // is disabled; the pattern below merges removedIndexes.
          setRemovedIndexes((prev) => {
            const next = new Set(prev);
            next.add(index);
            return next;
          });
          return current;
        }
        const next = [...current];
        if (index >= 0 && index < next.length) next.splice(index, 1);
        return next;
      });
    }
  }

  function removeMultiplePick(startsAt: string) {
    setMultiplePicks((current) => current.filter((pick) => pick.startsAt !== startsAt));
  }

  function changeRecurringWeeks(next: number) {
    const { weeks, notice } = resolveRecurringWeeks(next, maxRecurringWeeks);
    setRecurringWeeks(weeks);
    setWeeksNotice(notice);
  }

  const unresolvedCount = useMemo(() => {
    return previewPicks.filter((pick) => {
      if (skippedIndexes.has(pick.index)) return false;
      if (removedIndexes.has(pick.index)) return false;
      return pick.state !== "available";
    }).length;
  }, [previewPicks, skippedIndexes, removedIndexes]);

  const effectiveFinalCount = useMemo(() => {
    return previewPicks.filter(
      (pick) => !skippedIndexes.has(pick.index) && !removedIndexes.has(pick.index),
    ).length;
  }, [previewPicks, skippedIndexes, removedIndexes]);

  const canSubmitReview =
    reviewOpen &&
    !isPreviewLoading &&
    previewPicks.length > 0 &&
    unresolvedCount === 0 &&
    effectiveFinalCount >= BATCH_LESSON_MIN &&
    effectiveFinalCount <= BATCH_LESSON_MAX;

  // Short reason the review sheet shows under its Book button when disabled.
  // "Pick who's swimming" is still a soft hint — the parent already blocks
  // Review from opening when no swimmer is picked.
  const bookDisabledReason: string | null = (() => {
    if (!reviewOpen || isSubmitting) return null;
    if (isPreviewLoading) return "Checking availability.";
    if (previewPicks.length === 0) return "Add lessons on the calendar.";
    if (unresolvedCount > 0) {
      return `Fix ${unresolvedCount} flagged ${unresolvedCount === 1 ? "lesson" : "lessons"} first.`;
    }
    if (effectiveFinalCount > BATCH_LESSON_MAX) {
      return `Over the ${BATCH_LESSON_MAX} lesson cap.`;
    }
    if (effectiveFinalCount < BATCH_LESSON_MIN) {
      return `Need at least ${BATCH_LESSON_MIN} ${BATCH_LESSON_MIN === 1 ? "lesson" : "lessons"}.`;
    }
    return null;
  })();

  function buildBatchSubmitBody(): BatchSubmitBody | null {
    const base = buildBatchBody();
    if (base === null) return null;
    if (base.mode === "manual") return base;
    return {
      ...base,
      overrides: [...overridesMap.entries()].map(([index, startsAt]) => ({ index, startsAt })),
      skips: [...skippedIndexes],
    };
  }

  function handleBookBatch() {
    if (!canSubmitReview) return;
    const body = buildBatchSubmitBody();
    if (body === null) return;
    setSubmitError(null);
    startSubmitting(async () => {
      const result = await submitBatchAction(body);
      if (result.kind === "ok") {
        // Single mode navigates away on success so the calendar remounts
        // fresh. Batch stays on the calendar, so we have to actively
        // invalidate what the calendar has in state: refetch the visible
        // range here (navigation to any other touched week already bumps
        // fetchSpec.key, which refetches from the server). Clear the
        // picks + preview so the calendar underneath does not keep stale
        // highlights once the sheet is dismissed.
        refetchVisibleRange();
        clearPicks();
        // The resume stash is one-shot — a successful batch means the
        // parent won't be coming back to this snapshot.
        clearPendingBooking();
        creditReturn.dismiss();
        buildSuccessView(result.data);
        // Pull the live balance so an immediate second booking off this
        // same page reads the current value (the server page's prop was
        // snapshotted at load and would otherwise show "enough" until a
        // full reload / navigation).
        void refreshBalanceAfterBooking();
      } else if (result.kind === "conflict") {
        setPreviewPicks((current) =>
          current.map((pick) => {
            const conflict = result.data.conflicts.find((c) => c.index === pick.index);
            if (!conflict) return { ...pick, state: "available" as const, reason: undefined };
            return {
              ...pick,
              state: conflict.state,
              startsAt: conflict.startsAt,
              ...(conflict.reason !== undefined && { reason: conflict.reason }),
            };
          }),
        );
        setSubmitError("Some lessons are no longer available. Review and try again.");
      } else if (result.kind === "insufficient_balance") {
        // Race between preview and submit — the server is authoritative, so
        // snap the review sheet into its insufficient-funds view with the
        // numbers the server returned. Also pull the local balance back
        // to the server's value so the review-summary block ("Total",
        // "Your balance", "You need $X more") reflects reality — without
        // this the summary keeps showing the stale, higher pre-submit
        // balance and the parent sees inconsistent numbers.
        setBatchShortfall({
          balanceCents: result.balanceCents,
          priceCents: result.priceCents,
          shortfallCents: result.shortfallCents,
        });
        setBalanceCents(result.balanceCents);
      } else if (result.kind === "forbidden") {
        setSubmitError(
          "You do not have permission to book lessons. Ask the household owner for access.",
        );
      } else if (result.kind === "policy_acceptance_required") {
        stashBatch();
        redirectToPolicyUpdated(RESUME_BOOKING_PATH);
      } else {
        if (result.kind === "error" && result.message === SESSION_EXPIRED_MESSAGE) stashBatch();
        setSubmitError(result.message);
      }
    });
  }

  // Capture everything the resume effect needs to put the parent back where
  // they were before the Stripe hop: mode, pool, and every pick/pattern
  // with its own length and swimmers. Falls back to `null` when there is
  // nothing to resume (e.g. Single mode with no selection — that path
  // stashes a single-lesson attempt separately).
  function buildBatchStashSnapshot():
    | Extract<
        ReturnType<typeof readPendingBookingForFamily>,
        { mode: "multiple" | "recurring" }
      >
    | null {
    if (locationId === null) return null;
    if (bookingMode === "multiple") {
      if (multiplePicks.length === 0) return null;
      return {
        mode: "multiple",
        stashedAt: new Date().toISOString(),
        ...(balanceCents !== null && { balanceBeforeCents: balanceCents }),
        locationId,
        picks: multiplePicks.map((pick) => ({
          startsAt: pick.startsAt,
          durationMinutes: pick.durationMinutes,
          swimmerIds: [...pick.swimmerIds],
        })),
      };
    }
    if (bookingMode === "recurring") {
      if (pattern.length === 0 || recurringWeeks < 1) return null;
      return {
        mode: "recurring",
        stashedAt: new Date().toISOString(),
        ...(balanceCents !== null && { balanceBeforeCents: balanceCents }),
        locationId,
        pattern: pattern.map((pair) => ({
          weekday: pair.weekday,
          timeOfDay: pair.timeOfDay,
          durationMinutes: pair.durationMinutes,
          swimmerIds: [...pair.swimmerIds],
        })),
        startDate: recurringStartDate,
        weeks: recurringWeeks,
        skips: [...skippedIndexes],
        overrides: [...overridesMap.entries()].map(([index, startsAt]) => ({ index, startsAt })),
      };
    }
    return null;
  }

  function stashBatch() {
    const snapshot = buildBatchStashSnapshot();
    if (snapshot !== null) stashPendingBooking(snapshot);
  }

  // "Add $N of credit" on the review sheet: exactly what's missing for these
  // lessons. The server works it out again from the live balance.
  const addCreditCents = ((): number | null => {
    if (lessonGroups.length === 0) return null;
    const knownBalanceCents = batchShortfall?.balanceCents ?? balanceCents ?? 0;
    const missingCents = bookingShortfallCents(lessonGroups, knownBalanceCents);
    return missingCents > 0 ? missingCents : null;
  })();

  function handleBatchBuyPackage() {
    stashBatch();
    window.location.href = "/account/balance?resume=book";
  }

  function handleBatchAddCredit() {
    if (addCreditCents === null) return;
    stashBatch();
    setSubmitError(null);
    setIsAddingCredit(true);
    void (async () => {
      const result = await startBatchShortfallCheckoutAction(lessonGroups, RESUME_BOOKING_PATH);
      setIsAddingCredit(false);
      if (result.kind === "redirect") {
        window.location.href = result.url;
        return;
      }
      if (result.kind === "policy_acceptance_required") {
        redirectToPolicyUpdated(RESUME_BOOKING_PATH);
        return;
      }
      setSubmitError(result.message);
    })();
  }

  function buildSuccessView(data: BatchSubmitSuccessResponse) {
    const visible = previewPicks.filter(
      (pick) => !skippedIndexes.has(pick.index) && !removedIndexes.has(pick.index),
    );
    const sorted = [...visible].sort((a, b) =>
      a.startsAt < b.startsAt ? -1 : a.startsAt > b.startsAt ? 1 : 0,
    );
    const lessons = sorted.map((pick, index) => ({
      startsAt: pick.startsAt,
      durationMinutes: pick.durationMinutes,
      status: index < data.confirmedCount ? ("approved" as const) : ("pending" as const),
    }));
    setSuccess({
      confirmedCount: data.confirmedCount,
      pendingCount: data.pendingCount,
      calendarToken: data.calendarToken,
      lessons,
    });
  }

  function handleBackToCalendar() {
    router.refresh();
    setReviewOpen(false);
    setSuccess(null);
    applyModeChange("single");
  }

  function handleBackToDashboard() {
    router.push("/dashboard");
  }

  // ── Nav handlers ───────────────────────────────────────────────────────────

  // Pins the next fetch to the currently viewed range (week or month) and
  // bumps the key so the useEffect refires. Length and pool changes use
  // this so the view stays on the current week instead of searching for
  // the first available one. If the current week has no bookable days
  // under the new settings, the user stays on it and sees empty days.
  function refetchVisibleRange() {
    setFetchSpec((previous) =>
      calendarView === "month"
        ? { mode: "month", monthStr, key: previous.key + 1 }
        : { mode: "week", monday: mondayStr, key: previous.key + 1 },
    );
  }

  function handleLocationChange(id: string) {
    if (id === locationId) return;
    // Open times differ by pool, so picked dates can't move with it.
    if (hasInProgressWork) {
      setPendingLocationId(id);
      return;
    }
    applyLocationChange(id);
  }

  function applyLocationChange(id: string) {
    weekPrefetch.reset();
    clearPicks();
    clearPendingBooking();
    setPendingLocationId(null);
    setLocationId(id);
    // Any manual pool pick is sticky — subsequent date navigation won't
    // bounce the choice back to the resolver.
    setPickedByUser(true);
    setSelectedStartsAt(null);
    setTooSoon(false);
    refetchVisibleRange();
  }

  // Resolver input is the parent-side closure data (no internal notes) plus
  // the currently viewed LA date. When the parent hasn't manually picked a
  // pool, re-resolve on every date change so DEFAULT follows the view.
  // Thread the family's home pools through the resolver (ADR 040) so a
  // default home pool preselects over the top-priority shared pool.
  // Non-default home pools pass through but are filtered out by the
  // resolver's shared-fallback step.
  const resolvablePools = useMemo(
    () =>
      locations.map((location) => ({
        id: location.id,
        isActive: location.isActive ?? true,
        isHomePool: location.isHomePool,
        isDefaultHomePool: location.isDefaultHomePool ?? false,
        priority: location.priority ?? 999,
        ...(location.createdAt !== undefined && { createdAt: location.createdAt }),
      })),
    [locations],
  );
  const defaultForDate = useMemo(
    () =>
      resolveDefaultPool({
        pools: resolvablePools,
        oneOffClosures,
        yearlyClosures,
        forDateLA: currentDate,
      }),
    [resolvablePools, oneOffClosures, yearlyClosures, currentDate],
  );
  const closedLocationIds = useMemo(() => {
    const set = new Set<string>();
    for (const closure of oneOffClosures) {
      if (closureCoversDate(closure, currentDate)) set.add(closure.locationId);
    }
    for (const closure of yearlyClosures) {
      if (yearlyClosureCoversDate(closure, currentDate)) set.add(closure.locationId);
    }
    return set;
  }, [oneOffClosures, yearlyClosures, currentDate]);

  // ADR 043: which lesson lengths the parent can self-book right now.
  // Derived from the current swimmer-count selection. When 0 or >4
  // swimmers are selected we fall back to allowing all three — the
  // swimmer count isn't a valid booking shape at that point, so the
  // chip gating would be misleading. The Zod refinement + handler
  // still catch anything invalid at submit.
  useEffect(() => {
    if (pickedByUser) return;
    // Never move dates that are already picked to a different pool.
    if (hasInProgressWork || effectiveRecurringWeekday !== null) return;
    if (defaultForDate === null) return;
    if (defaultForDate === locationId) return;
    weekPrefetch.reset();
    setLocationId(defaultForDate);
    setSelectedStartsAt(null);
    setTooSoon(false);
    refetchVisibleRange();
    // weekPrefetch / refetch intentionally omitted — their identity changes
    // every render; the effect reruns only when the date-dependent resolver
    // winner changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultForDate, pickedByUser]);

  // The length is shared by every picked date. Dates keep their start times;
  // the next preview flags any that don't fit the new length.
  function handleDurationChange(nextMinutes: LessonDurationMinutes) {
    if (nextMinutes === durationMinutes) return;
    weekPrefetch.reset();
    setDurationMinutes(nextMinutes);
    setMultiplePicks((current) =>
      current.map((pick) => ({ ...pick, durationMinutes: nextMinutes })),
    );
    setPattern((current) => current.map((pair) => ({ ...pair, durationMinutes: nextMinutes })));
    // Swapped times were suggested for the old length.
    setOverridesMap(new Map());
    setPreviewPicks([]);
    setSelectedStartsAt(null);
    setTooSoon(false);
    refetchVisibleRange();
    if (bookingMode !== "recurring" || locationId === null) return;
    if (recurringStartDate !== "") {
      void loadRecurringStartWeek(recurringStartDate, nextMinutes, locationId);
    } else if (effectiveRecurringWeekday !== null) {
      void findRecurringStart(effectiveRecurringWeekday, nextMinutes, locationId);
    }
  }

  // A swimmer aged 3 or under only takes 30-minute lessons. Runs when they're
  // picked and when the date moves to one where they're still that young.
  useEffect(() => {
    if (needsShortLength) handleDurationChange(SHORT_LESSON_MINUTES);
    // handleDurationChange changes every render and does nothing once the
    // length already matches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsShortLength, durationMinutes]);

  function prevWeek() {
    const newMonday = addDaysToDateStr(mondayStr, -7);
    setCurrentDate(newMonday);
    setSelectedStartsAt(null);
    setTooSoon(false);
    setFetchSpec((previous) => ({ mode: "week", monday: newMonday, key: previous.key + 1 }));
  }

  function nextWeek() {
    const newMonday = addDaysToDateStr(mondayStr, 7);
    setCurrentDate(newMonday);
    setSelectedStartsAt(null);
    setTooSoon(false);
    setFetchSpec((previous) => ({ mode: "week", monday: newMonday, key: previous.key + 1 }));
  }

  function showMonth(nextMonthStr: string) {
    // The current month opens on today, so the page never sits on a past date.
    const newDate = nextMonthStr === todayMonthStr ? today : `${nextMonthStr}-01`;
    setCurrentDate(newDate);
    setSelectedStartsAt(null);
    setTooSoon(false);
    setFetchSpec((previous) => ({ mode: "month", monthStr: nextMonthStr, key: previous.key + 1 }));
  }

  function prevMonth() {
    showMonth(addMonthsToMonthStr(monthStr, -1));
  }

  function nextMonth() {
    showMonth(addMonthsToMonthStr(monthStr, 1));
  }

  function goToday() {
    setCurrentDate(today);
    setSelectedStartsAt(null);
    setTooSoon(false);
    setFetchSpec((previous) => ({ mode: "search", key: previous.key + 1 }));
  }

  function handleMonthDayClick(date: string) {
    setCurrentDate(date);
    setCalendarView("week");
    setSelectedStartsAt(null);
    setTooSoon(false);
    setFetchSpec((previous) => ({ mode: "week", monday: getMondayOfWeek(date), key: previous.key + 1 }));
  }

  function handleSwimmersChange(ids: string[]) {
    // The swimmers are shared by every picked date, like the length.
    setSwimmerIds(ids);
    setMultiplePicks((current) => current.map((pick) => ({ ...pick, swimmerIds: [...ids] })));
    setPattern((current) => current.map((pair) => ({ ...pair, swimmerIds: [...ids] })));
    setPreviewPicks([]);
    // ADR 043 auto-switch: when this group can't take the current length, move
    // to the shortest one it can. Outside 1 to 4 swimmers nothing is bookable,
    // so there's no length to move to.
    const count = ids.length;
    if (count !== 1 && count !== 2 && count !== 3 && count !== 4) return;
    if (!isParentBookableLength(durationMinutes, count)) {
      handleDurationChange(shortestAllowedLength(count));
    }
  }

  function handleConfirmSingle() {
    if (!selectedStartsAt || !locationId) return;
    if (swimmerIds.length === 0) {
      flagMissingSwimmer();
      return;
    }
    if (isBookingBlocked) return;
    // Pre-submit shortfall guard — surface the insufficient-funds modal
    // without the round-trip when the balance is already known to be
    // short. The server still has the final word; a race there lands on
    // the same modal via the existing 422 insufficient_balance handler.
    if (balanceCents !== null) {
      const priceCents = lessonPriceCents(
        durationMinutes,
        swimmerIds.length,
        alwaysChargeOneKidRate,
      );
      if (priceCents > balanceCents) {
        setShortfall({
          status: "insufficient_balance",
          balanceCents,
          priceCents,
          shortfallCents: priceCents - balanceCents,
          attempt: {
            startsAt: selectedStartsAt,
            durationMinutes,
            locationId,
            swimmerIds: [...swimmerIds],
          },
        });
        return;
      }
    }
    const form = new FormData();
    form.append("startsAt", selectedStartsAt);
    form.append("durationMinutes", String(durationMinutes));
    form.append("locationId", locationId);
    for (const id of swimmerIds) form.append("swimmerIds", id);
    startTransition(() => bookingFormAction(form));
  }

  const errorMessage =
    bookingState.status === "error" ? bookingState.message : fetchError;

  // Single-mode v2: desktop + phone both pick a day first, then show the
  // times for that day. Falls back to the first open day in the loaded
  // week (or the first day at all) so the picker always starts selected.
  const singleSelectedDay: WeekDayAvailability | null = (() => {
    if (bookingMode !== "single" || weekData === null) return null;
    if (selectedPhoneDay !== null) {
      const match = weekData.days.find((day) => day.date === selectedPhoneDay);
      if (match !== undefined) return match;
    }
    const firstOpen = weekData.days.find(
      (day) => day.dayState === "open" && day.openCount > 0,
    );
    return firstOpen ?? weekData.days[0] ?? null;
  })();
  const singleDayIsFull =
    singleSelectedDay !== null &&
    singleSelectedDay.dayState === "open" &&
    singleSelectedDay.openCount === 0;

  const [nextOpenDate, setNextOpenDate] = useState<string | null>(null);

  useEffect(() => {
    // Only resolve the next open date when the currently viewed day is
    // fully booked in single mode. For every other state the empty
    // block isn't shown, so we skip the fetch.
    if (
      bookingMode !== "single" ||
      !singleDayIsFull ||
      singleSelectedDay === null ||
      locationId === null
    ) {
      setNextOpenDate(null);
      return;
    }
    const fromDate = addDaysToDateStr(singleSelectedDay.date, 1);
    let cancelled = false;
    void findFirstAvailableDayAction({
      fromDate,
      durationMinutes,
      locationId,
    }).then((result) => {
      if (cancelled) return;
      if (result !== null) setNextOpenDate(result.firstAvailableDate);
      else setNextOpenDate(null);
    });
    return () => {
      cancelled = true;
    };
    // Intentionally depend on the resolved date string rather than the
    // whole day object so a re-render that produces an equivalent value
    // doesn't retrigger the fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    bookingMode,
    singleDayIsFull,
    singleSelectedDay?.date,
    durationMinutes,
    locationId,
  ]);

  function jumpToNextOpen() {
    if (nextOpenDate === null) return;
    const monday = getMondayOfWeek(nextOpenDate);
    setCurrentDate(nextOpenDate);
    setSelectedPhoneDay(nextOpenDate);
    setFetchSpec((previous) => ({ mode: "week", monday, key: previous.key + 1 }));
  }

  // ── Multi + Recurring v2 state ─────────────────────────────────────────────

  const multiPickedDates = useMemo(() => {
    const set = new Set<string>();
    for (const pick of multiplePicks) set.add(laDateFromIso(pick.startsAt));
    return set;
  }, [multiplePicks]);

  // Which day's time grid is currently shown in Multi mode. Reuses the
  // existing selectedPhoneDay state so day picking is unified across
  // phone + desktop.
  const multiCurrentDay: WeekDayAvailability | null = (() => {
    if (bookingMode !== "multiple" || weekData === null) return null;
    if (selectedPhoneDay !== null) {
      const match = weekData.days.find((day) => day.date === selectedPhoneDay);
      if (match !== undefined) return match;
    }
    // Default to the first day that already has a pick, else the first
    // open day in the loaded week.
    for (const day of weekData.days) {
      if (multiPickedDates.has(day.date)) return day;
    }
    return weekData.days.find((day) => day.dayState === "open" && day.openCount > 0)
      ?? weekData.days[0]
      ?? null;
  })();

  // Multi: time grid highlights the pick for the current day (if any).
  const multiCurrentDayPickStart = useMemo(() => {
    if (multiCurrentDay === null) return null;
    const dateKey = multiCurrentDay.date;
    const pick = multiplePicks.find((p) => laDateFromIso(p.startsAt) === dateKey);
    return pick?.startsAt ?? null;
  }, [multiCurrentDay, multiplePicks]);

  // Recurring v2: the user picks ONE weekday at a time. Derive the
  // selected weekday from the pattern, defaulting to null when empty.
  const selectedRecurringWeekday =
    pattern[0] !== undefined ? pattern[0].weekday : null;

  // The recurring time grid runs off the start date (not the currently-
  // viewed week). When the user picks a weekday, `findFirstOpenWeekdayAction`
  // scans forward up to 8 weeks for the next matching date with openings
  // and caches that week here so the grid can render without re-fetching.
  // On a parent-initiated Change the week is re-fetched to match the new
  // date; pattern time is cleared if it isn't open on the new day.
  const [recurringStartDayWeek, setRecurringStartDayWeek] =
    useState<WeekAvailabilityResponse | null>(null);
  const [recurringLookupStatus, setRecurringLookupStatus] =
    useState<"idle" | "searching" | "empty">("idle");

  const recurringStartDay = useMemo<WeekDayAvailability | null>(() => {
    if (recurringStartDate === "") return null;
    // Prefer the hop-forward cache when available (the week that covers
    // the parent-resolved start date). On resume the cache is empty but
    // the main weekData may already hold the restored start date, so
    // fall back to it before giving up.
    const fromCache = recurringStartDayWeek?.days.find(
      (day) => day.date === recurringStartDate,
    );
    if (fromCache !== undefined) return fromCache;
    const fromMain = weekData?.days.find((day) => day.date === recurringStartDate);
    return fromMain ?? null;
  }, [recurringStartDate, recurringStartDayWeek, weekData]);

  const selectedRecurringStartsAt = useMemo(() => {
    if (recurringStartDay === null) return null;
    const timeOfDay = pattern[0]?.timeOfDay;
    if (timeOfDay === undefined) return null;
    const slot = recurringStartDay.slots.find(
      (s) => laTimeOfDay(s.startsAt) === timeOfDay,
    );
    return slot?.startsAt ?? null;
  }, [recurringStartDay, pattern]);

  const recurringScheduleRows = useMemo(
    () =>
      buildScheduleRows({
        plannedStartsAt: plannedStartsAt.map((pick) => pick.startsAt),
        overrides: overridesMap,
        skippedIndexes,
        previewPicks,
      }),
    [plannedStartsAt, overridesMap, skippedIndexes, previewPicks],
  );

  const lastLessonDate = useMemo(() => {
    if (recurringStartDate === "") return null;
    if (recurringScheduleRows.length === 0) {
      return addDaysToDateStr(recurringStartDate, (recurringWeeks - 1) * 7);
    }
    const lastStart = lastLessonStart(recurringScheduleRows);
    return lastStart === null ? null : laDateFromIso(lastStart);
  }, [recurringStartDate, recurringScheduleRows, recurringWeeks]);

  const flaggedStateByStart = useMemo(() => {
    const flagged = new Map<string, BatchPickState>();
    for (const pick of multiplePicks) {
      const checked = previewPicks.find((preview) => isSameInstant(preview.startsAt, pick.startsAt));
      if (checked !== undefined && checked.state !== "available") {
        flagged.set(pick.startsAt, checked.state);
      }
    }
    return flagged;
  }, [multiplePicks, previewPicks]);

  // Each lookup for the recurring start week gets a number, so a slow answer
  // for an earlier weekday, length or pool can't overwrite a newer one.
  const recurringLookupRef = useRef(0);

  async function selectRecurringWeekday(weekday: number) {
    if (weekday === effectiveRecurringWeekday) return;
    // Switching weekday clears the pattern (one pair per booking in v2).
    clearPicks();
    setExplicitRecurringWeekday(weekday);
    if (locationId === null) return;
    await findRecurringStart(weekday, durationMinutes, locationId);
  }

  // Finds the first date with an opening on this weekday and starts there.
  async function findRecurringStart(
    weekday: number,
    lessonMinutes: LessonDurationMinutes,
    poolId: string,
  ) {
    const lookup = ++recurringLookupRef.current;
    setRecurringLookupStatus("searching");
    const result = await findFirstOpenWeekdayAction({
      weekday,
      fromDate: today,
      durationMinutes: lessonMinutes,
      locationId: poolId,
    });
    if (lookup !== recurringLookupRef.current) return;
    if (result === null) {
      setRecurringLookupStatus("empty");
      return;
    }
    setRecurringLookupStatus("idle");
    setRecurringStartDate(result.date);
    setRecurringStartDayWeek(result.weekData);
  }

  // Loads the week holding the start date. Returns it, or null when it
  // couldn't load or a newer lookup replaced this one.
  async function loadRecurringStartWeek(
    date: string,
    lessonMinutes: LessonDurationMinutes,
    poolId: string,
  ): Promise<WeekAvailabilityResponse | null> {
    const lookup = ++recurringLookupRef.current;
    const startWeek = await fetchRangeAction({
      view: "week",
      date: getMondayOfWeek(date),
      durationMinutes: lessonMinutes,
      locationId: poolId,
    });
    if (startWeek === null || lookup !== recurringLookupRef.current) return null;
    setRecurringLookupStatus("idle");
    setRecurringStartDayWeek(startWeek);
    return startWeek;
  }

  const [explicitRecurringWeekday, setExplicitRecurringWeekday] = useState<number | null>(null);
  const effectiveRecurringWeekday =
    selectedRecurringWeekday ?? explicitRecurringWeekday;

  // Change link on the Starts row: fetch the week holding the picked date,
  // update the cache, and clear the pattern's time if the new day no longer
  // offers it as available.
  async function handleRecurringStartDateChange(pickedDate: string) {
    if (locationId === null || effectiveRecurringWeekday === null) return;
    // A date on another weekday means "start from the next one after it".
    const pickedWeekday = laIsoWeekday(`${pickedDate}T12:00:00Z`);
    const date = addDaysToDateStr(
      pickedDate,
      (effectiveRecurringWeekday - pickedWeekday + 7) % 7,
    );
    const startWeek = await loadRecurringStartWeek(date, durationMinutes, locationId);
    if (startWeek === null) return;
    setExplicitRecurringWeekday(effectiveRecurringWeekday);
    setRecurringStartDate(date);
    setWeeksNotice(null);
    const newDay = startWeek.days.find((day) => day.date === date) ?? null;
    const timeOfDay = pattern[0]?.timeOfDay;
    if (newDay !== null && timeOfDay !== undefined) {
      if (!patternTimeAvailableOnDay(newDay, timeOfDay)) {
        setPattern([]);
      }
    }
  }

  function pickRecurringTime(startsAt: string, state: string) {
    if (state !== "available") return;
    if (swimmerIds.length === 0) {
      flagMissingSwimmer();
      return;
    }
    const weekday = laIsoWeekday(startsAt);
    const timeOfDay = laTimeOfDay(startsAt);
    const laDate = laDateFromIso(startsAt);
    // v2 recurring supports a single (weekday, time) pair. If an existing
    // pair exists for a different weekday, discard it. If one exists for
    // the same weekday with a different time, replace it.
    const existing = pattern.find(
      (pair) => pair.weekday === weekday && pair.timeOfDay === timeOfDay,
    );
    if (existing !== undefined) {
      // Deselect: tap the same time again to clear.
      setPattern([]);
      return;
    }
    // Only set the start date on the very first pick for this weekday —
    // subsequent time taps should stay on the resolved start date, not
    // jump the series forward to whatever week the slot was clicked in.
    if (recurringStartDate === "") setRecurringStartDate(laDate);
    setPattern([
      {
        weekday,
        timeOfDay,
        durationMinutes,
        swimmerIds: [...swimmerIds],
      },
    ]);
  }

  // ── Display strings for the bar + desktop summary ──────────────────────────

  const poolNameById = useMemo(
    () => new Map(locations.map((location) => [location.id, location.name])),
    [locations],
  );
  const poolName = locationId === null ? "" : (poolNameById.get(locationId) ?? "");
  const swimmerNames = useMemo(
    () =>
      swimmerIds
        .map((id) => nameBySwimmerId.get(id) ?? "")
        .filter((name) => name.length > 0),
    [swimmerIds, nameBySwimmerId],
  );
  const swimmerNamesText = formatSwimmerListShort(swimmerNames);

  const blockedReason =
    bookingBlock?.message ?? (isSeriesTooShort ? SERIES_DOES_NOT_FIT_MESSAGE : null);

  const bookSummary = useMemo(() => {
    const hasSwimmers = swimmerIds.length > 0;
    const pluralSwimmers = `${swimmerIds.length} swimmer${swimmerIds.length === 1 ? "" : "s"}`;
    const swimmerPrefix = swimmerNamesText.length > 0 ? swimmerNamesText : hasSwimmers ? pluralSwimmers : "";
    const priceLabel = formatDollars(totalPriceCents);
    const pricePerLesson = formatDollars(
      lessonPriceCents(durationMinutes, swimmerIds.length, alwaysChargeOneKidRate),
    );

    // Pre-submit balance guard shared by all three modes. Keep the
    // existing onConfirm (opens the shortfall modal for Single, the
    // review sheet for batch/recurring — both of which are "the
    // existing add-funds / insufficient-funds flow"), but relabel the
    // primary button so the parent knows tapping it starts an add-funds
    // flow rather than a booking. Server 422 stays as the backstop.
    function shortfallLabel(base: string, hasAnyPick: boolean): string {
      if (!hasAnyPick) return base;
      if (balanceCents === null) return base;
      if (totalPriceCents <= balanceCents) return base;
      return "Add funds to book";
    }

    if (bookingMode === "single") {
      const hasSelection = selectedStartsAt !== null && !tooSoon;
      const title = hasSelection
        ? formatSlotRangeWithDate(selectedStartsAt, durationMinutes)
            .split(" \u00b7 ")
            .slice(0, 2)
            .join(" \u00b7 ")
        : tooSoon
          ? buildTooSoonHeadline(bookingMinAdvanceHours)
          : "Pick a time";
      const subtitleParts: string[] = [];
      if (swimmerPrefix.length > 0) subtitleParts.push(swimmerPrefix);
      subtitleParts.push(`${durationMinutes} min`);
      if (hasSwimmers && !isBookingBlocked) subtitleParts.push(pricePerLesson);
      const subtitle = subtitleParts.join(" \u00b7 ");
      const blockLabel = hasSelection ? formatDateOnly(selectedStartsAt) : "";
      const blockDetail = hasSelection
        ? formatTimeRangeOnly(selectedStartsAt, durationMinutes)
        : tooSoon
          ? buildTooSoonHeadline(bookingMinAdvanceHours)
          : "";
      return {
        title,
        subtitle,
        buttonLabel: shortfallLabel("Confirm", hasSelection),
        heading: `${swimmerPrefix.length > 0 ? swimmerPrefix : "Pick who's swimming"} \u00b7 ${durationMinutes} min`,
        subheading: poolName,
        blockLabel,
        blockDetail,
        hasAnyPick: hasSelection,
        canConfirm: hasSelection && hasSwimmers && !isBookingBlocked,
        lessonCount: 1,
        isConfirming: isBooking,
        onConfirm: handleConfirmSingle,
        needsApproval: weekData?.needsApproval ?? false,
      };
    }

    if (bookingMode === "multiple") {
      const count = multiplePicks.length;
      const dateList = count > 0 ? multiplePicks.map((pick) => shortMonthDay(pick.startsAt)).join(", ") : "";
      const title = count > 0 ? `${count} lesson${count === 1 ? "" : "s"} \u00b7 ${dateList}` : "Pick dates";
      const subtitleParts: string[] = [];
      if (swimmerPrefix.length > 0) subtitleParts.push(swimmerPrefix);
      subtitleParts.push(`${durationMinutes} min each`);
      if (count > 0) subtitleParts.push(priceLabel);
      const subtitle = subtitleParts.join(" \u00b7 ");
      return {
        title,
        subtitle,
        buttonLabel: shortfallLabel(
          count > 0 ? `Book ${count}` : "Book",
          count >= BATCH_LESSON_MIN && hasSwimmers,
        ),
        heading: count > 0 ? `${count} lesson${count === 1 ? "" : "s"} \u00b7 ${durationMinutes} min` : "No dates yet",
        subheading: swimmerPrefix.length > 0 ? swimmerPrefix : "",
        blockLabel: count > 0 ? dateList : "",
        blockDetail: count > 0 ? `${count} \u00d7 ${pricePerLesson}` : "",
        hasAnyPick: count > 0,
        canConfirm: count >= BATCH_LESSON_MIN && hasSwimmers && !isBookingBlocked,
        lessonCount: count,
        isConfirming: isSubmitting,
        onConfirm: openReview,
        needsApproval: previewNeedsApproval || (weekData?.needsApproval ?? false),
      };
    }

    // Recurring
    const pair = pattern[0];
    const total = effectiveRecurringPicks.length;
    if (pair === undefined || total === 0) {
      return {
        title: "Pick a weekday and time",
        subtitle: swimmerPrefix.length > 0 ? `${swimmerPrefix} \u00b7 ${durationMinutes} min` : `${durationMinutes} min`,
        buttonLabel: "Book",
        heading: "No schedule yet",
        subheading: swimmerPrefix.length > 0 ? swimmerPrefix : "",
        blockLabel: "",
        blockDetail: "",
        hasAnyPick: false,
        canConfirm: false,
        lessonCount: 0,
        isConfirming: isSubmitting,
        onConfirm: openReview,
        needsApproval: previewNeedsApproval || (weekData?.needsApproval ?? false),
      };
    }
    const weekdayLabel = weekdayPlural(pair.weekday);
    const timeLabel = formatHHMMto12h(pair.timeOfDay);
    const title = `${weekdayLabel} \u00b7 ${timeLabel} \u00b7 ${total} lesson${total === 1 ? "" : "s"}`;
    const subtitleParts: string[] = [];
    if (swimmerPrefix.length > 0) subtitleParts.push(swimmerPrefix);
    subtitleParts.push(`${durationMinutes} min`);
    subtitleParts.push(priceLabel);
    return {
      title,
      subtitle: subtitleParts.join(" \u00b7 "),
      buttonLabel: shortfallLabel(
        `Book ${total}`,
        total >= BATCH_LESSON_MIN && hasSwimmers,
      ),
      heading: `${weekdayLabel} \u00b7 ${timeLabel}`,
      subheading: swimmerPrefix.length > 0 ? `${swimmerPrefix} \u00b7 ${durationMinutes} min` : `${durationMinutes} min`,
      blockLabel: `${total} lesson${total === 1 ? "" : "s"}`,
      blockDetail: recurringStartDate !== "" ? `Starts ${formatDayLabel(recurringStartDate)}` : "",
      hasAnyPick: true,
      canConfirm:
        total >= BATCH_LESSON_MIN && hasSwimmers && !isBookingBlocked && !isSeriesTooShort,
      lessonCount: total,
      isConfirming: isSubmitting,
      onConfirm: openReview,
      needsApproval: previewNeedsApproval || (weekData?.needsApproval ?? false),
    };
    // handleConfirmSingle + openReview are stable function refs defined
    // in the same render; their identity would shift every render and
    // thrash this memo without changing the output. Omit on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    bookingMode,
    selectedStartsAt,
    tooSoon,
    durationMinutes,
    swimmerIds.length,
    swimmerNamesText,
    multiplePicks,
    pattern,
    effectiveRecurringPicks.length,
    totalPriceCents,
    balanceCents,
    isBooking,
    isSubmitting,
    weekData?.needsApproval,
    previewNeedsApproval,
    bookingMinAdvanceHours,
    poolName,
    recurringStartDate,
    isBookingBlocked,
    isSeriesTooShort,
    alwaysChargeOneKidRate,
  ]);

  function changeCalendarView(view: CalendarView) {
    setCalendarView(view);
    setFetchSpec((previous) =>
      view === "week"
        ? { mode: "search", key: previous.key + 1 }
        : { mode: "month", monthStr: getMonthStr(currentDate), key: previous.key + 1 },
    );
  }

  const viewToggle = <CalendarViewToggle view={calendarView} onChange={changeCalendarView} />;

  // ── Early returns ──────────────────────────────────────────────────────────

  if (householdFailed) {
    return (
      <ErrorShell
        title="Unable to load your account data."
        detail="Please refresh the page."
      />
    );
  }

  if (isViewer) {
    return (
      <ErrorShell
        title="Booking is for household owners and managers."
        detail="Ask the household owner for booking access."
      />
    );
  }

  if (locations.length === 0) {
    return (
      <ErrorShell
        title="No pools configured."
        detail="Add a home pool in household settings."
      />
    );
  }

  return (
    <>
      <BookHero />
      <WaveDivider from="section" to="background" />
      <div className="mx-auto max-w-content px-page pt-5 pb-tab-safe tablet:pt-6 desktop:pt-8 desktop:pb-32 flex flex-col gap-5">
        {/* Resume banner for the parent returning from a Stripe top-up
            that was started mid-booking (ADR 036 Phase 5). Reads its
            state from sessionStorage + the URL; renders nothing when
            not resuming. */}
        <CreditReturnNotice
          status={creditReturn.status}
          balanceCents={balanceCents}
          onCheckAgain={creditReturn.checkAgain}
        />
        <BookResumeBanner
          swimmerNames={nameBySwimmerId}
          poolNames={poolNameById}
          alwaysChargeOneKidRate={alwaysChargeOneKidRate}
          isCreditPending={creditReturn.status === "waiting"}
          onBooked={(state) => {
            router.push(`/dashboard?booked=${state.lessonId}`);
          }}
          onInsufficient={(state) => {
            setShortfall(state);
          }}
        />

        {swimmers.length === 0 && (
          <p className="text-sm text-text-secondary">
            Add swimmers to your household to book.
          </p>
        )}

      <div
        className={
          bookingMode === "single"
            ? "desktop:grid desktop:grid-cols-[1fr_360px] desktop:gap-6 desktop:items-start"
            : ""
        }
      >
        <div className="flex flex-col gap-4">
      <BookModeSwitch mode={bookingMode} onChange={requestModeChange} />
      <BookSetupCard
        locations={locations}
        swimmers={namedSwimmers}
        locationId={locationId}
        defaultLocationId={defaultForDate}
        closedLocationIds={closedLocationIds}
        durationMinutes={durationMinutes}
        swimmerIds={swimmerIds}
        bookingBlock={bookingBlock}
        shortLessonName={needsShortLength ? (shortLessonNames[0] ?? null) : null}
        alwaysChargeOneKidRate={alwaysChargeOneKidRate}
        hasHomePool={hasHomePool}
        swimmerErrorNonce={swimmerErrorNonce}
        onLocationChange={handleLocationChange}
        onDurationChange={handleDurationChange}
        onSwimmersChange={handleSwimmersChange}
      />

      {/* Calendar card. Top-row header (toggle + Today), second nav
          row (WeekNav for week view; a compact prev/label/next row for
          month view), then availability state + the grid + a quiet one-
          liner legend. */}
      <section
        aria-label="Calendar"
        data-testid="calendar-card"
        className="rounded-card border border-border bg-background p-4 tablet:p-5 flex flex-col gap-4"
      >
        {bookingMode === "single" ? (
          // Phones: month name on its own line, toggle and arrows below it.
          <div className="flex flex-wrap items-center justify-between gap-3">
            {viewToggle}
            <div className="contents tablet:flex tablet:items-center tablet:gap-3">
              <span
                className="order-first w-full tablet:order-none tablet:w-auto font-heading text-[20px] text-heading"
                data-testid="calendar-month-label"
              >
                {formatMonthLabel(currentDate)}
              </span>
              <div className="flex gap-2">
                <NavChevron
                  direction="prev"
                  disabled={calendarView === "week" ? disablePrevWeek : disablePrevMonth}
                  onClick={calendarView === "week" ? prevWeek : prevMonth}
                  label={calendarView === "week" ? "Previous week" : "Previous month"}
                />
                <NavChevron
                  direction="next"
                  disabled={calendarView === "week" ? disableNextWeek : disableNextMonth}
                  onClick={calendarView === "week" ? nextWeek : nextMonth}
                  label={calendarView === "week" ? "Next week" : "Next month"}
                />
              </div>
            </div>
          </div>
        ) : (
          <>
        <div className="flex items-center justify-between gap-3">
          {viewToggle}
          <button
            type="button"
            onClick={goToday}
            className="min-h-[44px] px-2 text-sm font-semibold text-link hover:text-link-hover cursor-pointer transition-colors duration-150 motion-reduce:transition-none"
            data-testid="calendar-today-link"
          >
            Today
          </button>
        </div>

        {calendarView === "week" ? (
          <WeekNav
            mondayStr={mondayStr}
            onPrev={prevWeek}
            onNext={nextWeek}
            todayStr={today}
            disablePrev={disablePrevWeek}
            disableNext={disableNextWeek}
          />
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={prevMonth}
              aria-label="Previous month"
              disabled={disablePrevMonth}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-button border border-border text-text cursor-pointer hover:bg-surface-soft transition-colors duration-150 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
            >
              &lsaquo;
            </button>
            <span className="text-base font-bold text-heading flex-1 min-w-0 text-center tabular-nums truncate">
              {formatMonthLabel(currentDate)}
            </span>
            <button
              type="button"
              onClick={nextMonth}
              aria-label="Next month"
              disabled={disableNextMonth}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-button border border-border text-text cursor-pointer hover:bg-surface-soft transition-colors duration-150 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
            >
              &rsaquo;
            </button>
          </div>
        )}
          </>
        )}

        {isFetching && (
          <div className="flex items-center gap-3 text-text-secondary py-8 justify-center">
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
            <span className="text-sm">Loading availability…</span>
          </div>
        )}

        {!isFetching && fetchError !== null && (
          <div className="rounded-card border border-border p-6 flex flex-col items-center gap-4">
            {calendarView === "week" && (
              <div className="hidden tablet:grid grid-cols-7 gap-1 w-full">
                {Array.from({ length: 7 }, (_, index) => (
                  <div key={index} className="text-center text-xs text-text-secondary py-2">
                    {formatDayLabel(addDaysToDateStr(mondayStr, index))}
                  </div>
                ))}
              </div>
            )}
            <p className="text-sm text-text-secondary">{fetchError}</p>
            <button
              type="button"
              onClick={() => setFetchSpec((spec) => ({ ...spec, key: spec.key + 1 }))}
              className="min-h-[44px] px-5 rounded-button border-2 border-button-outline text-button-outline text-sm font-semibold cursor-pointer transition-opacity duration-150 motion-reduce:transition-none hover:opacity-70 active:scale-[0.97]"
            >
              Retry
            </button>
          </div>
        )}

        {!isFetching && noAvailability && calendarView === "week" && (
          <p className="text-sm text-text-secondary py-4 text-center">
            No open times in the next 10 weeks. Check back later or contact Jason directly.
          </p>
        )}

        {calendarView === "month" && !isFetching && fetchError === null && monthData !== null && (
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
        )}

        {calendarView === "week" && !isFetching && fetchError === null && weekData !== null && !noAvailability && (
          bookingMode === "single" ? (
            <>
              <BookDayPicker
                days={weekData.days}
                selectedDate={singleSelectedDay?.date ?? null}
                todayStr={today}
                onDaySelect={setSelectedPhoneDay}
              />
              {singleSelectedDay !== null && (
                singleDayIsFull ? (
                  <BookEmptyDay
                    isToday={singleSelectedDay.date === today}
                    nextOpenDate={nextOpenDate}
                    onJumpToNextOpen={jumpToNextOpen}
                  />
                ) : (
                  <BookTimeGrid
                    day={singleSelectedDay}
                    durationMinutes={durationMinutes}
                    selectedStartsAt={selectedStartsAt}
                    bookingMinAdvanceHours={bookingMinAdvanceHours}
                    onSlotClick={handleSlotClick}
                  />
                )
              )}
            </>
          ) : bookingMode === "multiple" ? (
            <>
              <BookDayPicker
                days={weekData.days}
                mode="multi"
                pickedDates={multiPickedDates}
                selectedDate={multiCurrentDay?.date ?? null}
                todayStr={today}
                onDaySelect={setSelectedPhoneDay}
              />
              <p className="text-xs text-text-secondary">
                Tap every day you want. Pick a time for each.
              </p>
              {multiCurrentDay !== null && (
                <BookTimeGrid
                  day={multiCurrentDay}
                  durationMinutes={durationMinutes}
                  selectedStartsAt={multiCurrentDayPickStart}
                  bookingMinAdvanceHours={bookingMinAdvanceHours}
                  onSlotClick={handleSlotClick}
                />
              )}
            </>
          ) : (
            // Recurring: weekday pills + sample time grid + start + weeks live
            // inside BookRecurringControls below; nothing else inside the
            // calendar card for this mode.
            <BookRecurringControls
              weekData={weekData}
              startDay={recurringStartDay}
              lookupStatus={recurringLookupStatus}
              selectedWeekday={effectiveRecurringWeekday}
              selectedStartsAt={selectedRecurringStartsAt}
              durationMinutes={durationMinutes}
              bookingMinAdvanceHours={bookingMinAdvanceHours}
              recurringWeeks={recurringWeeks}
              recurringStartDate={recurringStartDate}
              maxWeeks={maxRecurringWeeks}
              weeksNotice={weeksNotice}
              lastLessonDate={lastLessonDate}
              onSelectWeekday={selectRecurringWeekday}
              onSelectTime={pickRecurringTime}
              onChangeWeeks={changeRecurringWeeks}
              onChangeStartDate={handleRecurringStartDateChange}
            />
          )
        )}
      </section>

      {bookingMode === "multiple" && (
        <BookDatesList
          picks={multiplePicks}
          flaggedStates={flaggedStateByStart}
          bookingMinAdvanceHours={bookingMinAdvanceHours}
          onRemove={removeMultiplePick}
        />
      )}

      {bookingMode === "recurring" && recurringScheduleRows.length > 0 && (
        <BookRecurringSchedule
          rows={recurringScheduleRows}
          hasCheckFailed={previewError !== null || blockedReason !== null || swimmerIds.length === 0}
          bookingMinAdvanceHours={bookingMinAdvanceHours}
        />
      )}

      {calendarView === "week" && errorMessage !== null && (
        <p role="alert" className="text-sm text-danger text-center">
          <SessionErrorText message={errorMessage} returnPath={RESUME_BOOKING_PATH} />
        </p>
      )}
        </div>

        <BookSummaryCard
          heading={bookSummary.heading}
          subheading={bookSummary.subheading}
          blockLabel={bookSummary.blockLabel}
          blockDetail={bookSummary.blockDetail}
          buttonLabel={bookSummary.buttonLabel}
          needsApproval={bookSummary.needsApproval}
          lessonCount={bookSummary.lessonCount}
          blockedReason={blockedReason}
          hasAnyPick={bookSummary.hasAnyPick}
          balanceCents={balanceCents}
          totalPriceCents={totalPriceCents}
          canConfirm={bookSummary.canConfirm}
          isConfirming={bookSummary.isConfirming}
          onConfirm={bookSummary.onConfirm}
        />
      </div>

      {calendarView === "week" && (
        <BookConfirmBar
          title={bookSummary.title}
          subtitle={bookSummary.subtitle}
          buttonLabel={bookSummary.buttonLabel}
          needsApproval={bookSummary.needsApproval}
          lessonCount={bookSummary.lessonCount}
          blockedReason={blockedReason}
          hasAnyPick={bookSummary.hasAnyPick}
          balanceCents={balanceCents}
          totalPriceCents={totalPriceCents}
          canConfirm={bookSummary.canConfirm}
          isConfirming={bookSummary.isConfirming}
          onConfirm={bookSummary.onConfirm}
        />
      )}

      <form
        action={bookingFormAction}
        aria-hidden="true"
        className="sr-only"
        tabIndex={-1}
      >
        {selectedStartsAt !== null && (
          <input type="hidden" name="startsAt" value={selectedStartsAt} />
        )}
        <input type="hidden" name="durationMinutes" value={durationMinutes} />
        {locationId !== null && (
          <input type="hidden" name="locationId" value={locationId} />
        )}
        {swimmerIds.map((id) => (
          <input key={id} type="hidden" name="swimmerIds" value={id} />
        ))}
      </form>

      <ReviewSheet
        open={reviewOpen}
        mode={bookingMode === "recurring" ? "recurring" : "multiple"}
        poolName={poolName}
        alwaysChargeOneKidRate={alwaysChargeOneKidRate}
        creditReturn={creditReturn}
        previewPicks={previewPicks}
        swimmers={namedSwimmers.map(({ id, displayName }) => ({ id, firstName: displayName }))}
        skippedIndexes={skippedIndexes}
        removedIndexes={removedIndexes}
        isLoading={isPreviewLoading}
        previewError={previewError}
        submitError={submitError}
        canSubmit={canSubmitReview && batchShortBy === 0 && batchShortfall === null}
        isSubmitting={isSubmitting}
        needsApproval={previewNeedsApproval}
        bookingMinAdvanceHours={bookingMinAdvanceHours}
        success={success}
        balanceCents={balanceCents}
        totalPriceCents={totalPriceCents}
        serverShortfall={batchShortfall}
        {...(bookDisabledReason !== null && { bookDisabledReason })}
        onClose={closeReview}
        onApplySuggestion={handleApplySuggestion}
        onSkip={handleSkipIndex}
        onRemove={handleRemoveIndex}
        onUnskip={handleUnskipIndex}
        onBook={handleBookBatch}
        onBackToCalendar={handleBackToCalendar}
        onBackToDashboard={handleBackToDashboard}
        onBuyPackage={handleBatchBuyPackage}
        onAddCredit={handleBatchAddCredit}
        addCreditCents={addCreditCents}
        isAddingCredit={isAddingCredit}
      />

      <ConfirmDiscardDialog
        open={pendingMode !== null}
        title="Switch booking mode?"
        message="Your current picks will be cleared when you switch modes."
        confirmLabel="Switch and clear"
        cancelLabel="Keep editing"
        onConfirm={() => pendingMode && applyModeChange(pendingMode)}
        onCancel={cancelModeChange}
      />

      <ConfirmDiscardDialog
        open={pendingLocationId !== null}
        title="Switch pools?"
        message={`Open times are different at ${
          poolNameById.get(pendingLocationId ?? "") ?? "the other pool"
        }, so the dates you picked will be cleared.`}
        confirmLabel="Switch and clear"
        cancelLabel="Keep my dates"
        onConfirm={() => pendingLocationId && applyLocationChange(pendingLocationId)}
        onCancel={() => setPendingLocationId(null)}
      />

      {shortfall ? (
        <InsufficientBalanceModal
          balanceCents={shortfall.balanceCents}
          priceCents={shortfall.priceCents}
          attempt={shortfall.attempt}
          alwaysChargeOneKidRate={alwaysChargeOneKidRate}
          creditReturn={creditReturn}
          onClose={() => setShortfall(null)}
        />
      ) : null}
      </div>
    </>
  );
}

// ── Error-state shell ────────────────────────────────────────────────────────

interface ErrorShellProps {
  title: string;
  detail: string;
}

function ErrorShell({ title, detail }: ErrorShellProps) {
  return (
    <>
      <BookHero />
      <WaveDivider from="section" to="background" />
      <div className="mx-auto max-w-content px-page pt-6 pb-tab-safe tablet:pt-8 desktop:pb-32">
        <div className="rounded-card border border-border p-5 text-center max-w-lg mx-auto">
          <p className="font-semibold text-text">{title}</p>
          <p className="text-text-secondary text-sm mt-1">{detail}</p>
        </div>
      </div>
    </>
  );
}

