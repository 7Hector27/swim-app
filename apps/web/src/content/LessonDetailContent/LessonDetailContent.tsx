"use client";

import { useEffect, useRef, useActionState } from "react";
import Link from "next/link";

import { lessonTypeLabel, type LessonLocation, type UpcomingLesson } from "@swim-app/shared";

import AddNoteForm from "@/components/AddNoteForm";
import ConfirmDialog from "@/components/ConfirmDialog";
import BatchModeBadge from "@/components/BatchModeBadge";
import WaveDivider from "@/components/WaveDivider";
import { paletteFor } from "@/lib/avatarPalette";
import { formatDollars } from "@/lib/formatDollars";
import {
  buildMapHref,
  formatBookedOn,
  formatCountdown,
  formatLongDate,
  formatShortDate,
  formatTime,
  fullAddressLine,
  heroStatusPresentation,
  initialFor,
  swimmerRowInfo,
  type HeroStatusTone,
} from "./helpers";
import {
  cancelBatchRemainingAction,
  cancelLessonAction,
  type LessonDetailState,
} from "./actions";

// Minimal shape the content needs for each household swimmer: identity
// (used to look up swimmers listed on the lesson), palette index (derived
// from array order on the server), and current age (null when the server
// couldn't resolve one). Kept lean so the server page only sends what the
// UI actually reads across the RSC boundary.
export interface HouseholdSwimmer {
  id: string;
  ageYears: number | null;
}

interface Props {
  lesson: UpcomingLesson;
  locations: LessonLocation[];
  isViewer: boolean;
  isCoach: boolean;
  batchSiblings?: UpcomingLesson[];
  // Household swimmer list used to resolve palette color (array order)
  // and age for the "Who's swimming" card. Defaults to an empty array
  // when the server can't load it; swimmers not in the list render
  // with palette 0 and no age line.
  householdSwimmers?: HouseholdSwimmer[];
  // ISO timestamp of "now" captured by the server at request time so
  // SSR and hydrate agree on the countdown wording (TODAY/TOMORROW/...).
  // Also used to decide whether the lesson is in the past.
  nowIso?: string;
}

