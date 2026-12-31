"use client";

import Link from "next/link";
import {
  useActionState,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import type {
  CoachPendingHomePool,
  EvaluationToFinish,
  LessonResponse,
} from "@swim-app/shared";

import InlineError from "@/components/InlineError";
import {
  approveLessonAction,
  declineLessonAction,
  type CoachLessonActionState,
} from "@/components/CoachLessonRow/actions";
import {
  approvePoolRequestAction,
  rejectPoolRequestAction,
} from "./poolRequestsActions";
import { skipEvalAction, undoSkipEvalAction } from "@/lib/actions/skipEval";
import { formatLessonMeta, formatBookingWhen, timeAgo } from "./helpers";

type BookingResult = { ok: true; data: LessonResponse[] } | { ok: false };
type PoolResult = { ok: true; data: CoachPendingHomePool[] } | { ok: false };
type EvalResult = { ok: true; data: EvaluationToFinish[] } | { ok: false };

interface Props {
  initialBookings: LessonResponse[];
  initialPools: CoachPendingHomePool[];
  initialEvaluations: EvaluationToFinish[];
  // Booking-request rows need a "household" (parent) display name for
  // the Requested-by line; the coach API ships pending lessons with
  // swimmer last-initial labels only, so the server maps each pending
  // lesson.id → a display name once and hands it down as a plain
  // string map here. Keyed by lesson.id (not batchId / householdId).
  householdNames: Record<string, string>;
  bookingsResult: BookingResult;
  poolsResult: PoolResult;
  evaluationsResult: EvalResult;
  // Server-provided "now" so time-ago labels stay stable between the
  // server render and the first client render.
  nowIso: string;
}

// Toast lifetime for the Skip-with-undo affordance. Plenty of time to
// read the message and catch a misclick without parking the toast on
// screen for ages.
const SKIP_TOAST_MS = 5000;

const ROW_EXIT_MS = 220;

// Shared icons — simple strokes, inherit currentColor from their
// parents. The warm-amber icon tile around them lives on the rows.
function CalendarIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="3" stroke="currentColor" strokeWidth="2" />
      <path
        d="M3 10h18M8 3v4M16 3v4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="9.5" r="2.5" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function PinSmall() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="10" r="2.5" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function CalendarSmall() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="3" stroke="currentColor" strokeWidth="2" />
      <path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function PersonSmall() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="8" r="3.5" stroke="currentColor" strokeWidth="2" />
      <path
        d="M5 20a7 7 0 0 1 14 0"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function TruckSmall() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 17h14M6 17l1.5-5h9L18 17M7.5 12l1-3h7l1 3"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="17" r="1.6" stroke="currentColor" strokeWidth="2" />
      <circle cx="16" cy="17" r="1.6" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 12.5l4.5 4.5L19 7.5"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// ── Card ─────────────────────────────────────────────────────────────────────

interface SkipToast {
  lessonId: string;
  swimmerId: string;
  swimmerFirstName: string;
  // The row we optimistically removed, kept around in case Undo fires.
  restored: EvaluationToFinish;
}

export default function WaitingOnYouCard({
  initialBookings,
  initialPools,
  initialEvaluations,
  householdNames,
  bookingsResult,
  poolsResult,
  evaluationsResult,
  nowIso,
}: Props) {
  const [bookings, setBookings] = useState(initialBookings);
  const [pools, setPools] = useState(initialPools);
  const [evaluations, setEvaluations] = useState(initialEvaluations);
  const [exitingBookingIds, setExitingBookingIds] = useState<Set<string>>(() => new Set());
  const [exitingPoolIds, setExitingPoolIds] = useState<Set<string>>(() => new Set());
  const [skipToast, setSkipToast] = useState<SkipToast | null>(null);
  const [skipError, setSkipError] = useState<string | null>(null);
  const [isSkipping, startSkipTransition] = useTransition();
  const exitTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const timers = exitTimersRef.current;
    return () => {
      timers.forEach(clearTimeout);
      timers.clear();
      if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const nowMs = Date.parse(nowIso);

  const sortedBookings = useMemo(
    () => [...bookings].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [bookings],
  );
  const sortedPools = useMemo(
    () => [...pools].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [pools],
  );
  const sortedEvaluations = useMemo(
    () => [...evaluations].sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    [evaluations],
  );

  const total =
    sortedBookings.length + sortedPools.length + sortedEvaluations.length;

  function exitBooking(id: string) {
    setExitingBookingIds((prev) => new Set(prev).add(id));
    const timer = setTimeout(() => {
      exitTimersRef.current.delete(`b-${id}`);
      setBookings((prev) => prev.filter((booking) => booking.id !== id));
      setExitingBookingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }, ROW_EXIT_MS);
    exitTimersRef.current.set(`b-${id}`, timer);
  }

  function exitPool(poolId: string) {
    setExitingPoolIds((prev) => new Set(prev).add(poolId));
    const timer = setTimeout(() => {
      exitTimersRef.current.delete(`p-${poolId}`);
      setPools((prev) => prev.filter((pool) => pool.poolId !== poolId));
      setExitingPoolIds((prev) => {
        const next = new Set(prev);
        next.delete(poolId);
        return next;
      });
    }, ROW_EXIT_MS);
    exitTimersRef.current.set(`p-${poolId}`, timer);
  }

  function clearToast() {
    if (toastTimerRef.current !== null) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setSkipToast(null);
  }

  function handleSkip(item: EvaluationToFinish) {
    setSkipError(null);
    // Optimistic remove, then confirm on the server. On failure we
    // restore the row and surface the error.
    setEvaluations((prev) =>
      prev.filter(
        (other) => !(other.lessonId === item.lessonId && other.swimmerId === item.swimmerId),
      ),
    );
    // Show the undo toast for this row, replacing any prior toast.
    if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
    setSkipToast({
      lessonId: item.lessonId,
      swimmerId: item.swimmerId,
      swimmerFirstName: item.swimmerFirstName,
      restored: item,
    });
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null;
      setSkipToast(null);
    }, SKIP_TOAST_MS);

    startSkipTransition(async () => {
      const result = await skipEvalAction(item.lessonId, item.swimmerId);
      if (result.kind !== "ok") {
        // Roll the row back in; keep nothing in the toast.
        setEvaluations((prev) => [...prev, item]);
        clearToast();
        setSkipError(result.message);
      }
    });
  }

  function handleUndoSkip() {
    const current = skipToast;
    if (!current) return;
    // Restore the row immediately. If the server undo fails we quietly
    // fall back by removing the row again and surfacing the error.
    setEvaluations((prev) => [...prev, current.restored]);
    clearToast();
    startSkipTransition(async () => {
      const result = await undoSkipEvalAction(current.lessonId, current.swimmerId);
      if (result.kind !== "ok") {
        setEvaluations((prev) =>
          prev.filter(
            (other) =>
              !(other.lessonId === current.lessonId && other.swimmerId === current.swimmerId),
          ),
        );
        setSkipError(result.message);
      }
    });
  }

  // Nothing to show: the hero's "Nothing waiting on you" line covers
  // the empty state, so the card hides entirely. A failed fetch still
  // renders the card so the inline error can be seen. And we also
  // keep the card mounted while a skip-undo toast is live or a skip
  // error is on screen, so the Undo affordance has a place to render.
  const anyFailure =
    !bookingsResult.ok || !poolsResult.ok || !evaluationsResult.ok;
  const hasTransientState = skipToast !== null || skipError !== null;
  if (total === 0 && !anyFailure && !hasTransientState) return null;

  return (
    <section
      className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6"
      data-testid="waiting-on-you"
    >
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="font-heading text-[1.5rem] leading-tight text-heading">
            Waiting on you
          </h2>
          {total > 0 && (
            <span className="inline-flex items-center rounded-full bg-pending-soft px-2.5 py-1 text-xs font-extrabold text-pending-text">
              {total}
            </span>
          )}
        </div>
        <span className="text-sm text-text-secondary">Oldest first</span>
      </header>

      {!bookingsResult.ok && (
        <div className="mt-4" data-testid="waiting-on-you-bookings-error">
          <InlineError message="Couldn't load booking requests." reloadOnRetry />
        </div>
      )}

      {bookingsResult.ok && sortedBookings.length > 0 && (
        <>
          <SectionLabel label="Booking requests" count={sortedBookings.length} />
          {sortedBookings.map((lesson) => (
            <BookingRequestRow
              key={lesson.id}
              lesson={lesson}
              requesterName={householdNames[lesson.id] ?? "a household"}
              exiting={exitingBookingIds.has(lesson.id)}
              onDone={exitBooking}
              nowMs={nowMs}
            />
          ))}
        </>
      )}

      {!poolsResult.ok && (
        <div className="mt-4" data-testid="waiting-on-you-pools-error">
          <InlineError message="Couldn't load pool requests." reloadOnRetry />
        </div>
      )}

      {poolsResult.ok && sortedPools.length > 0 && (
        <>
          <SectionLabel label="Pool requests" count={sortedPools.length} />
          {sortedPools.map((pool) => (
            <PoolRequestRow
              key={pool.poolId}
              item={pool}
              exiting={exitingPoolIds.has(pool.poolId)}
              onDone={exitPool}
              nowMs={nowMs}
            />
          ))}
        </>
      )}

      {!evaluationsResult.ok && (
        <div className="mt-4" data-testid="waiting-on-you-evaluations-error">
          <InlineError message="Couldn't load evaluations to finish." reloadOnRetry />
        </div>
      )}

      {evaluationsResult.ok && sortedEvaluations.length > 0 && (
        <>
          <SectionLabel
            label="Evaluations to finish"
            count={sortedEvaluations.length}
          />
          {sortedEvaluations.map((item) => (
            <EvaluationToFinishRow
              key={`${item.lessonId}:${item.swimmerId}`}
              item={item}
              onSkip={handleSkip}
              isSkipping={isSkipping}
            />
          ))}
        </>
      )}

      {skipError !== null && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {skipError}
        </p>
      )}

      {skipToast !== null && (
        <SkipToastView
          swimmerFirstName={skipToast.swimmerFirstName}
          onUndo={handleUndoSkip}
        />
      )}
    </section>
  );
}

