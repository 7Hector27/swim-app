"use client";

import { useRef, useActionState } from "react";
import Link from "next/link";
import {
  lessonTypeLabel,
  type CoachLessonDetail,
  type CoachLessonDetailBooking,
  type CoachLessonDetailFamily,
  type CoachLessonDetailSwimmer,
} from "@swim-app/shared";

import CoachPageHeader from "@/components/CoachPageHeader";
import ConfirmDialog from "@/components/ConfirmDialog";
import LessonStatusBadge from "@/components/LessonStatusBadge";
import SwimmerAvatar from "@/components/SwimmerAvatar";
import { formatDollars } from "@/lib/formatDollars";
import ActionToast, { type ActionToastKind } from "./ActionToast";
import {
  cancelCoachLessonAction,
  approveCoachLessonAction,
  declineCoachLessonAction,
  markNoShowAction,
  undoNoShowAction,
  type CoachLessonDetailState,
} from "./actions";

interface Props {
  lesson: CoachLessonDetail;
  // ADR 036 Phase 8 Part B Stop 3 piece 12 (animation audit #3):
  // the approve / decline / no-show server actions redirect back to
  // the lesson detail page with ?action=<kind>. The page normalizes
  // the value and threads it here so the one-shot toast fires once on
  // mount and auto-dismisses after 2.6s. The key on the toast element
  // is the action kind — if the coach chains approve → decline back
  // to back, React remounts the toast and the transitions re-fire.
  toastAction?: ActionToastKind;
}

