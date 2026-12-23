"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import type { HomePoolHideBlockedBody } from "@swim-app/shared";

import styles from "./HomePoolHideBlockedDialog.module.css";

// docs/plans/pool-delete.md — shown when the coach tries to delete a
// home pool that still has upcoming lessons. The API returns the
// lesson list on the 409; the coach reschedules each one by hand (no
// auto-move for home pools) and retries the delete afterward.

interface Props {
  open: boolean;
  poolName: string;
  blocked: HomePoolHideBlockedBody | null;
  onClose: () => void;
}

function formatLessonTime(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export default function HomePoolHideBlockedDialog({
  open,
  poolName,
  blocked,
  onClose,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  if (!blocked) return null;

  return (
    <dialog
      ref={dialogRef}
      onCancel={onClose}
      className={`${styles.dialog} rounded-card border border-border bg-background p-0 max-w-md w-full`}
    >
      <div className="flex flex-col gap-4 p-5">
        <h2 className="font-heading text-xl text-heading">Can't delete this pool yet</h2>
        <p className="text-sm text-text">
          {blocked.lessons.length === 1
            ? "1 upcoming lesson"
            : `${blocked.lessons.length} upcoming lessons`}{" "}
          at <span className="font-semibold">{poolName}</span> need to be
          moved or canceled before you can delete it. Home pools don't
          auto-move the way shared pools do.
        </p>
        <ul className="flex flex-col divide-y divide-border rounded-card border border-border">
          {blocked.lessons.map((lesson) => (
            <li
              key={lesson.lessonId}
              className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
            >
              <div className="min-w-0">
                <p className="font-semibold text-text truncate">
                  {lesson.swimmerFirstNames.length === 0
                    ? "Lesson"
                    : lesson.swimmerFirstNames.join(" & ")}
                </p>
                <p className="text-xs text-text-secondary tabular-nums">
                  {formatLessonTime(lesson.startsAt)}
                </p>
              </div>
              <Link
                href={`/coach/lessons/${lesson.lessonId}`}
                className="min-h-[44px] px-3 rounded-full border-2 border-button-outline text-button-outline text-sm font-bold flex items-center"
              >
                Open
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-full bg-button text-button-text text-sm font-bold"
          >
            Got it
          </button>
        </div>
      </div>
    </dialog>
  );
}
