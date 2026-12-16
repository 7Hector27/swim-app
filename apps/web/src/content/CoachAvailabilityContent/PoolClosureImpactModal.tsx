"use client";

import { useEffect, useRef } from "react";
import type { PoolClosureImpactLesson } from "@swim-app/shared";

import styles from "./CoachAvailabilityContent.module.css";
import { formatLessonLA, joinNames } from "./availabilityFormat";

interface Props {
  open: boolean;
  lessons: PoolClosureImpactLesson[];
  isPending: boolean;
  errorMessage?: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function PoolClosureImpactModal({
  open,
  lessons,
  isPending,
  errorMessage,
  onCancel,
  onConfirm,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function handleBackdropClick(event: React.MouseEvent<HTMLDialogElement>) {
    if (isPending) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    ) {
      onCancel();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      onCancel={(event) => {
        if (isPending) event.preventDefault();
        else onCancel();
      }}
      onClick={handleBackdropClick}
      aria-labelledby="pool-closure-impact-title"
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h2
            id="pool-closure-impact-title"
            className="text-lg font-heading font-semibold text-text leading-tight"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            {lessons.length} booked lesson{lessons.length === 1 ? "" : "s"} overlap this closure
          </h2>
          <p className="text-sm text-text-secondary leading-relaxed">
            Existing lessons stay on the calendar. You'll need to reach out to
            each family to reschedule after you save.
          </p>
        </div>

        <ul className="flex flex-col gap-2 max-h-80 overflow-auto">
          {lessons.map((lesson) => {
            const { date, time } = formatLessonLA(lesson.startsAt);
            const statusLabel = lesson.status === "pending" ? "Pending" : "Approved";
            return (
              <li
                key={lesson.lessonId}
                className="rounded-card border border-border bg-surface-soft p-3"
              >
                <p className="text-sm font-semibold text-text">
                  {date} · {time}
                </p>
                <p className="text-xs text-text-secondary mt-0.5">
                  {joinNames(lesson.swimmerFirstNames)} · {lesson.poolName} · {statusLabel}
                </p>
              </li>
            );
          })}
        </ul>

        {errorMessage && (
          <p role="alert" aria-live="polite" className="text-sm text-danger">
            {errorMessage}
          </p>
        )}

        <div className="flex gap-3 justify-end flex-wrap">
          <button
            type="button"
            onClick={onCancel}
            disabled={isPending}
            className="inline-flex items-center justify-center h-11 px-5 rounded-button border border-border text-text font-semibold text-sm transition-colors duration-150 hover:border-text-secondary disabled:opacity-60"
          >
            Back to edit
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isPending}
            className="inline-flex items-center justify-center h-11 px-5 rounded-button bg-button-primary-background text-button-primary-text font-bold text-sm transition-opacity duration-150 disabled:opacity-60 hover:opacity-90 active:scale-[0.97]"
          >
            {isPending ? "Saving…" : "Save closure"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