export default function CoachLessonDetailContent({ lesson, toastAction }: Props) {
  const cancelDialogRef = useRef<HTMLDialogElement>(null);
  const declineDialogRef = useRef<HTMLDialogElement>(null);
  const noShowDialogRef = useRef<HTMLDialogElement>(null);

  const [cancelState, cancelFormAction, isCanceling] = useActionState<
    CoachLessonDetailState,
    FormData
  >(cancelCoachLessonAction, { status: "idle" });

  const [approveState, approveFormAction, isApproving] = useActionState<
    CoachLessonDetailState,
    FormData
  >(approveCoachLessonAction, { status: "idle" });

  const [declineState, declineFormAction, isDeclining] = useActionState<
    CoachLessonDetailState,
    FormData
  >(declineCoachLessonAction, { status: "idle" });

  const [noShowState, noShowFormAction, isMarkingNoShow] = useActionState<
    CoachLessonDetailState,
    FormData
  >(markNoShowAction, { status: "idle" });

  const [undoNoShowState, undoNoShowFormAction, isUndoingNoShow] = useActionState<
    CoachLessonDetailState,
    FormData
  >(undoNoShowAction, { status: "idle" });

  const startsAt = new Date(lesson.startsAt);
  const endsAt = new Date(startsAt.getTime() + lesson.durationMinutes * 60 * 1000);
  const rawLessonType = lessonTypeLabel(lesson.swimmers.length);
  const lessonType = rawLessonType.charAt(0).toUpperCase() + rawLessonType.slice(1);
  const swimmerNames = lesson.swimmers
    .map((swimmer) => swimmer.firstName)
    .join(", ");

  const isPending = lesson.status === "pending";
  const isActive = lesson.status === "pending" || lesson.status === "approved";
  // Mark no-show is only valid once the lesson has started AND the lesson is
  // still in a markable status. The server enforces both; the UI gates the
  // control so the past-but-not-yet-started edge case can't render a stub.
  const hasStarted = startsAt.getTime() < Date.now();
  const canMarkNoShow =
    hasStarted && (lesson.status === "approved" || lesson.status === "completed");
  const isNoShow = lesson.status === "no_show";

  // Evaluate only after the lesson has started and only for swimmers
  // still on an active lesson (not canceled/declined). Server enforces
  // the lessonId check; the UI gates the button so the Evaluate hero
  // CTA can be positioned deterministically.
  const canEvaluate =
    hasStarted &&
    lesson.status !== "canceled" &&
    lesson.status !== "declined" &&
    lesson.swimmers.length > 0;
  const firstSwimmer = lesson.swimmers[0];

  // Street address lines for the Where card + Directions button. Scrubbed
  // home-pool stubs (docs/plans/pool-delete.md) ship empty address fields;
  // treat those exactly the same as a missing address.
  const hasAddress =
    lesson.locationAddress !== null && lesson.locationAddress !== "";
  const streetLine = hasAddress
    ? `${lesson.locationAddress}, ${lesson.locationCity}${
        lesson.locationState !== null ? `, ${lesson.locationState}` : ""
      }${lesson.locationZip !== null ? ` ${lesson.locationZip}` : ""}`
    : null;
  const directionsHref = streetLine
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(streetLine)}`
    : null;

  const metaLine = (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm tablet:text-[17px]">
      <LessonStatusBadge status={lesson.status} viewer="coach" />
      <MetaDot />
      <span>{lessonType} lesson</span>
      <MetaDot />
      <span>{lesson.durationMinutes} min</span>
      {swimmerNames.length > 0 && (
        <>
          <MetaDot />
          <span className="truncate">{swimmerNames}</span>
        </>
      )}
    </div>
  );

  // Hero action buttons. On tablet+ they sit in the rightSlot of the
  // CoachPageHeader; on phone the header stacks them under the title.
  const heroActions = (
    <div className="flex flex-wrap items-center gap-3">
      {canEvaluate && firstSwimmer !== undefined && (
        <Link
          href={`/coach/swimmers/${firstSwimmer.swimmerId}/evaluate?lessonId=${lesson.id}`}
          aria-label={`Evaluate ${lesson.swimmers.map((swimmer) => swimmer.firstName).join(" and ")}`}
          className="inline-flex h-11 min-w-[11rem] items-center justify-center gap-2 rounded-button bg-button-primary-background px-5 text-sm font-extrabold text-button-primary-text transition-opacity duration-150 hover:opacity-90 active:scale-[0.98] motion-reduce:transform-none"
        >
          <ClipboardIcon />
          Evaluate
        </Link>
      )}
      {directionsHref !== null && (
        <a
          href={directionsHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Directions to ${lesson.locationName}`}
          className="inline-flex h-11 min-w-[11rem] items-center justify-center gap-2 rounded-button border-[1.5px] border-text-on-section/80 px-5 text-sm font-bold text-text-on-section transition-colors duration-150 hover:bg-section-item-hover"
        >
          <PaperAirplaneIcon />
          Directions
        </a>
      )}
    </div>
  );

  return (
    <div className="flex flex-col flex-1 bg-background">
      {toastAction !== undefined ? (
        <ActionToast key={toastAction} action={toastAction} startsAt={lesson.startsAt} />
      ) : null}
      <CoachPageHeader
        eyebrow={formatHeroEyebrow(lesson.startsAt)}
        title={`${formatTime(startsAt)} to ${formatTime(endsAt)}`}
        meta={metaLine}
        rightSlot={heroActions}
      />
      <main id="main-content" className="flex-1">
        <div className="mx-auto max-w-content px-page pt-6 pb-20 tablet:pt-10 tablet:pb-28">
          <Link
            href="/coach/schedule"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-link hover:text-link-hover transition-colors duration-150 mb-4"
          >
            <BackChevronIcon />
            Schedule
          </Link>

          <div className="flex flex-col gap-4 tablet:gap-5 desktop:flex-row desktop:items-start">
            <div className="flex flex-col gap-4 tablet:gap-5 flex-1 min-w-0">
              <SwimmerCard swimmers={lesson.swimmers} />
              <WhereCard
                locationName={lesson.locationName}
                isHomePool={lesson.isHomePool}
                streetLine={streetLine}
              />
            </div>

            <div className="flex flex-col gap-4 tablet:gap-5 desktop:w-[360px] desktop:flex-shrink-0">
              {lesson.family !== null && (
                <FamilyCard family={lesson.family} />
              )}
              {lesson.booking !== null && (
                <BookingCard booking={lesson.booking} />
              )}
              {isActive && (
                <ChangeLessonCard
                  lessonId={lesson.id}
                  isPending={isPending}
                  chargeAmountCents={lesson.chargeAmountCents ?? null}
                  isApproving={isApproving}
                  isDeclining={isDeclining}
                  isCanceling={isCanceling}
                  approveFormAction={approveFormAction}
                  onOpenDecline={() => declineDialogRef.current?.showModal()}
                  onOpenCancel={() => cancelDialogRef.current?.showModal()}
                  {...(approveState.status === "error"
                    ? { approveError: approveState.message }
                    : {})}
                />
              )}
              {canMarkNoShow && (
                <NoShowCard
                  isMarkingNoShow={isMarkingNoShow}
                  onOpenNoShow={() => noShowDialogRef.current?.showModal()}
                  {...(noShowState.status === "error"
                    ? { noShowError: noShowState.message }
                    : {})}
                />
              )}
              {isNoShow && (
                <UndoNoShowCard
                  undoNoShowFormAction={undoNoShowFormAction}
                  lessonId={lesson.id}
                  isUndoingNoShow={isUndoingNoShow}
                  {...(undoNoShowState.status === "error"
                    ? { undoNoShowError: undoNoShowState.message }
                    : {})}
                />
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Decline dialog */}
      <form id="decline-detail-form" action={declineFormAction}>
        <input type="hidden" name="lessonId" value={lesson.id} />
      </form>
      <ConfirmDialog
        dialogRef={declineDialogRef}
        title="Decline this lesson?"
        description="The family will be notified. You can optionally leave a reason."
        formId="decline-detail-form"
        confirmLabel="Decline"
        confirmDanger
        cancelLabel="Keep it"
        isPending={isDeclining}
        {...(declineState.status === "error" ? { errorMessage: declineState.message } : {})}
        onCancel={() => declineDialogRef.current?.close()}
      >
        <div className="flex flex-col gap-3">
          <RefundLine
            chargeAmountCents={lesson.chargeAmountCents}
            testid="coach-decline-refund"
          />
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-text-secondary-on-section">
              Reason (optional)
            </span>
            <textarea
              name="reason"
              form="decline-detail-form"
              rows={3}
              placeholder="e.g. scheduling conflict"
              className="rounded-card border border-divider-section bg-card text-text-on-section text-sm px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-focus-ring placeholder:text-text-secondary-on-section"
            />
          </label>
        </div>
      </ConfirmDialog>

      {/* Cancel dialog */}
      <form id="cancel-coach-lesson-form" action={cancelFormAction}>
        <input type="hidden" name="lessonId" value={lesson.id} />
      </form>
      <ConfirmDialog
        dialogRef={cancelDialogRef}
        title="Cancel this lesson?"
        description={`${formatDateLabel(lesson.startsAt)} at ${formatTime(startsAt)} at ${lesson.locationName}. This can't be undone.`}
        formId="cancel-coach-lesson-form"
        confirmLabel="Cancel lesson"
        confirmDanger
        cancelLabel="Keep it"
        isPending={isCanceling}
        {...(cancelState.status === "error" ? { errorMessage: cancelState.message } : {})}
        onCancel={() => cancelDialogRef.current?.close()}
      >
        <RefundLine
          chargeAmountCents={lesson.chargeAmountCents}
          testid="coach-cancel-refund"
        />
      </ConfirmDialog>

      {/* Mark no-show dialog */}
      <form id="mark-no-show-form" action={noShowFormAction}>
        <input type="hidden" name="lessonId" value={lesson.id} />
      </form>
      <ConfirmDialog
        dialogRef={noShowDialogRef}
        title="Mark this lesson as a no-show?"
        description={`${formatDateLabel(lesson.startsAt)} at ${formatTime(startsAt)} at ${lesson.locationName}. The family will see it as missed. You can undo this.`}
        formId="mark-no-show-form"
        confirmLabel="Mark no-show"
        cancelLabel="Keep it"
        isPending={isMarkingNoShow}
        onCancel={() => noShowDialogRef.current?.close()}
      >
        <RefundLine
          chargeAmountCents={lesson.chargeAmountCents}
          testid="coach-no-show-refund"
        />
      </ConfirmDialog>
    </div>
  );
}

