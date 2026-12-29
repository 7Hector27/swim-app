"use client";

import { useActionState, useCallback, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import type {
  CoachBookingWarnings,
  CoachLessonDetail,
  LessonDurationMinutes,
  LessonLocation,
  PoolClosure,
  PoolClosureYearly,
} from "@swim-app/shared";

import CoachPageHeader from "@/components/CoachPageHeader";
import CoachTimePicker from "@/components/CoachTimePicker";
import { laDateOfIso } from "@/components/CoachTimePicker/helpers";
import type { FetchWeek } from "@/components/CoachTimePicker/useWeekAvailability";
import ConfirmDialog from "@/components/ConfirmDialog";
import { fetchRangeAction } from "@/content/BookCalendarContent/actions";
import BookingCard from "@/content/CoachBookLessonContent/BookingCard";
import { fetchCoachWeekLessonsAction } from "@/content/CoachBookLessonContent/actions";
import {
  activeWarningKeys,
  closedPoolIds,
  defaultPoolFor,
  emptyWarnings,
  swimmerFullName,
  warningCopy,
} from "@/content/CoachBookLessonContent/helpers";
import MoveCard from "./MoveCard";
import PoolAndLength from "./PoolAndLength";
import {
  coachCancelLessonAction,
  coachRescheduleLessonAction,
  type CoachRescheduleState,
} from "./actions";
import {
  formatDateAtTime,
  isTimeRejected,
  joinNames,
  moveErrorCopy,
  priceChangeCents,
  priceChangeLabel,
} from "./helpers";

interface Props {
  lesson: CoachLessonDetail;
  // Active pools this lesson can use: the family's home pools, then shared
  // pools in priority order.
  locations: LessonLocation[];
  oneOffClosures?: PoolClosure[];
  yearlyClosures?: PoolClosureYearly[];
  bookingMaxAdvanceWeeks: number;
  bookingMinAdvanceHours: number;
  // LA date, YYYY-MM-DD. Set on the server so both renders agree.
  today: string;
}

interface TimePick {
  startsAt: string;
  isCustom: boolean;
}

// Stable references for the closure defaults.
const NO_CLOSURES: PoolClosure[] = [];
const NO_YEARLY_CLOSURES: PoolClosureYearly[] = [];
const CANCEL_FORM_ID = "coach-reschedule-cancel-form";

export default function CoachRescheduleContent({
  lesson,
  locations,
  oneOffClosures = NO_CLOSURES,
  yearlyClosures = NO_YEARLY_CLOSURES,
  bookingMaxAdvanceWeeks,
  bookingMinAdvanceHours,
  today,
}: Props) {
  // Written the way the picker writes times, so the two compare as strings.
  const currentStartsAt = new Date(lesson.startsAt).toISOString();
  const lessonDate = laDateOfIso(currentStartsAt);
  const lessonHref = `/coach/lessons/${lesson.id}`;

  const [chosenPoolId, setChosenPoolId] = useState<string | null>(null);
  const [durationMinutes, setDurationMinutes] = useState<LessonDurationMinutes>(
    lesson.durationMinutes,
  );
  const [viewedDate, setViewedDate] = useState(lessonDate > today ? lessonDate : today);
  const [pick, setPick] = useState<TimePick | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // Limits the server says a custom time breaks. Null until it says so.
  const [warnings, setWarnings] = useState<CoachBookingWarnings | null>(null);
  const [acknowledged, setAcknowledged] = useState<CoachBookingWarnings>(emptyWarnings());
  // Bumped when the server turns a time down, so open times reload.
  const [refreshToken, setRefreshToken] = useState(0);
  const [isMoving, startMove] = useTransition();
  const [cancelState, cancelFormAction, isCanceling] = useActionState<
    CoachRescheduleState,
    FormData
  >(coachCancelLessonAction, { status: "idle" });
  const cancelDialogRef = useRef<HTMLDialogElement>(null);

  // Keep the lesson's pool unless it's hidden or closed on the dates on
  // screen. Then follow that date's default until the coach picks one.
  const closures = { oneOff: oneOffClosures, yearly: yearlyClosures };
  const closedIds = closedPoolIds(closures, viewedDate);
  const canKeepPool =
    lesson.locationId !== null &&
    !closedIds.has(lesson.locationId) &&
    locations.some((location) => location.id === lesson.locationId);
  const locationId =
    chosenPoolId ??
    (canKeepPool ? lesson.locationId : defaultPoolFor(locations, closures, viewedDate));
  const poolName =
    locations.find((location) => location.id === locationId)?.name ?? lesson.locationName;

  const swimmerNames = lesson.swimmers.map(swimmerFullName);
  const priceLabel = priceChangeLabel(
    priceChangeCents({
      chargeAmountCents: lesson.chargeAmountCents,
      currentMinutes: lesson.durationMinutes,
      newMinutes: durationMinutes,
    }),
  );

  const fetchWeek = useCallback<FetchWeek>(
    (args) =>
      fetchRangeAction({
        view: "week",
        ...args,
        excludeLessonId: lesson.id,
        coachBypassNotice: true,
      }),
    [lesson.id],
  );

  // The lesson being moved can't overlap itself. No two active lessons share
  // a start time, so the start is enough to find it.
  const fetchWeekLessons = useCallback(
    async (monday: string) => {
      const weekLessons = await fetchCoachWeekLessonsAction(monday);
      const currentMs = Date.parse(currentStartsAt);
      return weekLessons.filter(
        (weekLesson) => Date.parse(weekLesson.startsAtUtc) !== currentMs,
      );
    },
    [currentStartsAt],
  );

  // Warnings and errors are about one exact time, pool, and length.
  function clearFeedback() {
    setErrorMessage(null);
    setWarnings(null);
    setAcknowledged(emptyWarnings());
  }

  // An open time for one pool or length may not be open for another.
  function dropOpenPick() {
    clearFeedback();
    if (pick !== null && !pick.isCustom) setPick(null);
  }

  function handlePoolChange(nextLocationId: string) {
    dropOpenPick();
    setChosenPoolId(nextLocationId);
  }

  function handleLengthChange(nextLength: LessonDurationMinutes) {
    dropOpenPick();
    setDurationMinutes(nextLength);
  }

  function handlePick(startsAt: string, isCustom: boolean) {
    clearFeedback();
    // Lock the pool in, so browsing to another week can't swap it.
    setChosenPoolId(locationId);
    setPick({ startsAt, isCustom });
  }

  function handleMove() {
    if (pick === null || locationId === null) return;
    const formData = new FormData();
    formData.set("lessonId", lesson.id);
    formData.set("newStartsAt", pick.startsAt);
    formData.set("durationMinutes", String(durationMinutes));
    formData.set("locationId", locationId);
    if (pick.isCustom) {
      formData.set("acknowledgedWarnings", JSON.stringify(acknowledged));
    }
    setErrorMessage(null);
    startMove(async () => {
      try {
        const result = await coachRescheduleLessonAction({ status: "idle" }, formData);
        if (result.status === "warnings") {
          setWarnings(result.warnings);
          setAcknowledged(emptyWarnings());
          return;
        }
        if (result.status !== "error") return;
        setErrorMessage(
          moveErrorCopy({ code: result.code, message: result.message, isCustom: pick.isCustom }),
        );
        if (isTimeRejected(result.code)) {
          setPick(null);
          setWarnings(null);
          setRefreshToken((token) => token + 1);
        }
      } catch (error) {
        // A successful move redirects, and redirects travel as errors.
        unstable_rethrow(error);
        setErrorMessage("Couldn't reach the server. Check the lesson before you try again.");
      }
    });
  }

  return (
    <div className="flex flex-1 flex-col bg-background">
      <CoachPageHeader
        backLink={
          <Link
            href={lessonHref}
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-accent-on-section transition-colors duration-150 hover:text-text-on-section"
          >
            <BackIcon />
            Lesson
          </Link>
        }
        title="Reschedule lesson"
        meta={
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
            <span>{swimmerNames.join(", ")}</span>
            <span aria-hidden="true">·</span>
            <span>Now {formatDateAtTime(currentStartsAt)}</span>
          </div>
        }
      />

      <main
        id="main-content"
        className="relative z-[2] mx-auto -mt-14 w-full max-w-content flex-1 px-page pb-tab-safe tablet:-mt-24 tablet:pb-20 desktop:-mt-28"
      >
        <div className="flex flex-col gap-3.5 pb-8 tablet:gap-5 tablet:pb-0 desktop:flex-row desktop:items-start">
          <BookingCard labelledBy="new-time-heading" className="min-w-0 desktop:flex-1">
            <h2 id="new-time-heading" className="text-[1.375rem] text-heading">
              Pick a new time
            </h2>
            <p className="mb-3 mt-2 text-sm text-text-secondary">
              Open times for {joinNames(lesson.swimmers.map((swimmer) => swimmer.firstName))}. The{" "}
              {bookingMinAdvanceHours}-hour booking notice doesn&apos;t apply to you.
            </p>
            <PoolAndLength
              locations={locations}
              locationId={locationId}
              poolName={poolName}
              closedPoolIds={closedIds}
              durationMinutes={durationMinutes}
              onPoolChange={handlePoolChange}
              onLengthChange={handleLengthChange}
            />
            <div className="mt-4">
              <CoachTimePicker
                locationId={locationId}
                durationMinutes={durationMinutes}
                today={today}
                picks={pick === null ? [] : [pick.startsAt]}
                currentStartsAt={currentStartsAt}
                hasDateJump
                bookingMaxAdvanceWeeks={bookingMaxAdvanceWeeks}
                refreshToken={refreshToken}
                fetchWeek={fetchWeek}
                fetchWeekLessons={fetchWeekLessons}
                onPick={handlePick}
                onViewedDateChange={setViewedDate}
              />
            </div>
          </BookingCard>

          <MoveCard
            lessonHref={lessonHref}
            fromStartsAt={currentStartsAt}
            toStartsAt={pick?.startsAt ?? null}
            swimmerNames={swimmerNames}
            poolName={poolName}
            durationMinutes={durationMinutes}
            priceLabel={priceLabel}
            warnings={
              warnings === null
                ? null
                : {
                    keys: activeWarningKeys(warnings),
                    copy: warningCopy(bookingMaxAdvanceWeeks),
                    acknowledged,
                    onToggle: (key) =>
                      setAcknowledged((current) => ({ ...current, [key]: !current[key] })),
                  }
            }
            errorMessage={errorMessage}
            isMoving={isMoving}
            onMove={handleMove}
            onOpenCancel={() => cancelDialogRef.current?.showModal()}
          />
        </div>
      </main>

      <form id={CANCEL_FORM_ID} action={cancelFormAction}>
        <input type="hidden" name="lessonId" value={lesson.id} />
      </form>
      <ConfirmDialog
        dialogRef={cancelDialogRef}
        title="Cancel this lesson?"
        description={`${formatDateAtTime(currentStartsAt)} at ${lesson.locationName}. This can't be undone.`}
        formId={CANCEL_FORM_ID}
        confirmLabel="Cancel lesson"
        confirmDanger
        cancelLabel="Keep it"
        isPending={isCanceling}
        {...(cancelState.status === "error" && { errorMessage: cancelState.message })}
        onCancel={() => cancelDialogRef.current?.close()}
      />
    </div>
  );
}

function BackIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 6l-6 6 6 6" />
    </svg>
  );
}