export default function LessonDetailContent({
  lesson,
  locations,
  isViewer,
  isCoach,
  batchSiblings = [],
  householdSwimmers = [],
  nowIso,
}: Props) {
  const cancelDialogRef = useRef<HTMLDialogElement>(null);
  const cancelBatchDialogRef = useRef<HTMLDialogElement>(null);
  const cancelSuccessDialogRef = useRef<HTMLDialogElement>(null);

  const [cancelState, cancelFormAction, isCanceling] = useActionState<LessonDetailState, FormData>(
    cancelLessonAction,
    { status: "idle" },
  );
  const [cancelBatchState, cancelBatchFormAction, isCancelingBatch] = useActionState<
    LessonDetailState,
    FormData
  >(cancelBatchRemainingAction, { status: "idle" });

  // ADR 036 Phase 8 Part B Stop 3 piece 4: when the cancel succeeds,
  // close the confirm dialog and open the refund-confirmation dialog so
  // the parent sees "Cancelled. Refunded $X. New balance $Y." before
  // going back to the dashboard. Free-lesson cancels still show the
  // dialog but drop the refund line.
  useEffect(() => {
    if (cancelState.status !== "canceled") return;
    cancelDialogRef.current?.close();
    cancelSuccessDialogRef.current?.showModal();
  }, [cancelState]);
  useEffect(() => {
    if (cancelBatchState.status !== "canceled") return;
    cancelBatchDialogRef.current?.close();
    cancelSuccessDialogRef.current?.showModal();
  }, [cancelBatchState]);

  const successState =
    cancelBatchState.status === "canceled"
      ? cancelBatchState
      : cancelState.status === "canceled"
        ? cancelState
        : null;

  const startsAt = new Date(lesson.startsAt);
  const endsAt = new Date(startsAt.getTime() + lesson.durationMinutes * 60 * 1000);
  const referenceNow = nowIso ?? new Date().toISOString();
  const lessonHasStarted = new Date(referenceNow) >= startsAt;
  // Coaches hit this page via the same route but have their own
  // management surface at /coach/lessons/:id. Keep the reschedule and
  // cancel buttons off here (defense in depth: the API already gates
  // writes to a household manager).
  const isActive = lesson.status === "pending" || lesson.status === "approved";
  const canModify = !isViewer && !isCoach && !lessonHasStarted && isActive;
  const canCancelBatch =
    !isViewer && !isCoach && lesson.batchId !== null && batchSiblings.length > 1;

  const location = locations.find((candidate) => candidate.id === lesson.locationId) ?? null;
  const canAddToCalendar = !isCoach && !lessonHasStarted && lesson.status === "approved";
  const isStubPool = location !== null && location.address === "";
  const addressLine = location !== null && !isStubPool ? fullAddressLine(location) : null;
  const mapHref = buildMapHref(location, lesson.locationName);

  const otherFutureSiblings = batchSiblings
    .filter((sibling) => sibling.id !== lesson.id)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const showBookingList = lesson.batchId !== null && otherFutureSiblings.length > 0;

  // DELETE /lessons/batch/:batchId/remaining only touches lessons that
  // are still pending or approved AND strictly future-dated; mirror
  // those rules on the client so a sibling that flipped to completed /
  // canceled / past-start between fetch and dialog open can't inflate
  // the "Cancel N lessons?" count or the refund preview total.
  const nowDate = new Date(referenceNow);
  const cancelDialogSiblings = [...batchSiblings]
    .filter(
      (sibling) =>
        (sibling.status === "pending" || sibling.status === "approved")
        && new Date(sibling.startsAt) > nowDate,
    )
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  const batchRefundPreviewCents = cancelDialogSiblings.reduce((sum, sibling) => {
    const charge = sibling.chargeAmountCents;
    return typeof charge === "number" ? sum + charge : sum;
  }, 0);

  const countdownLabel = formatCountdown(lesson.startsAt, referenceNow);
  const statusPresentation = heroStatusPresentation(lesson.status);

  const rawTypeLabel = lessonTypeLabel(lesson.swimmers.length);
  const typeLabel = rawTypeLabel.charAt(0).toUpperCase() + rawTypeLabel.slice(1);
  const hasPrice = typeof lesson.chargeAmountCents === "number" && lesson.chargeAmountCents > 0;

  return (
    <div className="flex flex-col flex-1 bg-background">
      <main id="main-content" className="flex-1">
        <section className="bg-section text-text-on-section">
          <div className="mx-auto max-w-content px-page pt-3 pb-10 tablet:pt-5 tablet:pb-12">
            <Link
              href="/dashboard/lessons"
              className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-text-secondary-on-section no-underline hover:text-text-on-section focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent-on-section transition-colors duration-150"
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
              Lessons
            </Link>

            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
              <HeroStatusPill presentation={statusPresentation} />
              {(isActive || lessonHasStarted) && (
                <span className="text-xs font-extrabold tracking-[0.06em] text-accent-on-section">
                  {countdownLabel}
                </span>
              )}
              {lesson.batchMode !== null && <BatchModeBadge mode={lesson.batchMode} onSection />}
            </div>

            <h1 className="mt-3 font-heading font-semibold text-4xl tablet:text-5xl leading-[1.05]">
              {formatLongDate(lesson.startsAt)}
            </h1>
            <p className="mt-1 text-base tablet:text-lg font-semibold text-text-secondary-on-section tabular-nums">
              {formatTime(startsAt)} to {formatTime(endsAt)}
              <span className="mx-2" aria-hidden="true">
                ·
              </span>
              {lesson.durationMinutes} min
            </p>
          </div>
        </section>
        <WaveDivider from="section" to="background" />

        <div className="mx-auto max-w-content px-page pb-20 tablet:pb-24">
          <div className="flex flex-col desktop:grid desktop:grid-cols-[1fr_340px] desktop:items-start gap-5 tablet:gap-6">
            <div className="flex flex-col gap-5 tablet:gap-6 desktop:order-1">
              {lesson.status === "declined" && lesson.declineReason && (
                <section className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6">
                  <CardHeader title="Why Coach Jason declined" icon="note" />
                  <p className="text-sm text-text leading-relaxed whitespace-pre-wrap break-words">
                    {lesson.declineReason}
                  </p>
                </section>
              )}
              <SwimmersCard
                swimmers={lesson.swimmers}
                householdSwimmers={householdSwimmers}
              />
              <WhereCard
                poolName={lesson.locationName}
                addressLine={addressLine}
                mapHref={mapHref}
              />
              <DetailsCard
                typeLabel={typeLabel}
                durationMinutes={lesson.durationMinutes}
                bookedAt={lesson.createdAt}
                chargeAmountCents={hasPrice ? lesson.chargeAmountCents! : null}
                {...(lesson.movedAt !== null && lesson.previousStartsAt !== null
                  ? {
                      rescheduledFrom: {
                        movedAt: lesson.movedAt,
                        previousStartsAt: lesson.previousStartsAt,
                      },
                    }
                  : {})}
              />
              {showBookingList && (
                <BookingListCard
                  siblings={otherFutureSiblings}
                />
              )}
            </div>

            <aside className="desktop:order-2 desktop:w-full desktop:sticky desktop:top-6">
              <ActionsCard
                lesson={lesson}
                canModify={canModify}
                canAddToCalendar={canAddToCalendar}
                canCancelBatch={canCancelBatch}
                isOver={lessonHasStarted || !isActive}
                isViewer={isViewer}
                onOpenCancelDialog={() => cancelDialogRef.current?.showModal()}
                onOpenCancelBatchDialog={() => cancelBatchDialogRef.current?.showModal()}
              />
            </aside>
          </div>

          {isCoach && lesson.swimmers.length > 0 && (
            <section className="mt-10 flex flex-col gap-4">
              <h2 className="text-xl text-heading">Lesson notes</h2>
              {lesson.swimmers.map((swimmer) => (
                <div
                  key={swimmer.swimmerId}
                  className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6 flex flex-col gap-3"
                >
                  <p className="text-sm font-semibold text-text">
                    {swimmer.firstName} {swimmer.lastName}
                  </p>
                  <AddNoteForm swimmerId={swimmer.swimmerId} lessonId={lesson.id} label="Note" />
                </div>
              ))}
            </section>
          )}
        </div>
      </main>

      <form id="cancel-form" action={cancelFormAction} className="hidden">
        <input type="hidden" name="lessonId" value={lesson.id} />
      </form>
      {canCancelBatch && (
        <form id="cancel-batch-form" action={cancelBatchFormAction} className="hidden">
          <input type="hidden" name="batchId" value={lesson.batchId ?? ""} />
        </form>
      )}

      <ConfirmDialog
        dialogRef={cancelDialogRef}
        title="Cancel this lesson?"
        description={`${formatLongDate(lesson.startsAt)} at ${formatTime(startsAt)} at ${lesson.locationName}. This can't be undone.`}
        formId="cancel-form"
        confirmLabel="Cancel lesson"
        confirmDanger
        cancelLabel="Keep it"
        isPending={isCanceling}
        {...(cancelState.status === "error" ? { errorMessage: cancelState.message } : {})}
        onCancel={() => cancelDialogRef.current?.close()}
      >
        {hasPrice && (
          <p
            className="text-sm text-text leading-relaxed"
            data-testid="parent-cancel-refund-preview"
          >
            You&apos;ll get{" "}
            <span className="font-semibold">{formatDollars(lesson.chargeAmountCents!)}</span>{" "}
            back to your balance.
          </p>
        )}
      </ConfirmDialog>

      {successState && (
        <ConfirmDialog
          dialogRef={cancelSuccessDialogRef}
          title={
            cancelBatchState.status === "canceled"
              ? "Lessons canceled"
              : "Lesson canceled"
          }
          description=""
          formId="cancel-back-form"
          confirmLabel="Back to dashboard"
          cancelLabel="Stay here"
          isPending={false}
          onCancel={() => cancelSuccessDialogRef.current?.close()}
        >
          <div
            className="flex flex-col gap-2 text-sm text-text leading-relaxed"
            data-testid="parent-cancel-success"
          >
            {successState.refundAmountCents !== null && successState.refundAmountCents > 0 ? (
              <p>
                Refunded{" "}
                <span className="font-semibold">
                  {formatDollars(successState.refundAmountCents)}
                </span>{" "}
                to your balance.
              </p>
            ) : null}
            <p>
              New balance:{" "}
              <span className="font-semibold">
                {formatDollars(successState.newBalanceCents)}
              </span>
              .
            </p>
          </div>
        </ConfirmDialog>
      )}

      <form id="cancel-back-form" action="/dashboard" method="get" className="hidden" />
      {canCancelBatch && (
        <ConfirmDialog
          dialogRef={cancelBatchDialogRef}
          title={`Cancel ${cancelDialogSiblings.length} remaining lessons?`}
          description="These lessons will be canceled and removed from your calendar."
          formId="cancel-batch-form"
          confirmLabel="Cancel all"
          confirmDanger
          cancelLabel="Keep them"
          isPending={isCancelingBatch}
          {...(cancelBatchState.status === "error" ? { errorMessage: cancelBatchState.message } : {})}
          onCancel={() => cancelBatchDialogRef.current?.close()}
        >
          <ul className="flex flex-col gap-1.5 text-sm text-text max-h-64 overflow-y-auto">
            {cancelDialogSiblings.map((sibling) => (
              <li key={sibling.id} className="flex justify-between gap-3">
                <span>{formatLongDate(sibling.startsAt)}</span>
                <span className="text-text-secondary tabular-nums">
                  {formatTime(new Date(sibling.startsAt))}
                </span>
              </li>
            ))}
          </ul>
          {batchRefundPreviewCents > 0 && (
            <p
              className="text-sm text-text leading-relaxed"
              data-testid="parent-cancel-batch-refund-preview"
            >
              You&apos;ll get{" "}
              <span className="font-semibold">
                {formatDollars(batchRefundPreviewCents)}
              </span>{" "}
              back to your balance ({cancelDialogSiblings.length} lessons).
            </p>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}

// ── Hero ─────────────────────────────────────────────────────────────────────

const HERO_PILL_TONE: Record<HeroStatusTone, string> = {
  // bg + text per tone, sitting on the navy section. Each pair uses a
  // 14%-alpha wash of the foreground so the chip reads on dark surfaces
  // in both themes without new tokens.
  success: "bg-success-on-section/20 text-success-on-section",
  warning: "bg-pb/20 text-pb",
  muted: "bg-white/10 text-text-secondary-on-section",
  danger: "bg-danger text-button-danger-text",
};

function HeroStatusPill({
  presentation,
}: {
  presentation: ReturnType<typeof heroStatusPresentation>;
}) {
  const toneClass = HERO_PILL_TONE[presentation.tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 h-[26px] px-3 rounded-full text-xs font-extrabold tracking-wide ${toneClass}`}
    >
      <StatusIcon name={presentation.icon} />
      {presentation.label}
    </span>
  );
}

function StatusIcon({ name }: { name: ReturnType<typeof heroStatusPresentation>["icon"] }) {
  if (name === "check") {
    return (
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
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
  if (name === "clock") {
    return (
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.2" />
        <path
          d="M12 7v5l3 2"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (name === "ban") {
    return (
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.2" />
        <path
          d="M5.5 5.5l13 13"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (name === "x") {
    return (
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M6 6l12 12M18 6L6 18"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 3l10 18H2L12 3z"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path
        d="M12 10v4M12 17.5v.5"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

// ── Cards ────────────────────────────────────────────────────────────────────

function CardHeader({ title, icon }: { title: string; icon: "user" | "pin" | "note" | "list" }) {
  return (
    <div className="flex items-center gap-2.5 mb-4">
      <span
        aria-hidden="true"
        className="flex-shrink-0 w-[34px] h-[34px] rounded-[10px] bg-accent/10 text-accent flex items-center justify-center"
      >
        <CardHeaderIcon name={icon} />
      </span>
      <h2 className="m-0 font-heading font-semibold text-xl tablet:text-2xl leading-[1.1] text-heading">
        {title}
      </h2>
    </div>
  );
}

function CardHeaderIcon({ name }: { name: "user" | "pin" | "note" | "list" }) {
  if (name === "user") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="8" r="4" stroke="currentColor" strokeWidth="2" />
        <path
          d="M4 21a8 8 0 0 1 16 0"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (name === "pin") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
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
  if (name === "list") {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect
          x="4"
          y="3"
          width="16"
          height="18"
          rx="3"
          stroke="currentColor"
          strokeWidth="2"
        />
        <path
          d="M8 8h8M8 12h8M8 16h5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="4" width="14" height="13" rx="2" stroke="currentColor" strokeWidth="2" />
      <path
        d="M7 2v4M13 2v4M3 9h14"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function SwimmersCard({
  swimmers,
  householdSwimmers,
}: {
  swimmers: UpcomingLesson["swimmers"];
  householdSwimmers: HouseholdSwimmer[];
}) {
  const householdLookup = householdSwimmers.map((entry) => ({
    id: entry.id,
    ageYears: entry.ageYears,
  }));
  return (
    <section className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6">
      <CardHeader title="Who’s swimming" icon="user" />
      <ul className="flex flex-col gap-2.5">
        {swimmers.map((swimmer) => {
          const info = swimmerRowInfo(swimmer.swimmerId, householdLookup);
          const palette = paletteFor(info.colorIndex);
          const subtitle = info.age !== null ? `Age ${info.age} · See progress` : "See progress";
          return (
            <li key={swimmer.swimmerId}>
              <Link
                href={`/dashboard/swimmers/${swimmer.swimmerId}`}
                className="flex items-center gap-3 p-3 tablet:p-3.5 rounded-[14px] border border-border hover:border-accent/40 transition-colors duration-150 no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span
                  aria-hidden="true"
                  className={`flex-shrink-0 w-10 h-10 rounded-[12px] flex items-center justify-center font-heading font-semibold text-base leading-none ${palette.light} ${palette.dark}`}
                >
                  {initialFor(swimmer.firstName)}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] font-bold text-heading truncate">
                    {swimmer.firstName} {swimmer.lastName}
                  </div>
                  <div className="text-[13px] text-text-secondary">{subtitle}</div>
                </div>
                <span aria-hidden="true" className="text-text-secondary">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M9 6l6 6-6 6"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function WhereCard({
  poolName,
  addressLine,
  mapHref,
}: {
  poolName: string;
  addressLine: string | null;
  mapHref: string | null;
}) {
  return (
    <section className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6">
      <CardHeader title="Where" icon="pin" />
      <div className="text-base font-bold text-heading">{poolName}</div>
      {addressLine !== null && (
        <div className="mt-0.5 text-sm text-text-secondary">{addressLine}</div>
      )}
      {mapHref !== null && (
        <a
          href={mapHref}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-flex items-center gap-1.5 h-11 px-4 rounded-full border border-border text-sm font-bold text-heading hover:border-accent/40 hover:text-accent transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Directions
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M7 17L17 7M9 7h8v8"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </a>
      )}
    </section>
  );
}

function DetailsCard({
  typeLabel,
  durationMinutes,
  bookedAt,
  chargeAmountCents,
  rescheduledFrom,
}: {
  typeLabel: string;
  durationMinutes: number;
  bookedAt: string;
  chargeAmountCents: number | null;
  rescheduledFrom?: { movedAt: string; previousStartsAt: string };
}) {
  return (
    <section className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6">
      <CardHeader title="Details" icon="list" />
      <dl className="grid grid-cols-2 gap-2.5">
        <DetailTile label="Lesson type" value={typeLabel} />
        <DetailTile label="Length" value={`${durationMinutes} minutes`} />
        <DetailTile label="Booked" value={formatBookedOn(bookedAt)} />
        {chargeAmountCents !== null && (
          <DetailTile label="Price" value={formatDollars(chargeAmountCents)} />
        )}
      </dl>
      {rescheduledFrom && (
        <p className="mt-4 text-sm text-text-secondary leading-relaxed">
          Moved by Jason from {formatShortDate(rescheduledFrom.previousStartsAt)} at{" "}
          {formatTime(new Date(rescheduledFrom.previousStartsAt))}.
        </p>
      )}
    </section>
  );
}

function DetailTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-3.5 py-3 rounded-[14px] bg-surface-soft">
      <dt className="text-[11px] font-extrabold tracking-[0.07em] uppercase text-text-secondary">
        {label}
      </dt>
      <dd className="mt-1 text-base font-bold text-heading">{value}</dd>
    </div>
  );
}

function BookingListCard({ siblings }: { siblings: UpcomingLesson[] }) {
  return (
    <section className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6">
      <div className="flex items-baseline justify-between gap-3 mb-4">
        <h2 className="m-0 font-heading font-semibold text-xl tablet:text-2xl leading-[1.1] text-heading">
          Upcoming in this booking
        </h2>
        <span className="text-xs text-text-secondary">
          {siblings.length} {siblings.length === 1 ? "lesson" : "lessons"}
        </span>
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {siblings.map((sibling) => (
          <BookingRow key={sibling.id} sibling={sibling} />
        ))}
      </ul>
    </section>
  );
}

function BookingRow({ sibling }: { sibling: UpcomingLesson }) {
  const isPending = sibling.status === "pending";
  return (
    <li className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="flex items-center gap-3 min-w-0">
        <span
          className={`inline-block w-1.5 h-1.5 rounded-full flex-shrink-0 ${
            isPending ? "bg-text-secondary" : "bg-success"
          }`}
          aria-hidden="true"
        />
        <div className="min-w-0">
          <p className="text-sm font-semibold truncate text-text">
            {formatShortDate(sibling.startsAt)}
          </p>
          <p className="text-xs text-text-secondary tabular-nums">
            {formatTime(new Date(sibling.startsAt))} · {sibling.durationMinutes} min
          </p>
        </div>
      </div>
      <span
        className={`text-xs font-semibold ${isPending ? "text-text-secondary" : "text-success"}`}
      >
        {isPending ? "Pending" : "Confirmed"}
      </span>
    </li>
  );
}

// ── Actions ──────────────────────────────────────────────────────────────────

function ActionsCard({
  lesson,
  canModify,
  canAddToCalendar,
  canCancelBatch,
  isOver,
  isViewer,
  onOpenCancelDialog,
  onOpenCancelBatchDialog,
}: {
  lesson: UpcomingLesson;
  canModify: boolean;
  canAddToCalendar: boolean;
  canCancelBatch: boolean;
  isOver: boolean;
  isViewer: boolean;
  onOpenCancelDialog: () => void;
  onOpenCancelBatchDialog: () => void;
}) {
  if (isViewer) {
    return (
      <section className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6">
        <p className="text-sm text-text-secondary leading-relaxed">
          You can view this lesson but not change it.
        </p>
      </section>
    );
  }

  // Nothing left to change on a lesson that started or was called off.
  if (isOver) {
    return (
      <section className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6 flex flex-col gap-3">
        <Link
          href="/dashboard/book"
          className="inline-flex items-center justify-center rounded-button bg-button-primary-background text-button-primary-text font-bold text-sm h-11 px-5 w-full transition-opacity duration-150 hover:opacity-90 active:scale-[0.98] motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          Book another lesson
        </Link>
      </section>
    );
  }

  const isPending = lesson.status === "pending";
  const isConfirmed = lesson.status === "approved";

  return (
    <section className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6 flex flex-col gap-3">
      {isPending && (
        <p className="text-sm text-text-secondary leading-relaxed">
          Coach Jason hasn’t confirmed this time yet. You’ll get an email when he does.
        </p>
      )}
      {isConfirmed && canModify && (
        <Link
          href={`/dashboard/lessons/${lesson.id}/reschedule`}
          className="inline-flex items-center justify-center gap-2 rounded-button bg-button-primary-background text-button-primary-text font-bold text-sm h-11 px-5 w-full transition-opacity duration-150 hover:opacity-90 active:scale-[0.98] motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          <ActionIcon name="refresh" />
          Reschedule
        </Link>
      )}
      {canAddToCalendar && (
        <a
          href={`/api/lessons/${lesson.id}/calendar.ics`}
          className="inline-flex items-center justify-center gap-2 rounded-button border-2 border-button-outline text-button-outline font-bold text-sm h-11 px-5 w-full transition-colors duration-150 hover:bg-button-outline/5 active:scale-[0.98] motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          <ActionIcon name="calendar" />
          Add to calendar
        </a>
      )}
      {canModify && (
        <button
          type="button"
          onClick={onOpenCancelDialog}
          className="inline-flex items-center justify-center rounded-button border-2 border-danger text-danger font-bold text-sm h-11 px-5 w-full transition-colors duration-150 hover:bg-danger/10 active:scale-[0.98] motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          {isPending ? "Cancel request" : "Cancel this lesson"}
        </button>
      )}
      {canCancelBatch && (
        <button
          type="button"
          onClick={onOpenCancelBatchDialog}
          className="inline-flex items-center justify-center rounded-button border-2 border-danger text-danger font-bold text-sm h-11 px-5 w-full transition-colors duration-150 hover:bg-danger/10 active:scale-[0.98] motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          Cancel remaining lessons
        </button>
      )}
      {isConfirmed && canModify && (
        <p className="text-xs text-text-secondary leading-relaxed text-center">
          Canceling tells Coach Jason right away and can’t be undone.
        </p>
      )}
    </section>
  );
}

function ActionIcon({ name }: { name: "refresh" | "calendar" }) {
  if (name === "refresh") {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M21 12a9 9 0 1 1-3-6.7"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M21 4v5h-5"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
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