// ── Cards ────────────────────────────────────────────────────────────────────

// Shared raised-card container. The dark theme pulls the brighter top edge
// from --color-card-raised-top-edge; light mode keeps the hairline border.
function RaisedCard({ children }: { children: React.ReactNode }) {
  return (
    <section
      className="rounded-card border border-card-raised-border bg-card-raised-bg dark:border-t-[color:var(--color-card-raised-top-edge)] p-5 tablet:p-6"
      style={{
        backgroundColor: "var(--color-card-raised-bg)",
        borderColor: "var(--color-card-raised-border)",
      }}
    >
      {children}
    </section>
  );
}

function SwimmerCard({ swimmers }: { swimmers: CoachLessonDetailSwimmer[] }) {
  if (swimmers.length === 0) {
    return (
      <RaisedCard>
        <h2 className="font-heading text-2xl text-heading">Swimmer</h2>
        <p className="mt-3 text-sm text-text-secondary">
          No swimmers on this lesson.
        </p>
      </RaisedCard>
    );
  }

  return (
    <RaisedCard>
      <h2 className="font-heading text-2xl text-heading">Swimmer</h2>
      <div className="mt-4 flex flex-col divide-y divide-border">
        {swimmers.map((swimmer, index) => (
          <div
            key={swimmer.swimmerId}
            className={index === 0 ? "pb-4" : "py-4 last:pb-0"}
          >
            <SwimmerBlock swimmer={swimmer} />
          </div>
        ))}
      </div>
    </RaisedCard>
  );
}

