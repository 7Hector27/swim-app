"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import {
  DECLINE_REASON_MAX_LENGTH,
  type CoachBatchDetail,
  type CoachBatchLesson,
  type LessonStatus,
} from "@swim-app/shared";

import CoachPageHeader from "@/components/CoachPageHeader";
import ConfirmDialog from "@/components/ConfirmDialog";
import { formatDollars } from "@/lib/formatDollars";
import { approveAllAction, cancelAllAction, declineAllAction } from "./actions";
import BackLink from "./BackLink";
import {
  cancelAllLabel,
  formatChargeValue,
  formatDateRange,
  formatDateTime,
  formatDayNumber,
  formatLengths,
  formatLongDate,
  formatShortDate,
  formatTimeRange,
  formatWeekday,
  isMutedStatus,
  isStillRequested,
  lessonStatusLabel,
  pluralize,
  summarizeStatuses,
  sumCharges,
  uniquePoolNames,
  uniqueSwimmerNames,
  type StatusTone,
} from "./batchSummary";
import type { CoachBatchActionState } from "./schemas";

interface Props {
  batch: CoachBatchDetail;
}

const IDLE: CoachBatchActionState = { status: "idle" };
const DECLINE_FORM_ID = "decline-batch-form";
const CANCEL_FORM_ID = "cancel-batch-form";

const HERO_TAG_TONES: Record<StatusTone, string> = {
  success: "bg-success-on-section/15 text-success-on-section",
  pending: "bg-pending/20 text-pending",
  neutral: "bg-text-on-section/10 text-text-secondary-on-section",
};

