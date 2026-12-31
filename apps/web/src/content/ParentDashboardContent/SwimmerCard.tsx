"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";

import { BookLink } from "@/components/BookGate";
import ConfirmDialog from "@/components/ConfirmDialog";
import { paletteFor } from "@/lib/avatarPalette";
import type { RemoveSwimmerState } from "./actions";
import styles from "./SwimmerCard.module.css";

interface SwimmerCardProps {
  id: string;
  firstName: string;
  lastName: string;
  age: number;
  clubName: string | null;
  isNewSwimmer: boolean;
  hasUpcomingLesson: boolean;
  lastEvaluatedLabel: string | null;
  bestEvent: { label: string; timeString: string } | null;
  onLeaderboards: boolean;
  colorIndex: number;
  canBook: boolean;
  canRemove: boolean;
  removeAction: (_prevState: RemoveSwimmerState, _formData: FormData) => Promise<RemoveSwimmerState>;
}

export default function SwimmerCard({
  id,
  firstName,
  lastName,
  age,
  clubName,
  isNewSwimmer,
  hasUpcomingLesson,
  lastEvaluatedLabel,
  bestEvent,
  onLeaderboards,
  colorIndex,
  canBook,
  canRemove,
  removeAction,
}: SwimmerCardProps) {
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [removeState, removeFormAction, isRemoving] = useActionState<RemoveSwimmerState, FormData>(
    removeAction,
    { status: "idle" },
  );

  const overflowTriggerRef = useRef<HTMLButtonElement>(null);
  const overflowMenuRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const formId = `remove-swimmer-${id}`;
  const initials = `${firstName[0] ?? ""}${lastName[0] ?? ""}`.toUpperCase();
  const subheader = isNewSwimmer
    ? "New swimmer"
    : clubName
      ? `Age ${age} \u00B7 ${clubName}`
      : `Age ${age}`;
  const palette = paletteFor(colorIndex);

  useEffect(() => {
    if (!overflowOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (
        overflowMenuRef.current &&
        !overflowMenuRef.current.contains(event.target as Node) &&
        overflowTriggerRef.current &&
        !overflowTriggerRef.current.contains(event.target as Node)
      ) {
        setOverflowOpen(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [overflowOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    function handleClose() {
      overflowTriggerRef.current?.focus();
    }
    dialog.addEventListener("close", handleClose);
    return () => dialog.removeEventListener("close", handleClose);
  }, []);

  function handleOverflowKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape" && overflowOpen) {
      setOverflowOpen(false);
      overflowTriggerRef.current?.focus();
    }
  }

  function handleRemoveClick() {
    setOverflowOpen(false);
    dialogRef.current?.showModal();
  }

  function handleDialogCancel() {
    dialogRef.current?.close();
  }

  const showBookFirstLesson = canBook && isNewSwimmer && !hasUpcomingLesson;

  return (
    <div className="rounded-card border border-border bg-surface-raised p-4 flex flex-col gap-3 break-words">
      {canRemove && <form id={formId} action={removeFormAction} className="hidden" />}

      <div className="flex items-center gap-3">
        <div
          className={`flex-shrink-0 w-12 h-12 rounded-full flex items-center justify-center font-heading font-bold text-base ${palette.light} ${palette.dark}`}
          aria-hidden="true"
        >
          <span className="select-none">{initials}</span>
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="min-w-0 font-heading font-bold text-xl text-text">
              {firstName} {lastName}
            </p>
            {onLeaderboards && (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-accent text-accent text-xs font-semibold px-2 h-5 leading-none"
                aria-label={`${firstName} appears on public leaderboards`}
              >
                <TrophyIcon />
                On leaderboards
              </span>
            )}
          </div>
          <p className="text-sm text-text-secondary mt-0.5 truncate">{subheader}</p>
        </div>

        {canRemove && (
          <div className="relative flex-shrink-0" onKeyDown={handleOverflowKeyDown}>
            <button
              ref={overflowTriggerRef}
              type="button"
              aria-label={`More options for ${firstName}`}
              aria-haspopup="menu"
              aria-expanded={overflowOpen}
              onClick={() => setOverflowOpen((open) => !open)}
              className="flex items-center justify-center w-11 h-11 -mr-2 rounded-full text-text-secondary hover:bg-surface-soft transition-colors duration-150"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="12" cy="5" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="12" cy="19" r="1.8" />
              </svg>
            </button>

            {overflowOpen && (
              <div
                ref={overflowMenuRef}
                role="menu"
                aria-label={`Options for ${firstName}`}
                className={`absolute right-0 top-full mt-1 w-44 rounded-[10px] bg-surface-soft border border-border z-10 overflow-hidden py-1 ${styles.overflowMenu}`}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleRemoveClick}
                  className="w-full text-left block px-4 py-3 min-h-11 text-sm font-semibold text-danger hover:bg-border/40 transition-colors duration-100 focus-visible:outline-none focus-visible:bg-border/60"
                >
                  Remove {firstName}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {isNewSwimmer ? (
        <NewSwimmerBody firstName={firstName} />
      ) : (
        <EvaluatedSwimmerBody
          lastEvaluatedLabel={lastEvaluatedLabel}
          bestEvent={bestEvent}
        />
      )}

      <div className="mt-auto">
        {showBookFirstLesson ? (
          <BookLink
            href={`/dashboard/book?swimmer=${id}`}
            className="flex items-center justify-center h-11 rounded-full bg-surface-soft text-accent-on-soft font-bold text-sm transition-opacity hover:opacity-90 whitespace-nowrap"
          >
            Book first lesson
          </BookLink>
        ) : (
          <a
            href={`/dashboard/swimmers/${id}`}
            className="flex items-center justify-center h-11 rounded-full bg-surface-soft text-accent-on-soft font-bold text-sm transition-opacity hover:opacity-90 whitespace-nowrap"
          >
            View progress
          </a>
        )}
      </div>

      {canRemove && (
        <ConfirmDialog
          dialogRef={dialogRef}
          title={`Remove ${firstName}?`}
          description={`This removes ${firstName} from your account. Past lesson records are kept.`}
          formId={formId}
          confirmLabel="Remove"
          confirmDanger
          isPending={isRemoving}
          {...(removeState.status === "error" && { errorMessage: removeState.message })}
          onCancel={handleDialogCancel}
        >
          {removeState.status === "has_upcoming_lessons" && (
            <div className="flex flex-col items-start gap-1 text-sm">
              <p role="alert" className="text-danger">
                {upcomingLessonsMessage(firstName, removeState.upcomingLessonCount)}
              </p>
              <Link
                href="/dashboard/lessons"
                className="inline-flex items-center min-h-11 font-bold text-link hover:text-link-hover"
              >
                See upcoming lessons
              </Link>
            </div>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}

function upcomingLessonsMessage(firstName: string, lessonCount: number): string {
  return lessonCount === 1
    ? `${firstName} still has an upcoming lesson. Cancel it before removing ${firstName}.`
    : `${firstName} still has ${lessonCount} upcoming lessons. Cancel them before removing ${firstName}.`;
}

function NewSwimmerBody({ firstName }: { firstName: string }) {
  return (
    <div className="flex items-center gap-3.5 p-4 rounded-2xl bg-surface-soft">
      <div
        aria-hidden="true"
        className="flex-shrink-0 w-14 h-14 rounded-full border-[3px] border-dashed border-placeholder-border flex items-center justify-center text-xs font-bold tracking-wider text-text-secondary"
      >
        NEW
      </div>
      <div className="min-w-0">
        <p className="text-base font-bold text-text">No skills rated yet</p>
        <p className="mt-0.5 text-sm leading-snug text-text-secondary">
          Jason rates {firstName}&rsquo;s skills after their first lesson.
        </p>
      </div>
    </div>
  );
}

function EvaluatedSwimmerBody({
  lastEvaluatedLabel,
  bestEvent,
}: {
  lastEvaluatedLabel: string | null;
  bestEvent: { label: string; timeString: string } | null;
}) {
  if (lastEvaluatedLabel === null && bestEvent === null) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1.5 text-sm text-text-secondary">
      {lastEvaluatedLabel && (
        <div className="flex items-center gap-2 min-w-0">
          <span aria-hidden="true">
            <ClipboardIcon />
          </span>
          <span className="truncate">Last evaluated {lastEvaluatedLabel}</span>
        </div>
      )}
      {bestEvent && (
        <div className="flex items-center gap-2 min-w-0">
          <span aria-hidden="true">
            <TrophyIcon />
          </span>
          <span className="truncate">
            <span className="text-text font-semibold">Best {bestEvent.label}</span>{" "}
            <span className="tabular-nums">{bestEvent.timeString}</span>
          </span>
        </div>
      )}
    </div>
  );
}

function ClipboardIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="3" width="8" height="11" rx="1.5" />
      <path d="M6 3v-.5A1.5 1.5 0 0 1 7.5 1h1A1.5 1.5 0 0 1 10 2.5V3" />
      <path d="M6.5 7.5h3" />
      <path d="M6.5 10.5h3" />
    </svg>
  );
}

function TrophyIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 3h6v3a3 3 0 0 1-6 0V3Z" />
      <path d="M5 4H3.5a1 1 0 0 0-1 1v1a2 2 0 0 0 2 2h.5" />
      <path d="M11 4h1.5a1 1 0 0 1 1 1v1a2 2 0 0 1-2 2H11" />
      <path d="M8 9v2.5" />
      <path d="M6 13.5h4" />
    </svg>
  );
}
