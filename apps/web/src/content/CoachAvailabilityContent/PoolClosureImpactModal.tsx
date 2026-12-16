"use client";

import { useEffect, useRef } from "react";
import type { PoolClosureImpactLesson } from "@swim-app/shared";

import styles from "./CoachAvailabilityContent.module.css";
import { formatLessonLA, joinNames } from "./availabilityFormat";

interface Props {
  open: boolean;
  lessons: PoolClosureImpactLesson[];
  onDismiss: () => void;
}

export default function PoolClosureImpactModal({ open, lessons, onDismiss }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function handleBackdropClick(event: React.MouseEvent<HTMLDialogElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    ) {
      onDismiss();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      onCancel={onDismiss}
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
            {lessons.length} booked lesson{lessons.length === 1 ? "" : "s"} land inside this closure
          </h2>
          <p className="text-sm text-text-secondary leading-relaxed">
            The closure is saved. Reach out to each family to reschedule.
            Nothing was changed for them.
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

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onDismiss}
            className="inline-flex items-center justify-center h-11 px-5 rounded-button bg-button-primary-background text-button-primary-text font-bold text-sm transition-opacity duration-150 hover:opacity-90 active:scale-[0.97]"
          >
            Got it
          </button>
        </div>
      </div>
    </dialog>
  );
}
