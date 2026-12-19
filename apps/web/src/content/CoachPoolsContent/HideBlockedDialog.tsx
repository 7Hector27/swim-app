"use client";

import { useEffect, useRef } from "react";
import type { PoolAutoMoveNeedsAttentionLesson } from "@swim-app/shared";

import styles from "./CoachPoolsContent.module.css";

interface Props {
  open: boolean;
  poolName: string;
  lessons: PoolAutoMoveNeedsAttentionLesson[];
  onClose: () => void;
}

function formatStartsAt(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Los_Angeles",
  }).format(date);
}

export default function HideBlockedDialog({ open, poolName, lessons, onClose }: Props) {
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
      onClose();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      onClick={handleBackdropClick}
      onCancel={onClose}
      aria-labelledby="hide-blocked-title"
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2
            id="hide-blocked-title"
            className="text-lg font-heading font-semibold text-text leading-tight"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            Can't hide {poolName} yet
          </h2>
          <p className="text-sm text-text-secondary">
            These lessons are still booked here and have no other open pool.
            Reschedule them first, then try again.
          </p>
        </div>

        <ul className="flex flex-col gap-2">
          {lessons.map((lesson) => (
            <li
              key={lesson.lessonId}
              className="rounded-card border border-border bg-surface-soft p-3 flex flex-col gap-0.5"
            >
              <p className="text-sm font-semibold text-text">
                {lesson.swimmerFirstNames.join(", ") || "Lesson"}
              </p>
              <p className="text-xs text-text-secondary">
                {formatStartsAt(lesson.startsAt)}
              </p>
            </li>
          ))}
        </ul>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center h-11 px-5 rounded-button bg-button-primary-background text-button-primary-text font-bold text-sm transition-opacity duration-150 hover:opacity-90 active:scale-[0.97]"
          >
            OK
          </button>
        </div>
      </div>
    </dialog>
  );
}