function SwimmerBlock({ swimmer }: { swimmer: CoachLessonDetailSwimmer }) {
  const fullName = `${swimmer.firstName} ${swimmer.lastName}`;

  return (
    <div className="flex flex-col gap-4">
      <Link
        href={`/coach/swimmers/${swimmer.swimmerId}`}
        className="flex items-center gap-3 rounded-card min-h-11 p-1 -m-1 transition-colors hover:bg-card-inset-bg/40 focus:outline-2 focus:outline-focus-ring"
      >
        <SwimmerAvatar name={swimmer.firstName} tone="cool" />
        <div className="min-w-0 flex-1">
          <p className="text-base font-extrabold text-heading truncate">
            {fullName}
          </p>
          <p className="mt-0.5 text-sm text-text-secondary">Age {swimmer.age}</p>
          {swimmer.clubName !== null && swimmer.clubName.length > 0 && (
            <p className="mt-0.5 flex items-center gap-1.5 text-sm text-text-secondary">
              <ClubIcon />
              <span className="truncate">{swimmer.clubName}</span>
            </p>
          )}
        </div>
        <span className="text-text-secondary">
          <ChevronRightIcon />
        </span>
      </Link>

      <StatsRow swimmer={swimmer} />

      <LastFocusBox lastFocus={swimmer.lastFocus} />
    </div>
  );
}

// Three stats cells. Desktop: three across with vertical dividers. Phone:
// stacked rows with hairline top borders, each row labeled on top and
// value with inline detail underneath.
function StatsRow({ swimmer }: { swimmer: CoachLessonDetailSwimmer }) {
  const lastLesson = swimmer.lastLesson;
  const lastEval = swimmer.lastEval;

  return (
    <div className="flex flex-col divide-y divide-border tablet:flex-row tablet:divide-y-0 tablet:divide-x tablet:divide-border">
      <StatCell label="Last lesson">
        {lastLesson === null ? (
          <span className="font-bold text-heading">First lesson</span>
        ) : (
          <>
            <span className="font-bold text-heading">
              {formatShortWeekdayDate(lastLesson.startsAt)}
            </span>
            {lastLesson.poolName !== null && (
              <>
                <span className="mx-1.5 text-text-secondary">·</span>
                <span className="text-text-secondary">{lastLesson.poolName}</span>
              </>
            )}
          </>
        )}
      </StatCell>

      <StatCell label="Last eval">
        {lastEval === null ? (
          <span className="italic text-text-secondary">No evals yet</span>
        ) : (
          <>
            <span className="font-bold text-heading">
              {formatShortWeekdayDateFromDate(lastEval.sessionDate)}
            </span>
            {lastEval.overallLevel !== null && (
              <>
                <span className="mx-1.5 text-text-secondary">·</span>
                <span className="text-text-secondary">
                  Level {lastEval.overallLevel} overall
                </span>
              </>
            )}
          </>
        )}
      </StatCell>

      <StatCell label="Lessons">
        <span className="font-bold text-heading">{swimmer.totalCount} so far</span>
        {swimmer.firstLessonAt !== null && (
          <>
            <span className="mx-1.5 text-text-secondary">·</span>
            <span className="text-text-secondary">
              Since {formatMonthYearFromDate(swimmer.firstLessonAt)}
            </span>
          </>
        )}
      </StatCell>
    </div>
  );
}