export default function CoachBatchDetailContent({ batch }: Props) {
  const declineDialogRef = useRef<HTMLDialogElement>(null);
  const cancelDialogRef = useRef<HTMLDialogElement>(null);

  const [approveState, approveFormAction, isApproving] = useActionState(
    approveAllAction.bind(null, batch.id),
    IDLE,
  );
  const [declineState, declineFormAction, isDeclining] = useActionState(
    declineAllAction.bind(null, batch.id),
    IDLE,
  );
  const [cancelState, cancelFormAction, isCanceling] = useActionState(
    cancelAllAction.bind(null, batch.id),
    IDLE,
  );

  // The page refreshes in place after an action, so the dialogs close here.
  useEffect(() => {
    if (declineState.status === "success") declineDialogRef.current?.close();
  }, [declineState]);
  useEffect(() => {
    if (cancelState.status === "success") cancelDialogRef.current?.close();
  }, [cancelState]);

  const { lessons } = batch;
  const pendingLessons = lessons.filter((lesson) => lesson.status === "pending");
  const pendingCount = pendingLessons.length;
  const isRequested = isStillRequested(lessons);
  const canCancelAll =
    lessons.some((lesson) => lesson.status === "approved") && batch.cancelRemaining.lessonCount > 0;
  const dateRange = formatDateRange(lessons);
  const cancelLabel = cancelAllLabel(batch);

  return (
    <div className="flex flex-col flex-1 bg-background">
      <CoachPageHeader
        backLink={<BackLink />}
        eyebrow={[isRequested ? "Requested together" : "Booked together", dateRange]
          .filter(Boolean)
          .join(" · ")}
        title={pluralize(lessons.length, "lesson")}
        meta={<HeroMeta lessons={lessons} />}
        {...(pendingCount > 0 && {
          rightSlot: (
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-2.5 tablet:flex">
                <form action={approveFormAction}>
                  <button
                    type="submit"
                    disabled={isApproving || isDeclining}
                    className="inline-flex h-12 w-full items-center justify-center whitespace-nowrap rounded-button bg-accent-on-section px-5 text-sm font-extrabold text-section transition-opacity duration-150 hover:opacity-90 active:scale-[0.97] disabled:opacity-60 motion-reduce:transform-none"
                  >
                    {isApproving
                      ? "Approving…"
                      : pendingCount === 1
                        ? "Approve"
                        : `Approve all ${pendingCount}`}
                  </button>
                </form>
                <button
                  type="button"
                  disabled={isApproving || isDeclining}
                  onClick={() => declineDialogRef.current?.showModal()}
                  className="inline-flex h-12 items-center justify-center whitespace-nowrap rounded-button border border-divider-section px-5 text-sm font-bold text-text-on-section transition-colors duration-150 hover:bg-section-item-hover active:scale-[0.97] disabled:opacity-60 motion-reduce:transform-none"
                >
                  {pendingCount === 1 ? "Decline" : "Decline all"}
                </button>
              </div>
              {approveState.status === "error" && (
                <p role="alert" className="text-sm text-text-on-section">
                  {approveState.message}
                </p>
              )}
            </div>
          ),
        })}
      />

      <main id="main-content" className="flex-1">
        <div className="relative z-[2] mx-auto -mt-14 flex max-w-content flex-col gap-3.5 px-page pb-20 tablet:-mt-24 tablet:gap-5 tablet:pb-32 desktop:-mt-28 desktop:flex-row desktop:items-start">
          <div className="min-w-0 desktop:flex-1">
            <LessonsCard lessons={lessons} />
          </div>
          <div className="flex flex-col gap-3.5 tablet:gap-5 desktop:w-[360px] desktop:flex-shrink-0">
            <BookingCard batch={batch} isRequested={isRequested} pendingCount={pendingCount} />
            {canCancelAll && (
              <ChangeLessonsCard
                refundCents={batch.cancelRemaining.refundCents}
                cancelLabel={cancelLabel}
                isCanceling={isCanceling}
                onOpenCancel={() => cancelDialogRef.current?.showModal()}
              />
            )}
          </div>
        </div>
      </main>

      <form id={DECLINE_FORM_ID} action={declineFormAction} />
      <ConfirmDialog
        dialogRef={declineDialogRef}
        title={
          pendingCount === 1 ? "Decline this request?" : `Decline all ${pendingCount} requests?`
        }
        description={
          pendingCount === 1
            ? "The family gets an email. You can leave a reason."
            : "The family gets an email for each lesson. You can leave a reason."
        }
        formId={DECLINE_FORM_ID}
        confirmLabel={pendingCount === 1 ? "Decline" : "Decline all"}
        confirmDanger
        cancelLabel="Keep"
        isPending={isDeclining}
        {...(declineState.status === "error" && { errorMessage: declineState.message })}
        onCancel={() => declineDialogRef.current?.close()}
      >
        <div className="flex flex-col gap-3">
          <RefundLine refundCents={sumCharges(pendingLessons)} />
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-text-secondary">Reason (optional)</span>
            <textarea
              name="reason"
              form={DECLINE_FORM_ID}
              rows={3}
              maxLength={DECLINE_REASON_MAX_LENGTH}
              placeholder="e.g. scheduling conflict"
              className="resize-none rounded-card border border-border bg-card-raised-bg px-3 py-2 text-base text-text placeholder:text-text-secondary focus:outline-none focus:ring-2 focus:ring-focus-ring tablet:text-sm"
            />
          </label>
        </div>
      </ConfirmDialog>

      <form id={CANCEL_FORM_ID} action={cancelFormAction} />
      <ConfirmDialog
        dialogRef={cancelDialogRef}
        title={`${cancelLabel}?`}
        description={
          pendingCount > 0
            ? "This includes lessons you haven't approved yet. It can't be undone."
            : "This can't be undone."
        }
        formId={CANCEL_FORM_ID}
        confirmLabel="Cancel lessons"
        confirmPendingLabel="Canceling…"
        confirmDanger
        cancelLabel="Keep them"
        isPending={isCanceling}
        {...(cancelState.status === "error" && { errorMessage: cancelState.message })}
        onCancel={() => cancelDialogRef.current?.close()}
      >
        <RefundLine refundCents={batch.cancelRemaining.refundCents} />
      </ConfirmDialog>
    </div>
  );
}

