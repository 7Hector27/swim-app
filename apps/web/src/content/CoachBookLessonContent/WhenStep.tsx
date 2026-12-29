"use client";

import { useCallback, useState } from "react";
import {
  BATCH_LESSON_MAX,
  clampSwimmerCount,
  priceForLesson,
  type CoachBatchPreviewBody,
  type CoachBookingWarnings,
  type CoachChargeType,
  type CoachHouseholdSearchResult,
  type LessonDurationMinutes,
  type LessonLocation,
  type PoolClosure,
  type PoolClosureYearly,
} from "@swim-app/shared";

import CoachTimePicker from "@/components/CoachTimePicker";
import { formatTimeOption, laDateOfIso } from "@/components/CoachTimePicker/helpers";
import InlineError from "@/components/InlineError";
import BookingCard from "./BookingCard";
import ChoiceGroup from "./ChoiceGroup";
import DetailRows from "./DetailRows";
import PickList from "./PickList";
import SummaryCard from "./SummaryCard";
import WeeklyPanel from "./WeeklyPanel";
import {
  fetchCoachRangeAction,
  fetchCoachWeekLessonsAction,
  submitCoachBatchAction,
  submitCoachBookingAction,
} from "./actions";
import {
  activeWarningKeys,
  bookButtonLabel,
  buildLocationOptions,
  closedPoolIds,
  defaultPoolFor,
  homePoolTagLabel,
  effectiveLength,
  emptyWarnings,
  familyLabel,
  formatDateAndTime,
  isLengthAllowed,
  pickedSwimmers,
  submitErrorCopy,
  swimmerFullName,
  togglePick,
  warningCopy,
  type BookedResult,
  type BookingMode,
} from "./helpers";
import { useBatchPreview } from "./useBatchPreview";
import { useWeeklyTimeOptions } from "./useWeeklyTimeOptions";
import {
  firstWeeklyDate,
  isoWeekdayOf,
  pickProblem,
  planWeeks,
  WEEKLY_DEFAULT_WEEKS,
  weekdayName,
  weeklyRuleLine,
  type WeekChoice,
} from "./weeklyPlan";

interface Props {
  // Hidden while the coach is back on Who, so nothing picked here is lost.
  isHidden: boolean;
  household: CoachHouseholdSearchResult;
  swimmerIds: string[];
  namedPools: LessonLocation[];
  // Null while loading.
  homePools: LessonLocation[] | null;
  oneOffClosures: PoolClosure[];
  yearlyClosures: PoolClosureYearly[];
  bookingMaxAdvanceWeeks: number;
  // LA date, YYYY-MM-DD.
  today: string;
  balanceCents: number | null;
  onBalanceChange: (balanceCents: number) => void;
  onChangeWho: () => void;
  onBooked: (result: BookedResult) => void;
}

interface SinglePick {
  startsAt: string;
  isCustom: boolean;
}

const LENGTHS: LessonDurationMinutes[] = [30, 45, 60];
const FIELD_LABEL =
  "mb-2 font-body text-xs font-bold uppercase tracking-[0.08em] text-text-secondary";
const TAKEN_MESSAGE = "That time isn't available anymore. Pick another one.";