function StatCell({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="py-3 tablet:py-0 tablet:px-4 first:pt-0 first:tablet:pl-0 last:pb-0 last:tablet:pr-0 flex-1 min-w-0">
      <p className="text-[11px] font-extrabold uppercase tracking-[0.1em] text-text-secondary">
        {label}
      </p>
      <p className="mt-1 text-sm">{children}</p>
    </div>
  );
}

function LastFocusBox({
  lastFocus,
}: {
  lastFocus: CoachLessonDetailSwimmer["lastFocus"];
}) {
  return (
    <div
      className="rounded-card px-4 py-3"
      style={{ backgroundColor: "var(--color-card-inset-bg)" }}
    >
      <p className="text-[11px] font-extrabold uppercase tracking-[0.1em] text-accent">
        Last focus
      </p>
      {lastFocus === null ? (
        <p className="mt-1 text-sm italic text-text-secondary">
          No focus set yet
        </p>
      ) : (
        <p className="mt-1 text-sm font-bold text-heading">
          {lastFocus.coachingPriority}
        </p>
      )}
    </div>
  );
}

function WhereCard({
  locationName,
  isHomePool,
  streetLine,
}: {
  locationName: string;
  isHomePool: boolean;
  streetLine: string | null;
}) {
  return (
    <RaisedCard>
      <h2 className="font-heading text-2xl text-heading">Where</h2>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <p className="text-base font-extrabold text-heading">{locationName}</p>
        {isHomePool && (
          <span
            className="inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-[0.08em] text-text-secondary"
            style={{ backgroundColor: "var(--color-card-inset-bg)" }}
          >
            Home pool
          </span>
        )}
      </div>
      {streetLine !== null && (
        <p className="mt-2 text-sm text-text-secondary leading-relaxed">
          {streetLine}
        </p>
      )}
    </RaisedCard>
  );
}

function FamilyCard({ family }: { family: CoachLessonDetailFamily }) {
  return (
    <RaisedCard>
      <h2 className="font-heading text-2xl text-heading">Family</h2>
      <Link
        href={`/coach/families/${family.householdId}`}
        className="mt-3 flex items-start gap-3 min-h-11 -m-1 p-1 rounded-card transition-colors hover:bg-card-inset-bg/40 focus:outline-2 focus:outline-focus-ring"
      >
        <div className="min-w-0 flex-1">
          <p className="text-base font-extrabold text-heading">
            {family.householdName}
          </p>
          {family.ownerFullName !== null && (
            <p className="mt-0.5 text-sm text-text-secondary">
              {family.ownerFullName} · Owner
            </p>
          )}
        </div>
        <span className="text-text-secondary">
          <ChevronRightIcon />
        </span>
      </Link>

      {(family.ownerPhone !== null || family.ownerEmail !== null) && (
        <div className="mt-3 flex flex-col gap-1.5">
          {family.ownerPhone !== null && (
            <a
              href={`tel:${family.ownerPhone}`}
              className="inline-flex items-center gap-2 min-h-11 text-sm text-text hover:text-link"
            >
              <PhoneIcon />
              {family.ownerPhone}
            </a>
          )}
          {family.ownerEmail !== null && (
            <a
              href={`mailto:${family.ownerEmail}`}
              className="inline-flex items-center gap-2 min-h-11 text-sm text-text hover:text-link truncate"
            >
              <EnvelopeIcon />
              <span className="truncate">{family.ownerEmail}</span>
            </a>
          )}
        </div>
      )}

      <div className="mt-4 border-t border-border pt-3">
        <p className="text-[11px] font-extrabold uppercase tracking-[0.1em] text-text-secondary">
          Balance
        </p>
        <div className="mt-1 flex items-baseline justify-between gap-3">
          <p className="font-heading text-[1.75rem] leading-none tabular-nums text-heading">
            {formatDollars(family.balanceCents)}
          </p>
          <p className="text-xs text-text-secondary text-right">
            About {formatHours(family.approximatePrivateHours)}
            <br />
            of private lessons
          </p>
        </div>
      </div>
    </RaisedCard>
  );
}