function HeroMeta({ lessons }: { lessons: CoachBatchLesson[] }) {
  if (lessons.length === 0) return null;
  const { label, tone } = summarizeStatuses(lessons);
  const details = [
    uniqueSwimmerNames(lessons).join(", "),
    uniquePoolNames(lessons).join(", "),
    formatLengths(lessons),
  ].filter(Boolean);

  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
      <span
        data-testid="batch-status-tag"
        className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-extrabold ${HERO_TAG_TONES[tone]}`}
      >
        {label}
      </span>
      {details.map((detail, index) => (
        <span key={detail} className="inline-flex items-center gap-3.5">
          {detail}
          {index < details.length - 1 && <span aria-hidden="true">·</span>}
        </span>
      ))}
    </div>
  );
}

function RaisedCard({ children }: { children: ReactNode }) {
  return (
    <section className="rounded-card border border-card-raised-border bg-card-raised-bg p-[18px] dark:border-t-card-raised-top-edge tablet:p-6">
      {children}
    </section>
  );
}

function LessonsCard({ lessons }: { lessons: CoachBatchLesson[] }) {
  const hasMixedStatuses = new Set(lessons.map((lesson) => lesson.status)).size > 1;

  return (
    <RaisedCard>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[1.375rem] text-heading">Lessons</h2>
        {lessons.length > 0 && (
          <p className="hidden text-sm text-text-secondary tablet:block">Tap one to open it</p>
        )}
      </div>
      {lessons.length === 0 ? (
        <p className="mt-3 text-sm text-text-secondary">This booking has no lessons on record.</p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {lessons.map((lesson) => (
            <li key={lesson.id}>
              <LessonRow lesson={lesson} hasMixedStatuses={hasMixedStatuses} />
            </li>
          ))}
        </ul>
      )}
    </RaisedCard>
  );
}

interface LessonRowProps {
  lesson: CoachBatchLesson;
  hasMixedStatuses: boolean;
}

function LessonRow({ lesson, hasMixedStatuses }: LessonRowProps) {
  const isMuted = isMutedStatus(lesson.status);
  // The tag is hidden on phones, so rows that stand out say why in the text.
  const showsPhoneStatus = isMuted || (hasMixedStatuses && lesson.status !== "approved");
  const statusLabel = lessonStatusLabel(lesson.status);
  const details = [
    formatTimeRange(lesson.startsAt, lesson.durationMinutes),
    lesson.swimmers.map((swimmer) => swimmer.firstName).join(", "),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Link
      href={`/coach/lessons/${lesson.id}`}
      aria-label={`${formatLongDate(lesson.startsAt)}, ${details}, ${statusLabel}`}
      className="-mx-2 flex min-h-11 items-center gap-3.5 rounded-card px-2 py-3.5 transition-colors duration-150 hover:bg-card-inset-bg/40"
    >
      <span
        className={`flex h-12 w-[52px] flex-shrink-0 flex-col items-center justify-center rounded-xl bg-card-inset-bg ${isMuted ? "opacity-60" : ""}`}
      >
        <span className="text-[11px] font-extrabold uppercase leading-none tracking-[0.06em] text-text-secondary">
          {formatWeekday(lesson.startsAt)}
        </span>
        <span className="mt-1 font-heading text-xl font-semibold leading-none text-heading">
          {formatDayNumber(lesson.startsAt)}
        </span>
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={`block text-[15px] ${isMuted ? "font-semibold text-text-secondary" : "font-extrabold text-heading"}`}
        >
          <span className="tablet:hidden">{formatShortDate(lesson.startsAt)}</span>
          <span className="hidden tablet:inline">{formatLongDate(lesson.startsAt)}</span>
        </span>
        <span className="mt-0.5 block text-[13px] text-text-secondary">
          {details}
          {showsPhoneStatus && <span className="tablet:hidden"> · {statusLabel}</span>}
        </span>
      </span>
      <span
        className={`hidden flex-shrink-0 rounded-full px-2.5 py-1 text-xs font-extrabold tablet:inline-flex ${rowTagClasses(lesson.status)}`}
      >
        {statusLabel}
      </span>
      <ChevronRightIcon />
    </Link>
  );
}

function rowTagClasses(status: LessonStatus): string {
  if (status === "approved") return "bg-accent/10 text-accent";
  if (status === "pending") return "bg-pending-soft text-pending-text";
  return "bg-card-inset-bg text-text-secondary";
}

interface BookingCardProps {
  batch: CoachBatchDetail;
  isRequested: boolean;
  pendingCount: number;
}

function BookingCard({ batch, isRequested, pendingCount }: BookingCardProps) {
  const verb = isRequested ? "Requested" : "Booked";
  const isOpenRequest = isRequested && pendingCount > 0;

  return (
    <RaisedCard>
      <h2 className="text-[1.375rem] text-heading">Booking</h2>
      <Link
        href={`/coach/families/${batch.householdId}`}
        className="-mx-2 mt-1 flex min-h-11 items-center gap-3 rounded-card px-2 py-2 transition-colors duration-150 hover:bg-card-inset-bg/40"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-base font-extrabold text-heading">
            {batch.householdName ?? "This family"}
          </span>
          {batch.ownerFullName !== null && (
            <span className="block text-[13px] text-text-secondary">
              {batch.ownerFullName} · Owner
            </span>
          )}
        </span>
        <ChevronRightIcon />
      </Link>
      <dl className="divide-y divide-border border-t border-border">
        <BookingRow label={`${verb} by`}>{batch.createdByName ?? "A family member"}</BookingRow>
        <BookingRow label={`${verb} on`}>{formatDateTime(batch.createdAt)}</BookingRow>
        <BookingRow label={isRequested ? "Total" : "Charged"}>
          {formatChargeValue(batch.lessons, isOpenRequest)}
        </BookingRow>
        <BookingRow label="Balance now">{formatDollars(batch.balanceCents)}</BookingRow>
      </dl>
      {isOpenRequest && (
        <p className="mt-2 text-[13px] leading-snug text-text-secondary">
          {pendingCount === 1
            ? "This needs your OK before it is confirmed."
            : "These need your OK before they are confirmed."}
          {sumCharges(batch.lessons) > 0 && " Declining returns the money to their balance."}
        </p>
      )}
    </RaisedCard>
  );
}

function BookingRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2">
      <dt className="flex-shrink-0 text-sm text-text-secondary">{label}</dt>
      <dd className="text-right text-sm font-bold tabular-nums text-heading">{children}</dd>
    </div>
  );
}

interface ChangeLessonsCardProps {
  refundCents: number;
  cancelLabel: string;
  isCanceling: boolean;
  onOpenCancel: () => void;
}

function ChangeLessonsCard({
  refundCents,
  cancelLabel,
  isCanceling,
  onOpenCancel,
}: ChangeLessonsCardProps) {
  return (
    <RaisedCard>
      <h2 className="text-[1.375rem] text-heading">Change these lessons</h2>
      <p className="mt-2 text-[13px] leading-snug text-text-secondary">
        To move or cancel just one, open it from the list.{" "}
        {refundCents > 0
          ? `Canceling all refunds ${formatDollars(refundCents)} to the family's balance, and they get one email.`
          : "If you cancel all, the family gets one email."}
      </p>
      <button
        type="button"
        onClick={onOpenCancel}
        disabled={isCanceling}
        className="mt-3 inline-flex h-11 w-full items-center justify-center rounded-button border border-danger/60 px-5 text-sm font-extrabold text-danger transition-colors duration-150 hover:bg-danger/10 active:scale-[0.98] disabled:opacity-60 motion-reduce:transform-none"
      >
        {cancelLabel}
      </button>
    </RaisedCard>
  );
}

function RefundLine({ refundCents }: { refundCents: number }) {
  if (refundCents <= 0) return null;
  return (
    <p className="text-sm leading-relaxed text-text">
      <span className="font-semibold">{formatDollars(refundCents)}</span> will go back to the
      family&apos;s balance.
    </p>
  );
}

function ChevronRightIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="flex-shrink-0 text-text-secondary"
    >
      <path
        d="M9 6l6 6-6 6"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
