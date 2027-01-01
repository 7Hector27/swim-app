"use client";

import { useRef, useActionState } from "react";
import Link from "next/link";
import {
  lessonTypeLabel,
  type CoachLessonSwimmer,
  type CoachScheduleLessonItem,
} from "@swim-app/shared";
import ConfirmDialog from "@/components/ConfirmDialog";
import LessonStatusBadge from "@/components/LessonStatusBadge";
import {
  approveLessonAction,
  declineLessonAction,
  type CoachLessonActionState,
} from "./actions";

interface Props {
  item: CoachScheduleLessonItem;
  // When true the row paints a light accent frame and shows an "Up next"
  // pill in place of the status badge. Dashboard "Today" sets this on
  // the next upcoming approved lesson; the schedule day view leaves it
  // off. Not persisted on the lesson itself.
  isUpNext?: boolean;
  // When provided, used for the "Requested by <name> · <time ago>" line
  // that pending/booking-request rows show. The schedule-day view wires
  // this in from the booking batch; the dashboard's Today card doesn't.
  requestedBy?: {
    name: string;
    timeAgo: string;
  };
}

const initialState: CoachLessonActionState = { status: "idle" };

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

function splitTime(label: string): { time: string; period: string } {
  const match = /^(.+?)\s+(AM|PM)$/i.exec(label);
  if (match === null) return { time: label, period: "" };
  return { time: match[1]!, period: match[2]!.toUpperCase() };
}

function initial(name: string): string {
  return name.charAt(0).toUpperCase();
}

// Icon strokes inherit currentColor so the muted/accent tone flows from
// the parent class.
function ClubIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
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