function BookingCard({ booking }: { booking: CoachLessonDetailBooking }) {
  return (
    <RaisedCard>
      <h2 className="font-heading text-2xl text-heading">Booking</h2>
      <dl className="mt-3 flex flex-col gap-2">
        <BookingRow label="Booked by">
          {booking.bookedByName ?? "Unknown"}
        </BookingRow>
        <BookingRow label="Booked on">
          {formatShortWeekdayDateFromDate(booking.bookedOnDate)}
        </BookingRow>
        <BookingRow label="Charged">
          {booking.chargedCents === null
            ? "Free lesson"
            : `${formatDollars(booking.chargedCents)} from balance`}
        </BookingRow>
      </dl>
    </RaisedCard>
  );
}

function BookingRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-sm text-text-secondary">{label}</dt>
      <dd className="text-sm font-bold text-heading text-right">{children}</dd>
    </div>
  );
}

interface ChangeLessonCardProps {
  lessonId: string;
  isPending: boolean;
  chargeAmountCents: number | null;
  isApproving: boolean;
  isDeclining: boolean;
  isCanceling: boolean;
  approveFormAction: (payload: FormData) => void;
  onOpenDecline: () => void;
  onOpenCancel: () => void;
  approveError?: string;
}

function ChangeLessonCard({
  lessonId,
  isPending,
  chargeAmountCents,
  isApproving,
  isDeclining,
  isCanceling,
  approveFormAction,
  onOpenDecline,
  onOpenCancel,
  approveError,
}: ChangeLessonCardProps) {
  const hasCharge = typeof chargeAmountCents === "number" && chargeAmountCents > 0;
  const helperLine = hasCharge
    ? `Canceling refunds ${formatDollars(chargeAmountCents)} to the family's balance. Either way, the family gets an email.`
    : "The family gets an email either way.";

  return (
    <RaisedCard>
      <h2 className="font-heading text-2xl text-heading">Change this lesson</h2>

      {isPending ? (
        <>
          <p className="mt-2 text-sm text-text-secondary">
            This lesson is waiting for your approval.
          </p>
          <form
            id="approve-detail-form"
            action={approveFormAction}
            className="mt-4"
          >
            <input type="hidden" name="lessonId" value={lessonId} />
          </form>
          <div className="mt-3 flex flex-wrap gap-3">
            <button
              type="submit"
              form="approve-detail-form"
              disabled={isApproving || isDeclining}
              className="inline-flex h-11 min-w-[8rem] items-center justify-center rounded-button bg-button-primary-background px-5 text-sm font-extrabold text-button-primary-text transition-opacity duration-150 hover:opacity-90 active:scale-[0.98] disabled:opacity-60 motion-reduce:transform-none"
            >
              {isApproving ? "Approving…" : "Approve"}
            </button>
            <button
              type="button"
              disabled={isApproving || isDeclining}
              onClick={onOpenDecline}
              className="inline-flex h-11 min-w-[8rem] items-center justify-center rounded-button border-[1.5px] border-border px-5 text-sm font-bold text-text transition-colors duration-150 hover:bg-card-inset-bg/40 disabled:opacity-60"
            >
              Decline
            </button>
          </div>
          {approveError !== undefined && (
            <p role="alert" className="mt-3 text-sm text-danger">
              {approveError}
            </p>
          )}
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-text-secondary leading-relaxed">
            {helperLine}
          </p>
          <div className="mt-4 flex items-center justify-between gap-3">
            <Link
              href={`/coach/lessons/${lessonId}/reschedule`}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-button border-[1.5px] border-border px-5 text-sm font-bold text-text transition-colors duration-150 hover:bg-card-inset-bg/40 active:scale-[0.98] motion-reduce:transform-none"
            >
              <CalendarIcon />
              Reschedule
            </Link>
            <button
              type="button"
              onClick={onOpenCancel}
              disabled={isCanceling}
              className="inline-flex h-11 items-center justify-center px-2 text-sm font-extrabold text-danger transition-colors duration-150 hover:underline disabled:opacity-60"
            >
              Cancel lesson
            </button>
          </div>
        </>
      )}
    </RaisedCard>
  );
}