export default function WhenStep({
  isHidden,
  household,
  swimmerIds,
  namedPools,
  homePools,
  oneOffClosures,
  yearlyClosures,
  bookingMaxAdvanceWeeks,
  today,
  balanceCents,
  onBalanceChange,
  onChangeWho,
  onBooked,
}: Props) {
  const [mode, setMode] = useState<BookingMode>("single");
  const [chosenLength, setChosenLength] = useState<LessonDurationMinutes>(30);
  const [chosenPoolId, setChosenPoolId] = useState<string | null>(null);
  const [viewedDate, setViewedDate] = useState(today);
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const [singlePick, setSinglePick] = useState<SinglePick | null>(null);
  const [severalPicks, setSeveralPicks] = useState<string[]>([]);
  const [chosenWeekday, setChosenWeekday] = useState<number | null>(null);
  const [chosenTime, setChosenTime] = useState<string | null>(null);
  const [weeks, setWeeks] = useState(WEEKLY_DEFAULT_WEEKS);
  const [choices, setChoices] = useState<ReadonlyMap<string, WeekChoice>>(new Map());
  const [chargeType, setChargeType] = useState<CoachChargeType>("balance");
  const [warnings, setWarnings] = useState<CoachBookingWarnings | null>(null);
  const [acknowledged, setAcknowledged] = useState<CoachBookingWarnings>(emptyWarnings);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Bumped when the server says a time was taken, so open times reload.
  const [refreshToken, setRefreshToken] = useState(0);

  const durationMinutes = effectiveLength(mode, chosenLength, swimmerIds.length);
  const priceCents = priceForLesson(durationMinutes, clampSwimmerCount(swimmerIds.length));

  // Weekly starts from whatever the coach was already looking at.
  const weeklyAnchorPick = singlePick?.startsAt ?? severalPicks[0] ?? null;
  const anchorDate = weeklyAnchorPick === null ? today : laDateOfIso(weeklyAnchorPick);
  const weekday =
    chosenWeekday ??
    isoWeekdayOf(weeklyAnchorPick === null ? (activeDate ?? today) : anchorDate);
  const firstWeekdayDate = firstWeeklyDate({
    anchorDate,
    weekday,
    timeOfDay: "23:59",
    nowMs: Date.now(),
  });

  // Pools. Until the coach picks one (or picks a time), the default follows
  // the dates on screen.
  const closures = { oneOff: oneOffClosures, yearly: yearlyClosures };
  const poolDate = mode === "weekly" ? firstWeekdayDate : viewedDate;
  const poolOptions = buildLocationOptions(household, namedPools, homePools ?? []);
  const locationId =
    homePools === null ? null : (chosenPoolId ?? defaultPoolFor(poolOptions, closures, poolDate));
  const closedIds = closedPoolIds(closures, poolDate);
  const locationName = (id: string) =>
    poolOptions.find((option) => option.id === id)?.name ?? "another pool";
  const poolName = locationId === null ? "" : locationName(locationId);

  const timeOptions = useWeeklyTimeOptions({
    isActive: mode === "weekly",
    date: firstWeekdayDate,
    locationId,
    durationMinutes,
  });
  const timeOfDay = chosenTime ?? timeOptions.defaultTime;
  const shownTimeOptions = Array.from(
    new Set([...timeOptions.times, ...(timeOfDay === null ? [] : [timeOfDay])]),
  ).sort();
  const startDate =
    timeOfDay === null
      ? null
      : firstWeeklyDate({ anchorDate, weekday, timeOfDay, nowMs: Date.now() });

  const preview = useBatchPreview(buildPreviewBody(), refreshToken);
  const previewPicks = preview.data?.picks ?? [];
  const plan = mode === "weekly" ? planWeeks(previewPicks, choices) : [];
  const bookedWeeks = plan.filter((week) => week.bookedStartsAt !== null);
  const flaggedCount = plan.filter((week) => week.status === "flagged").length;
  const problems = new Map(
    mode === "several" && preview.isCurrent
      ? previewPicks.flatMap((pick) => {
          const problem = pickProblem(pick);
          return problem === null ? [] : [[pick.startsAt, problem] as const];
        })
      : [],
  );

  const lessonCount =
    mode === "single"
      ? singlePick === null
        ? 0
        : 1
      : mode === "several"
        ? severalPicks.length
        : bookedWeeks.length;
  const chargeCents = mode === "single" ? priceCents : priceCents * lessonCount;
  const isBatchReady =
    preview.isCurrent && !preview.hasError && problems.size === 0 && flaggedCount === 0;
  const canBook =
    locationId !== null && lessonCount > 0 && (mode === "single" || isBatchReady);

  const swimmerNames = pickedSwimmers(household, swimmerIds).map(swimmerFullName);
  const family = familyLabel(household.householdName);

  function buildPreviewBody(): CoachBatchPreviewBody | null {
    if (locationId === null || swimmerIds.length === 0) return null;
    const shared = { householdId: household.householdId, locationId, chargeType: "balance" as const };
    if (mode === "several" && severalPicks.length > 0) {
      return {
        ...shared,
        mode: "manual",
        picks: severalPicks.map((startsAt) => ({ startsAt, durationMinutes, swimmerIds })),
      };
    }
    if (mode === "weekly" && timeOfDay !== null && startDate !== null) {
      return {
        ...shared,
        mode: "weekly",
        pattern: [{ weekday, timeOfDay, durationMinutes, swimmerIds }],
        startDate,
        weeks,
      };
    }
    return null;
  }

  // Any edit makes the last server answer out of date.
  function clearServerFeedback() {
    setErrorMessage(null);
    setWarnings(null);
    setAcknowledged(emptyWarnings());
  }

  function handleModeChange(nextMode: BookingMode) {
    clearServerFeedback();
    // Carry one picked time over so switching modes doesn't start from zero.
    if (nextMode === "several" && severalPicks.length === 0 && singlePick !== null) {
      setSeveralPicks([singlePick.startsAt]);
    }
    setMode(nextMode);
  }

  function resetForNewSlots() {
    clearServerFeedback();
    setChoices(new Map());
    // An open time for one pool or length may not be open for another.
    if (singlePick !== null && !singlePick.isCustom) setSinglePick(null);
  }

  function handlePoolChange(poolId: string) {
    resetForNewSlots();
    setChosenPoolId(poolId);
  }

  function handleLengthChange(length: LessonDurationMinutes) {
    resetForNewSlots();
    setChosenLength(length);
  }

  function handlePick(startsAt: string, isCustom: boolean) {
    clearServerFeedback();
    // Lock the pool in, so browsing to another week can't swap it.
    setChosenPoolId(locationId);
    if (mode === "single") {
      setSinglePick({ startsAt, isCustom });
      return;
    }
    const nextPicks = togglePick(severalPicks, startsAt);
    if (nextPicks.length > BATCH_LESSON_MAX) {
      setErrorMessage(`You can book up to ${BATCH_LESSON_MAX} lessons at once.`);
      return;
    }
    setSeveralPicks(nextPicks);
  }

  function handleChoose(ruleStartsAt: string, choice: WeekChoice | null) {
    clearServerFeedback();
    setChoices((previous) => {
      const next = new Map(previous);
      if (choice === null) next.delete(ruleStartsAt);
      else next.set(ruleStartsAt, choice);
      return next;
    });
  }

  const handleActiveDateChange = useCallback((date: string | null) => {
    if (date !== null) setActiveDate(date);
  }, []);

  async function submitSingle() {
    if (singlePick === null || locationId === null) return;
    const result = await submitCoachBookingAction({
      householdId: household.householdId,
      swimmerIds,
      locationId,
      startsAt: singlePick.startsAt,
      durationMinutes,
      overrideWindow: singlePick.isCustom || warnings !== null,
      acknowledgedWarnings: acknowledged,
      chargeType,
    });
    switch (result.kind) {
      case "created":
        onBooked({
          lessonIds: [result.lesson.id],
          dates: [{ startsAt: result.lesson.startsAt, locationName: poolName }],
          durationMinutes,
          chargeType,
          chargedCents: chargeType === "free" ? 0 : chargeCents,
        });
        return;
      case "warnings":
        setWarnings(result.body.warnings);
        setAcknowledged(emptyWarnings());
        return;
      case "slot_unavailable":
        setSinglePick(null);
        setRefreshToken((token) => token + 1);
        setErrorMessage(TAKEN_MESSAGE);
        return;
      case "insufficient_balance":
        onBalanceChange(result.balanceCents);
        return;
      case "error":
        setErrorMessage(submitErrorCopy(result.message));
    }
  }

  async function submitBatch() {
    const previewBody = buildPreviewBody();
    if (previewBody === null) return;
    const confirmedPoolMoves =
      previewBody.mode === "manual"
        ? previewPicks
            .filter((pick) => pick.poolMoved)
            .map((pick) => ({
              pickIndex: pick.index,
              resolvedLocationId: pick.resolvedLocationId,
            }))
        : plan
            .filter((week) => week.status === "open" && week.poolMoved)
            .map((week) => ({
              pickIndex: week.index,
              resolvedLocationId: week.resolvedLocationId,
            }));
    const result = await submitCoachBatchAction(
      previewBody.mode === "manual"
        ? { ...previewBody, chargeType, confirmedPoolMoves }
        : {
            ...previewBody,
            chargeType,
            confirmedPoolMoves,
            overrides: plan.flatMap((week) =>
              week.status === "moved" && week.bookedStartsAt !== null
                ? [{ index: week.index, startsAt: week.bookedStartsAt }]
                : [],
            ),
            skips: plan.filter((week) => week.status === "skipped").map((week) => week.index),
          },
    );
    switch (result.kind) {
      case "created":
        onBooked({
          lessonIds: result.data.lessonIds,
          dates:
            previewBody.mode === "manual"
              ? previewPicks.map((pick) => ({
                  startsAt: pick.startsAt,
                  locationName: locationName(pick.resolvedLocationId),
                }))
              : plan.flatMap((week) =>
                  week.bookedStartsAt === null
                    ? []
                    : [
                        {
                          startsAt: week.bookedStartsAt,
                          locationName:
                            week.status === "open"
                              ? locationName(week.resolvedLocationId)
                              : poolName,
                        },
                      ],
                ),
          durationMinutes,
          chargeType,
          chargedCents: chargeType === "free" ? 0 : chargeCents,
        });
        return;
      case "picks_conflict": {
        // Recheck every date. A week moved to a time that's now gone goes
        // back to needing a choice.
        const conflictIndexes = new Set(result.conflicts.map((conflict) => conflict.index));
        setChoices((previous) => {
          const next = new Map(previous);
          for (const week of plan) {
            if (week.status === "moved" && conflictIndexes.has(week.index)) {
              next.delete(week.ruleStartsAt);
            }
          }
          return next;
        });
        setRefreshToken((token) => token + 1);
        setErrorMessage("Some of these times were just taken. Nothing was booked. Check the dates again.");
        return;
      }
      case "insufficient_balance":
        onBalanceChange(result.balanceCents);
        return;
      case "error":
        setErrorMessage(submitErrorCopy(result.message));
    }
  }

  async function handleBook() {
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      await (mode === "single" ? submitSingle() : submitBatch());
    } catch {
      setErrorMessage("Couldn't reach the server. Check the schedule before you try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const summaryTitle =
    mode === "single"
      ? "Summary"
      : mode === "weekly"
        ? "Weekly lessons"
        : severalPicks.length === 0
          ? "Several dates"
          : `${severalPicks.length} ${severalPicks.length === 1 ? "lesson" : "lessons"}`;

  return (
    <div hidden={isHidden} className={isHidden ? "" : "flex flex-col gap-5 desktop:flex-row desktop:items-start"}>
      <BookingCard labelledBy="when-heading" className="min-w-0 desktop:flex-1">
        <h2 id="when-heading" tabIndex={-1} className="text-2xl text-heading outline-none">
          When?
        </h2>
        <div className="mt-4">
          <ChoiceGroup
            label="How many lessons"
            look="segments"
            choices={[
              { value: "single", label: "One lesson" },
              { value: "several", label: "Several dates" },
              { value: "weekly", label: "Weekly" },
            ]}
            value={mode}
            onChange={handleModeChange}
          />
        </div>

        <div className="mt-5">
          <h3 className={FIELD_LABEL}>Pool</h3>
          <ChoiceGroup
            label="Pool"
            look="chips"
            choices={poolOptions.map((option) => ({
              value: option.id,
              label: option.name,
              isDisabled: closedIds.has(option.id) && option.id !== locationId,
              ...(option.isHomePool
                ? {
                    tag: (
                      <PoolTag isInverse={option.id === locationId}>
                        {homePoolTagLabel(option.approvalStatus)}
                      </PoolTag>
                    ),
                  }
                : closedIds.has(option.id)
                  ? { tag: <PoolTag isInverse={option.id === locationId}>Closed</PoolTag> }
                  : {}),
            }))}
            value={locationId}
            onChange={handlePoolChange}
          />
        </div>

        <div className="mt-5">
          <h3 className={FIELD_LABEL}>Length</h3>
          <ChoiceGroup
            label="Length"
            look="chips"
            choices={LENGTHS.map((length) => ({
              value: String(length),
              label: `${length} min`,
              isDisabled: !isLengthAllowed(mode, length, swimmerIds.length),
            }))}
            value={String(durationMinutes)}
            onChange={(value) => {
              const length = LENGTHS.find((candidate) => String(candidate) === value);
              if (length !== undefined) handleLengthChange(length);
            }}
          />
          {mode === "several" && swimmerIds.length > 1 && (
            <p className="mt-2 text-sm text-text-secondary">
              {swimmerIds.length === 2
                ? "Two swimmers need 45 or 60 minutes here. One lesson and Weekly allow any length."
                : "Three or more swimmers need 60 minutes here. One lesson and Weekly allow any length."}
            </p>
          )}
        </div>

        <div className="mt-5 border-t border-card-raised-border pt-5">
          {mode === "weekly" ? (
            <WeeklyPanel
              weekday={weekday}
              timeOfDay={timeOfDay}
              timeOptions={shownTimeOptions}
              weeks={weeks}
              ruleLine={
                timeOfDay === null || startDate === null
                  ? null
                  : weeklyRuleLine({ weekday, timeOfDay, startDate, weeks })
              }
              plan={plan}
              isChecking={!preview.isCurrent}
              locationId={locationId}
              durationMinutes={durationMinutes}
              locationName={locationName}
              onWeekdayChange={(nextWeekday) => {
                clearServerFeedback();
                setChosenWeekday(nextWeekday);
              }}
              onTimeChange={(nextTime) => {
                clearServerFeedback();
                setChosenTime(nextTime);
              }}
              onWeeksChange={(nextWeeks) => {
                clearServerFeedback();
                setWeeks(nextWeeks);
              }}
              onChoose={handleChoose}
            />
          ) : (
            <CoachTimePicker
              key={mode}
              locationId={locationId}
              durationMinutes={durationMinutes}
              today={today}
              picks={mode === "several" ? severalPicks : singlePick === null ? [] : [singlePick.startsAt]}
              markPickedDays={mode === "several"}
              {...(mode === "several" && { hint: "Tap times on as many days as you want" })}
              bookingMaxAdvanceWeeks={bookingMaxAdvanceWeeks}
              refreshToken={refreshToken}
              fetchWeek={fetchCoachRangeAction}
              fetchWeekLessons={fetchCoachWeekLessonsAction}
              onPick={handlePick}
              onViewedDateChange={setViewedDate}
              onActiveDateChange={handleActiveDateChange}
            />
          )}
          {mode !== "single" && preview.hasError && (
            <InlineError
              className="mt-4"
              message="Couldn't check these dates."
              onRetry={preview.retry}
            />
          )}
        </div>
      </BookingCard>

      <SummaryCard
        title={summaryTitle}
        swimmerNames={swimmerNames}
        detailLine={
          mode === "single"
            ? family
            : [family, poolName, `${durationMinutes} min`].filter((part) => part !== "").join(" · ")
        }
        isPlural={mode !== "single"}
        chargeType={chargeType}
        chargeCents={chargeCents}
        balanceCents={balanceCents}
        warnings={
          warnings === null
            ? null
            : {
                keys: activeWarningKeys(warnings),
                copy: warningCopy(bookingMaxAdvanceWeeks),
                acknowledged,
                onToggle: (key) =>
                  setAcknowledged((previous) => ({ ...previous, [key]: !previous[key] })),
              }
        }
        errorMessage={errorMessage}
        buttonLabel={bookButtonLabel(mode, singlePick?.startsAt ?? null, lessonCount)}
        canBook={canBook}
        isSubmitting={isSubmitting}
        onChangeWho={onChangeWho}
        onChargeTypeChange={setChargeType}
        onBook={() => void handleBook()}
      >
        {mode === "single" && (
          <DetailRows
            rows={[
              {
                label: "When",
                value: singlePick === null ? "Not picked yet" : formatDateAndTime(singlePick.startsAt),
              },
              { label: "Length", value: `${durationMinutes} min` },
              { label: "Pool", value: poolName },
            ]}
          />
        )}
        {mode === "several" && (
          <PickList
            picks={severalPicks}
            problems={problems}
            movedTo={
              new Map(
                previewPicks
                  .filter((pick) => pick.poolMoved && pick.state === "available")
                  .map((pick) => [pick.startsAt, locationName(pick.resolvedLocationId)]),
              )
            }
            onRemove={(startsAt) => {
              clearServerFeedback();
              setSeveralPicks((previous) => previous.filter((pick) => pick !== startsAt));
            }}
          />
        )}
        {mode === "weekly" && (
          <>
            <DetailRows
              rows={[
                {
                  label: "Every",
                  value:
                    timeOfDay === null
                      ? weekdayName(weekday)
                      : `${weekdayName(weekday)} · ${formatTimeOption(timeOfDay)}`,
                },
                { label: "Lessons", value: `${bookedWeeks.length} booked` },
                ...(flaggedCount > 0
                  ? [
                      {
                        label: "Needs a choice",
                        value: (
                          <span className="text-pending-text">
                            {flaggedCount} {flaggedCount === 1 ? "week" : "weeks"}
                          </span>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
            {flaggedCount > 0 && (
              <p className="mt-1 text-sm text-text-secondary">
                Pick another time or skip the flagged weeks before booking.
              </p>
            )}
          </>
        )}
      </SummaryCard>
    </div>
  );
}

function PoolTag({ isInverse, children }: { isInverse: boolean; children: string }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-extrabold uppercase tracking-[0.04em] ${
        isInverse ? "bg-background text-accent" : "bg-card-inset-bg text-text-secondary"
      }`}
    >
      {children}
    </span>
  );
}