function PoolIcon() {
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

function PersonIcon() {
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

function PaperAirplaneIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3 11l18-8-8 18-2-8z"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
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

export default function CoachLessonRow({ item, isUpNext = false, requestedBy }: Props) {
  const {
    lesson,
    locationName,
    isHomePool,
    locationAddress,
    locationCity,
    locationState,
    locationZip,
  } = item;
  const declineDialogRef = useRef<HTMLDialogElement>(null);

  const approveAction = approveLessonAction.bind(null, lesson.id);
  const declineAction = declineLessonAction.bind(null, lesson.id);

  const [approveState, approveFormAction, isApproving] = useActionState<
    CoachLessonActionState,
    FormData
  >(approveAction, initialState);
  const [declineState, declineFormAction, isDeclining] = useActionState<
    CoachLessonActionState,
    FormData
  >(declineAction, initialState);

  const { time, period } = splitTime(formatTime(lesson.startsAt));

  const isAnonymized = lesson.anonymizedAt != null;
  const swimmers = isAnonymized ? [] : lesson.swimmers;
  const swimmerNamesLabel = isAnonymized
    ? "Deleted family"
    : swimmers.map((swimmer) => swimmer.firstName).join(" & ") || "No swimmers";
  const clubNames = isAnonymized
    ? []
    : Array.from(
        new Set(
          swimmers
            .map((swimmer) => swimmer.clubName)
            .filter((name): name is string => name !== null && name.length > 0),
        ),
      );
  const rawTypeLabel = lessonTypeLabel(lesson.swimmers.length);
  const sizeLabel = rawTypeLabel.charAt(0).toUpperCase() + rawTypeLabel.slice(1);

  const isPending = lesson.status === "pending" && !isAnonymized;
  const isCanceled = lesson.status === "canceled" || lesson.status === "declined";
  const showEvaluate = !isCanceled && !isAnonymized && swimmers.length > 0;

  const showHomePoolAddress =
    isHomePool &&
    locationAddress !== null &&
    locationAddress !== "" &&
    locationCity !== null &&
    locationCity !== "";
  const streetLine = showHomePoolAddress
    ? `${locationAddress}, ${locationCity}${locationState !== null ? `, ${locationState}` : ""}${
        locationZip !== null ? ` ${locationZip}` : ""
      }`
    : null;
  const directionsHref = streetLine
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(streetLine)}`
    : null;

  const approveFormId = `approve-${lesson.id}`;
  const declineFormId = `decline-${lesson.id}`;

  // Pending rows get the dashed amber frame; up-next gets a soft accent
  // frame. Both repaint on top of the surrounding Today / schedule card,
  // so they base on --color-surface-raised. Default rows have no outer
  // frame — the parent container provides the top-border separation
  // between rows.
  const rowFrame = isPending
    ? "rounded-card border-[1.5px] border-dashed border-pending-border bg-pending-soft my-1.5"
    : isUpNext
      ? "rounded-card border-[1.5px] border-[color-mix(in_srgb,var(--color-accent)_35%,var(--color-surface-raised))] bg-[color-mix(in_srgb,var(--color-accent)_7%,var(--color-surface-raised))] my-1.5"
      : "border-t border-border";

  const timeToneClass =
    isUpNext || (isPending && !isCanceled) || lesson.status === "approved"
      ? "text-heading"
      : "text-text-secondary";

  return (
    <article className={`${rowFrame} overflow-hidden`}>
      <div className="flex flex-col gap-3 p-4 tablet:grid tablet:grid-cols-[96px_minmax(0,1fr)] tablet:items-start desktop:grid-cols-[96px_minmax(0,1fr)_auto] desktop:items-center tablet:gap-5 tablet:p-5">
        {/* Time block. On phone it rides on one line with the status
            pill; on tablet+ it becomes the left column. */}
        <div className="flex items-baseline justify-between gap-3 tablet:flex-col tablet:items-start tablet:justify-center tablet:gap-1">
          <div className="flex items-baseline gap-1.5 tablet:flex-col tablet:items-start tablet:gap-1">
            <span
              className={`font-heading text-[1.75rem] leading-none tabular-nums tablet:text-[1.625rem] ${timeToneClass}`}
            >
              {time}
            </span>
            <span className="text-xs font-bold text-text-secondary tablet:mt-0">
              {period}
              {period && " · "}
              {lesson.durationMinutes} min
            </span>
          </div>
          {/* Status / Up next pill — shows on the phone header row.
              Hidden on tablet+ because the main content column takes
              over badge placement. */}
          <div className="flex items-center gap-1.5 tablet:hidden">
            {item.poolClosed && !isCanceled && (
              <span className="inline-flex items-center rounded-full border border-danger/20 bg-danger/10 px-2 py-1 text-xs font-semibold uppercase tracking-wide text-danger">
                Pool closed
              </span>
            )}
            {isUpNext ? (
              <span className="inline-flex items-center rounded-full bg-accent px-2.5 py-1 text-xs font-extrabold text-on-accent">
                Up next
              </span>
            ) : (
              <LessonStatusBadge status={lesson.status} viewer="coach" />
            )}
          </div>
        </div>

        {/* Main content column */}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            {swimmers.length > 0 && (
              <div className="flex -space-x-2" aria-hidden="true">
                {swimmers.slice(0, 3).map((swimmer) => (
                  <span
                    key={swimmer.swimmerId}
                    className="flex h-9 w-9 flex-none items-center justify-center rounded-full border-2 border-background bg-surface-soft text-sm font-extrabold text-text"
                  >
                    {initial(swimmer.firstName)}
                  </span>
                ))}
              </div>
            )}
            <span
              className={`text-base font-extrabold ${
                isAnonymized ? "italic text-text-secondary" : "text-heading"
              }`}
            >
              {swimmerNamesLabel}
            </span>
            {/* Desktop status pill sits inline with the name row */}
            <div className="hidden items-center gap-1.5 tablet:flex">
              {item.poolClosed && !isCanceled && (
                <span className="inline-flex items-center rounded-full border border-danger/20 bg-danger/10 px-2 py-1 text-xs font-semibold uppercase tracking-wide text-danger">
                  Pool closed
                </span>
              )}
              {isUpNext ? (
                <span className="inline-flex items-center rounded-full bg-accent px-2.5 py-1 text-xs font-extrabold text-on-accent">
                  Up next
                </span>
              ) : (
                <LessonStatusBadge status={lesson.status} viewer="coach" />
              )}
            </div>
          </div>

          {clubNames.length > 0 && (
            <p className="mt-1.5 flex items-center gap-2 text-sm text-text">
              <span className="inline-flex flex-none text-text-secondary">
                <ClubIcon />
              </span>
              <span className="min-w-0 truncate">{clubNames.join(" · ")}</span>
            </p>
          )}

          <div className="mt-1.5 flex items-start gap-2 text-sm text-text">
            <span className="inline-flex flex-none pt-0.5 text-text-secondary">
              <PoolIcon />
            </span>
            <div className="min-w-0 flex-1">
              <span className="inline-flex flex-wrap items-center gap-2">
                {locationName}
                {isHomePool && (
                  <span className="inline-flex items-center rounded-full border border-border bg-surface-soft px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-[0.06em] text-text-secondary">
                    Home pool
                  </span>
                )}
              </span>
              {/* Street address only renders for home pools (ADR 044 adds
                  isHomePool + address columns to the schedule payload so
                  the coach has a Directions destination for family
                  driveways). Regular pools show just the name. */}
              {streetLine !== null && (
                <p className="mt-0.5 text-xs text-text-secondary">
                  {streetLine}
                  <span className="sr-only">. {sizeLabel} lesson.</span>
                </p>
              )}
            </div>
          </div>


          {requestedBy !== undefined && (
            <p className="mt-1.5 flex items-center gap-2 text-sm text-text">
              <span className="inline-flex flex-none text-text-secondary">
                <PersonIcon />
              </span>
              <span className="min-w-0 truncate">
                Requested by {requestedBy.name} · {requestedBy.timeAgo}
              </span>
            </p>
          )}

          <LastFocusBox swimmers={swimmers} />
        </div>

        {/* Right action rail — wraps to full width on phone (handled by
            the parent flex-col). On tablet it sits under the lesson text;
            on desktop it gets its own column. */}
        <div
          className={`flex items-center gap-2 tablet:col-start-2 desktop:col-start-auto ${
            isPending ? "flex-col items-stretch tablet:flex-row tablet:items-center" : "flex-wrap"
          }`}
        >
          {isPending ? (
            <>
              <form id={approveFormId} action={approveFormAction} className="hidden" />
              <button
                type="submit"
                form={approveFormId}
                disabled={isApproving || isDeclining}
                className="inline-flex h-11 items-center justify-center gap-1.5 rounded-button bg-button-primary-background px-5 text-sm font-extrabold text-button-primary-text transition-opacity duration-150 hover:opacity-90 active:scale-[0.98] disabled:opacity-60 motion-reduce:transform-none"
              >
                <CheckIcon />
                {isApproving ? "Approving…" : "Approve"}
              </button>
              <button
                type="button"
                disabled={isApproving || isDeclining}
                onClick={() => declineDialogRef.current?.showModal()}
                className="inline-flex h-11 items-center justify-center rounded-button border-[1.5px] border-border px-4 text-sm font-bold text-heading transition-colors duration-150 hover:border-text-secondary disabled:opacity-60"
              >
                Decline
              </button>
            </>
          ) : (
            <>
              {showEvaluate && swimmers[0] !== undefined && (
                // One Evaluate button per lesson. Links to the first
                // swimmer today — a picker for multi-swimmer lessons
                // is a follow-up (see Part 2 report). The aria-label
                // keeps the name so screen readers still disambiguate.
                <Link
                  href={`/coach/swimmers/${swimmers[0].swimmerId}/evaluate?lessonId=${lesson.id}`}
                  aria-label={`Evaluate ${swimmers.map((swimmer) => swimmer.firstName).join(" and ")}`}
                  className="inline-flex h-11 items-center justify-center rounded-button bg-[color-mix(in_srgb,var(--color-accent)_10%,var(--color-surface-raised))] px-4 text-sm font-extrabold text-accent transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--color-accent)_14%,var(--color-surface-raised))]"
                >
                  Evaluate
                </Link>
              )}
              {directionsHref !== null && (
                <a
                  href={directionsHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Directions to ${locationName}`}
                  className="inline-flex h-11 items-center justify-center gap-1.5 rounded-button border-[1.5px] border-border px-4 text-sm font-bold text-heading transition-colors duration-150 hover:border-text-secondary"
                >
                  <PaperAirplaneIcon />
                  Directions
                </a>
              )}
              <Link
                href={`/coach/lessons/${lesson.id}`}
                aria-label="Open lesson"
                className="inline-flex h-11 w-11 flex-none items-center justify-center rounded-full border-[1.5px] border-border text-text-secondary transition-colors duration-150 hover:border-text-secondary hover:text-text"
              >
                <ChevronRightIcon />
              </Link>
            </>
          )}
        </div>

        {(approveState.status === "error" || declineState.status === "error") && (
          <div className="text-sm text-danger tablet:col-span-2 desktop:col-span-3">
            {approveState.status === "error" ? approveState.message : null}
            {declineState.status === "error" ? declineState.message : null}
          </div>
        )}
      </div>

      <form id={declineFormId} action={declineFormAction} />
      <ConfirmDialog
        dialogRef={declineDialogRef}
        title="Decline this lesson?"
        description="The family gets an email. You can leave a reason."
        formId={declineFormId}
        confirmLabel="Decline"
        confirmDanger
        cancelLabel="Keep it"
        isPending={isDeclining}
        {...(declineState.status === "error" ? { errorMessage: declineState.message } : {})}
        onCancel={() => declineDialogRef.current?.close()}
      >
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-text-secondary-on-section">
            Reason (optional). The family will see this.
          </span>
          <textarea
            name="reason"
            rows={3}
            placeholder="e.g. scheduling conflict"
            className="rounded-card border border-divider-section bg-card text-text-on-section text-sm px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-focus-ring placeholder:text-text-secondary-on-section"
          />
        </label>
      </ConfirmDialog>
    </article>
  );
}