function NoShowCard({
  isMarkingNoShow,
  onOpenNoShow,
  noShowError,
}: {
  isMarkingNoShow: boolean;
  onOpenNoShow: () => void;
  noShowError?: string;
}) {
  return (
    <RaisedCard>
      <h2 className="font-heading text-2xl text-heading">Mark no-show</h2>
      <p className="mt-2 text-sm text-text-secondary leading-relaxed">
        Flag this lesson as a no-show if the family didn&apos;t attend. No email
        goes out; the lesson stays on your calendar as history and the family
        sees it as missed.
      </p>
      <div className="mt-4">
        <button
          type="button"
          disabled={isMarkingNoShow}
          onClick={onOpenNoShow}
          className="inline-flex h-11 items-center justify-center rounded-button border-[1.5px] border-border px-5 text-sm font-bold text-text transition-colors duration-150 hover:bg-card-inset-bg/40 disabled:opacity-60"
        >
          {isMarkingNoShow ? "Marking…" : "Mark no-show"}
        </button>
      </div>
      {noShowError !== undefined && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {noShowError}
        </p>
      )}
    </RaisedCard>
  );
}

function UndoNoShowCard({
  undoNoShowFormAction,
  lessonId,
  isUndoingNoShow,
  undoNoShowError,
}: {
  undoNoShowFormAction: (payload: FormData) => void;
  lessonId: string;
  isUndoingNoShow: boolean;
  undoNoShowError?: string;
}) {
  return (
    <RaisedCard>
      <h2 className="font-heading text-2xl text-heading">Marked no-show</h2>
      <p className="mt-2 text-sm text-text-secondary leading-relaxed">
        Undo returns this lesson to its previous state (completed if the end
        time has passed, otherwise approved).
      </p>
      <form id="undo-no-show-form" action={undoNoShowFormAction} className="mt-4">
        <input type="hidden" name="lessonId" value={lessonId} />
        <button
          type="submit"
          disabled={isUndoingNoShow}
          className="inline-flex h-11 items-center justify-center rounded-button border-[1.5px] border-border px-5 text-sm font-bold text-text transition-colors duration-150 hover:bg-card-inset-bg/40 disabled:opacity-60"
        >
          {isUndoingNoShow ? "Undoing…" : "Undo no-show"}
        </button>
      </form>
      {undoNoShowError !== undefined && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {undoNoShowError}
        </p>
      )}
    </RaisedCard>
  );
}

// ── Icons ────────────────────────────────────────────────────────────────────

function MetaDot() {
  return (
    <span aria-hidden="true" className="text-text-secondary-on-section">
      ·
    </span>
  );
}

function BackChevronIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M10 12L6 8l4-4"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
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

function ClipboardIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect
        x="6"
        y="4"
        width="12"
        height="17"
        rx="2"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M9 4v2h6V4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PaperAirplaneIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3 11l18-8-8 18-2-8z"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ClubIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 4h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 6a2 2 0 0 1 2-2z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function EnvelopeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect
        x="3"
        y="5"
        width="18"
        height="14"
        rx="2"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M3 7l9 6 9-6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect
        x="4"
        y="6"
        width="16"
        height="14"
        rx="2"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M4 10h16M8 4v4M16 4v4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

// ADR 036 Phase 8 Part B Stop 3 piece 4: shared refund-preview line
// used by the coach cancel / decline / no-show confirmation dialogs.
// Suppressed on free or already-refunded lessons (chargeAmountCents is
// null) and on anonymized rows (no live household balance to refund).
function RefundLine({
  chargeAmountCents,
  testid,
}: {
  chargeAmountCents: number | null | undefined;
  testid: string;
}) {
  if (typeof chargeAmountCents !== "number" || chargeAmountCents <= 0) return null;
  return (
    <p className="text-sm text-text leading-relaxed" data-testid={testid}>
      <span className="font-semibold">{formatDollars(chargeAmountCents)}</span> will
      go back to the family&apos;s balance.
    </p>
  );
}

// ── Formatters ───────────────────────────────────────────────────────────────

function formatHeroEyebrow(startsAt: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "long",
    month: "short",
    day: "numeric",
  })
    .format(new Date(startsAt))
    .toUpperCase();
}

function formatDateLabel(startsAt: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date(startsAt));
}

function formatTime(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

function formatShortWeekdayDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

// Parse a YYYY-MM-DD LA calendar date without the UTC midnight shift that
// `new Date(isoDate)` introduces.
function formatShortWeekdayDateFromDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function formatMonthYearFromDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    year: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function formatHours(hours: number): string {
  if (hours === 0) return "0 hrs";
  // The pricing module already floors to the nearest half-hour, so the
  // numeric value is always integer or .5 — show at most one decimal.
  const rounded = Math.round(hours * 2) / 2;
  const label = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${label} hrs`;
}