function SectionLabel({ label, count }: { label: string; count: number }) {
  return (
    <div className="mt-5 flex items-center gap-2.5">
      <span className="text-xs font-extrabold uppercase tracking-[0.1em] text-text-secondary">
        {label}
      </span>
      <span className="inline-flex items-center rounded-full bg-surface-soft px-2.5 py-1 text-xs font-extrabold text-text-secondary">
        {count}
      </span>
    </div>
  );
}

// ── Booking request row ──────────────────────────────────────────────────────

function BookingRequestRow({
  lesson,
  requesterName,
  exiting,
  onDone,
  nowMs,
}: {
  lesson: LessonResponse;
  requesterName: string;
  exiting: boolean;
  onDone: (id: string) => void;
  nowMs: number;
}) {
  const boundApprove = approveLessonAction.bind(null, lesson.id);
  const [approveState, approveFormAction, isApproving] = useActionState<
    CoachLessonActionState,
    FormData
  >(boundApprove, { status: "idle" });
  const boundDecline = declineLessonAction.bind(null, lesson.id);
  const [declineState, declineFormAction, isDeclining] = useActionState<
    CoachLessonActionState,
    FormData
  >(boundDecline, { status: "idle" });

  useEffect(() => {
    if (approveState.status === "success" || declineState.status === "success") {
      onDone(lesson.id);
    }
  }, [approveState.status, declineState.status, lesson.id, onDone]);

  const swimmerLabel = lesson.swimmers
    .map((swimmer) => `${swimmer.firstName} ${swimmer.lastName}`)
    .join(" & ");

  const whenLine = formatBookingWhen(lesson.startsAt, lesson.durationMinutes);
  const ago = timeAgo(lesson.createdAt, nowMs);

  const errorMessage =
    approveState.status === "error"
      ? approveState.message
      : declineState.status === "error"
        ? declineState.message
        : null;

  return (
    <div
      className="flex flex-col gap-3 border-t border-border py-4 transition-opacity duration-200 desktop:flex-row desktop:items-start desktop:gap-4"
      data-exiting={exiting || undefined}
      inert={exiting || undefined}
      style={exiting ? { opacity: 0 } : undefined}
    >
      <div className="flex min-w-0 flex-1 gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 flex-none items-center justify-center rounded-[12px] bg-pending-soft text-pending-text"
        >
          <CalendarIcon />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-base font-extrabold text-heading">{swimmerLabel}</span>
            <span className="text-xs font-bold text-pending-text">{ago}</span>
          </div>
          <p className="mt-1 flex items-start gap-2 text-sm text-text">
            <span className="inline-flex flex-none pt-0.5 text-text-secondary">
              <CalendarSmall />
            </span>
            <span className="min-w-0 break-words">{whenLine}</span>
          </p>
          <p className="mt-1 flex items-start gap-2 text-sm text-text">
            <span className="inline-flex flex-none pt-0.5 text-text-secondary">
              <PinSmall />
            </span>
            <span className="min-w-0 break-words">Requested pool</span>
          </p>
          <p className="mt-1 flex items-start gap-2 text-sm text-text">
            <span className="inline-flex flex-none pt-0.5 text-text-secondary">
              <PersonSmall />
            </span>
            <span className="min-w-0 break-words">Requested by {requesterName}</span>
          </p>
          {errorMessage !== null && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {errorMessage}
            </p>
          )}
        </div>
      </div>
      <div className="flex gap-2 tablet:pl-[52px] desktop:flex-shrink-0 desktop:self-center desktop:pl-0">
        <form action={approveFormAction} className="flex-1 tablet:flex-none">
          <button
            type="submit"
            disabled={isApproving || isDeclining || exiting}
            className="inline-flex h-11 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-button bg-button-primary-background px-4 text-sm font-extrabold text-button-primary-text transition-opacity duration-150 hover:opacity-90 disabled:opacity-60 tablet:w-auto"
          >
            <CheckIcon />
            {isApproving ? "Approving\u2026" : "Approve"}
          </button>
        </form>
        <form action={declineFormAction} className="flex-1 tablet:flex-none">
          <button
            type="submit"
            disabled={isApproving || isDeclining || exiting}
            className="inline-flex h-11 w-full items-center justify-center whitespace-nowrap rounded-button border-[1.5px] border-border px-4 text-sm font-bold text-heading transition-colors duration-150 hover:border-text-secondary disabled:opacity-60 tablet:w-auto"
          >
            {isDeclining ? "Declining\u2026" : "Decline"}
          </button>
        </form>
      </div>
    </div>
  );
}