// Last Focus box. Renders one row per swimmer: either the most recent
// coaching priority (plus the session date header) or a muted "No focus
// set yet" placeholder when that swimmer has never had a session with a
// non-null priority. The box only hides entirely when the lesson has no
// swimmers (anonymized family rows); otherwise it always paints so the
// coach knows the lane exists and which swimmers are owed a focus.
function LastFocusBox({ swimmers }: { swimmers: CoachLessonSwimmer[] }) {
  if (swimmers.length === 0) return null;

  const focusDates = swimmers
    .map((swimmer) => swimmer.lastFocus?.sessionDate)
    .filter((date): date is string => date != null)
    .sort();
  const mostRecentDate = focusDates.at(-1);
  const showPerSwimmerLabels = swimmers.length > 1;

  return (
    <div className="mt-2.5 rounded-card bg-surface-soft px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-extrabold uppercase tracking-[0.1em] text-accent">
          Last focus
        </span>
        {mostRecentDate !== undefined && (
          <span className="text-xs text-text-secondary">
            {formatFocusDate(mostRecentDate)}
          </span>
        )}
      </div>
      <div className="mt-1.5 flex flex-col gap-1.5">
        {swimmers.map((swimmer) => (
          <div key={swimmer.swimmerId} className="flex items-baseline gap-2">
            {showPerSwimmerLabels && (
              <span className="min-w-12 flex-none text-xs font-extrabold text-text-secondary">
                {swimmer.firstName}
              </span>
            )}
            {swimmer.lastFocus ? (
              <span className="text-sm font-semibold text-heading">
                {swimmer.lastFocus.coachingPriority}
              </span>
            ) : (
              <span className="text-sm italic text-text-secondary/70">
                No focus set yet
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function formatFocusDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}