// ── Pool request row ─────────────────────────────────────────────────────────

function PoolRequestRow({
  item,
  exiting,
  onDone,
  nowMs,
}: {
  item: CoachPendingHomePool;
  exiting: boolean;
  onDone: (poolId: string) => void;
  nowMs: number;
}) {
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const reasonInputRef = useRef<HTMLTextAreaElement>(null);
  const reasonFieldId = useId();
  const inFlightRef = useRef(false);

  const driveLabel =
    item.driveMinutes !== null && item.defaultSharedPoolName !== null
      ? `${item.driveMinutes} min from ${item.defaultSharedPoolName}`
      : "Drive time unavailable";
  const addressLabel = [item.address, item.city]
    .filter((part) => part && part.length > 0)
    .join(", ");
  const ago = timeAgo(item.createdAt, nowMs);

  function handleApprove() {
    if (inFlightRef.current || exiting) return;
    inFlightRef.current = true;
    setError(null);
    startTransition(async () => {
      const result = await approvePoolRequestAction(item.householdId, item.poolId);
      if (result.kind !== "ok") {
        inFlightRef.current = false;
        setError(result.message);
        return;
      }
      onDone(item.poolId);
    });
  }

  function openReject() {
    setError(null);
    setRejectOpen(true);
    setTimeout(() => reasonInputRef.current?.focus(), 0);
  }

  function cancelReject() {
    setRejectOpen(false);
    setReason("");
    setError(null);
  }

  function handleReject() {
    if (inFlightRef.current || exiting) return;
    inFlightRef.current = true;
    const trimmed = reason.trim();
    setError(null);
    startTransition(async () => {
      const payload = trimmed.length > 0 ? { reason: trimmed } : {};
      const result = await rejectPoolRequestAction(item.householdId, item.poolId, payload);
      if (result.kind !== "ok") {
        inFlightRef.current = false;
        setError(result.message);
        return;
      }
      onDone(item.poolId);
    });
  }

  return (
    <div
      className="flex flex-col gap-3 border-t border-border py-4 transition-opacity duration-200 desktop:flex-row desktop:items-start desktop:gap-4"
      data-exiting={exiting || undefined}
      inert={exiting || undefined}
      style={exiting ? { opacity: 0 } : undefined}
    >
      <div className="flex min-w-0 flex-1 gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 flex-none items-center justify-center rounded-[12px] bg-pending-soft text-pending-text"
        >
          <PinIcon />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-2">
            <Link
              href={`/coach/families/${item.householdId}`}
              className="relative text-base font-extrabold text-heading transition-colors duration-150 after:absolute after:inset-x-0 after:-inset-y-2.5 hover:text-link"
            >
              {item.poolName}
            </Link>
            <span className="text-xs font-bold text-pending-text">{ago}</span>
          </div>
          {addressLabel.length > 0 && (
            <p className="mt-1 flex items-start gap-2 text-sm text-text">
              <span className="inline-flex flex-none pt-0.5 text-text-secondary">
                <PinSmall />
              </span>
              <span className="min-w-0 break-words">{addressLabel}</span>
            </p>
          )}
          <p className="mt-1 flex items-start gap-2 text-sm text-text">
            <span className="inline-flex flex-none pt-0.5 text-text-secondary">
              <TruckSmall />
            </span>
            <span className="min-w-0 break-words">{driveLabel}</span>
          </p>
          <p className="mt-1 flex items-start gap-2 text-sm text-text">
            <span className="inline-flex flex-none pt-0.5 text-text-secondary">
              <PersonSmall />
            </span>
            <span className="min-w-0 break-words">
              Added by the {item.householdName} household
            </span>
          </p>
          {error !== null && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {error}
            </p>
          )}
          {rejectOpen && (
            <div className="mt-3 flex flex-col gap-2">
              <label htmlFor={reasonFieldId} className="text-xs font-bold text-text">
                Note to the family (optional)
              </label>
              <textarea
                id={reasonFieldId}
                ref={reasonInputRef}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                maxLength={500}
                disabled={isPending}
                data-testid={`pool-request-reject-reason-${item.poolId}`}
                className="rounded-card border border-border bg-background px-3 py-2 text-sm text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)] disabled:opacity-50"
              />
            </div>
          )}
        </div>
      </div>

      <div className="flex gap-2 tablet:pl-[52px] desktop:flex-shrink-0 desktop:self-center desktop:pl-0">
        {!rejectOpen ? (
          <>
            <button
              type="button"
              onClick={handleApprove}
              disabled={isPending || exiting}
              data-testid={`pool-request-approve-${item.poolId}`}
              className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-button bg-button-primary-background px-4 text-sm font-extrabold text-button-primary-text transition-opacity duration-150 hover:opacity-90 disabled:opacity-60 tablet:flex-none"
            >
              <CheckIcon />
              {isPending ? "Approving\u2026" : "Approve"}
            </button>
            <button
              type="button"
              onClick={openReject}
              disabled={isPending || exiting}
              data-testid={`pool-request-reject-open-${item.poolId}`}
              className="inline-flex h-11 flex-1 items-center justify-center whitespace-nowrap rounded-button border-[1.5px] border-border px-4 text-sm font-bold text-heading transition-colors duration-150 hover:border-text-secondary disabled:opacity-60 tablet:flex-none"
            >
              Reject
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={handleReject}
              disabled={isPending || exiting}
              data-testid={`pool-request-reject-confirm-${item.poolId}`}
              className="inline-flex h-11 flex-1 items-center justify-center whitespace-nowrap rounded-button bg-danger px-4 text-sm font-extrabold text-button-primary-text transition-opacity duration-150 hover:opacity-90 disabled:opacity-60 tablet:flex-none"
            >
              {isPending ? "Rejecting\u2026" : "Reject"}
            </button>
            <button
              type="button"
              onClick={cancelReject}
              disabled={isPending || exiting}
              data-testid={`pool-request-reject-cancel-${item.poolId}`}
              className="inline-flex h-11 flex-1 items-center justify-center whitespace-nowrap rounded-button border-[1.5px] border-border px-4 text-sm font-bold text-heading transition-colors duration-150 hover:border-text-secondary disabled:opacity-60 tablet:flex-none"
            >
              Cancel
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// ── Evaluation-to-finish row ─────────────────────────────────────────────────

function EvaluationToFinishRow({
  item,
  onSkip,
  isSkipping,
}: {
  item: EvaluationToFinish;
  onSkip: (item: EvaluationToFinish) => void;
  isSkipping: boolean;
}) {
  const initial = item.swimmerFirstName.charAt(0).toUpperCase();
  const metaLine = formatLessonMeta(item.startsAt, item.poolName ?? "Pool");
  return (
    <div
      className="flex flex-wrap items-center gap-3 border-t border-border py-3 tablet:flex-nowrap"
      data-testid={`eval-row-${item.lessonId}-${item.swimmerId}`}
    >
      <span
        aria-hidden="true"
        className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-surface-soft text-sm font-extrabold text-text"
      >
        {initial}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold text-heading">
          {item.swimmerFirstName} {item.swimmerLastName}
        </p>
        <p className="mt-0.5 truncate text-xs text-text-secondary">{metaLine}</p>
      </div>
      <div className="flex w-full flex-none items-center gap-2 pl-12 tablet:w-auto tablet:pl-0">
        <Link
          href={`/coach/swimmers/${item.swimmerId}/evaluate?lessonId=${item.lessonId}`}
          aria-label={`Evaluate ${item.swimmerFirstName}`}
          className="inline-flex h-11 items-center justify-center rounded-button bg-[color-mix(in_srgb,var(--color-accent)_10%,var(--color-surface-raised))] px-3.5 text-xs font-extrabold text-accent transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--color-accent)_14%,var(--color-surface-raised))]"
        >
          Evaluate
        </Link>
        <button
          type="button"
          onClick={() => onSkip(item)}
          disabled={isSkipping}
          data-testid={`eval-row-skip-${item.lessonId}-${item.swimmerId}`}
          className="inline-flex h-11 items-center justify-center rounded-button px-3 text-xs font-bold text-text-secondary transition-colors duration-150 hover:text-text disabled:opacity-60"
        >
          Skip
        </button>
      </div>
    </div>
  );
}

// ── Skip toast ──────────────────────────────────────────────────────────────

function SkipToastView({
  swimmerFirstName,
  onUndo,
}: {
  swimmerFirstName: string;
  onUndo: () => void;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="eval-skip-toast"
      className="fixed inset-x-4 bottom-[calc(56px+env(safe-area-inset-bottom,0px)+1rem)] z-40 mx-auto flex max-w-sm items-center justify-between gap-3 rounded-card border border-border bg-surface-raised px-4 py-3 text-sm text-text shadow-lg tablet:bottom-6 tablet:inset-x-auto tablet:right-6"
    >
      <span>
        Skipped {swimmerFirstName}.{" "}
        <button
          type="button"
          onClick={onUndo}
          data-testid="eval-skip-toast-undo"
          className="font-bold text-link hover:text-link-hover transition-colors duration-150"
        >
          Undo
        </button>
      </span>
    </div>
  );
}
