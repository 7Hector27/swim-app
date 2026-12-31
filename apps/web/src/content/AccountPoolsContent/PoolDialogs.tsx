"use client";

import { useEffect, useRef, type RefObject } from "react";
import Link from "next/link";
import type { HomePoolHideBlockedLesson } from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";

import { formatLessonStart } from "./helpers";

interface DeletePoolDialogProps {
  poolName: string;
  submitting: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

interface BlockedByLessonsDialogProps {
  lessons: HomePoolHideBlockedLesson[];
  onClose: () => void;
}

// Opens the dialog as soon as it renders. The browser then keeps focus inside
// it. Escape goes through onClose, so the page's state stays in step.
function useOpenDialog(
  isBusy: boolean,
  onClose: () => void,
): RefObject<HTMLDialogElement | null> {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    function handleEscape(event: Event) {
      event.preventDefault();
      onClose();
    }
    dialog.addEventListener("cancel", handleEscape);
    // The browser can close a dialog on a second Escape without asking. While
    // something is saving, it comes back so the result can be shown.
    function handleClose() {
      if (isBusy) dialog?.showModal();
      else onClose();
    }
    dialog.addEventListener("close", handleClose);
    return () => {
      dialog.removeEventListener("cancel", handleEscape);
      dialog.removeEventListener("close", handleClose);
    };
  }, [isBusy, onClose]);

  return dialogRef;
}

export function DeletePoolDialog({
  poolName,
  submitting,
  errorMessage,
  onClose,
  onConfirm,
}: DeletePoolDialogProps) {
  const dialogRef = useOpenDialog(submitting, onClose);
  return (
    <ConfirmDialog
      dialogRef={dialogRef}
      title={`Delete ${poolName}?`}
      description="You won't be able to book new lessons here. Past lessons stay on your schedule."
      confirmLabel="Delete pool"
      confirmPendingLabel="Deleting…"
      confirmDanger
      isPending={submitting}
      {...(errorMessage !== null && { errorMessage })}
      onConfirm={onConfirm}
      onCancel={onClose}
    />
  );
}

export function BlockedByLessonsDialog({ lessons, onClose }: BlockedByLessonsDialogProps) {
  const dialogRef = useOpenDialog(false, onClose);
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="account-pools-blocked-title"
      data-testid="account-pools-blocked-modal"
      className="m-auto w-[calc(100%-2rem)] max-w-[480px] max-h-[85dvh] overflow-hidden rounded-card border border-border bg-surface-raised p-6 text-text backdrop:bg-ink/60 open:flex open:flex-col open:gap-4"
    >
      <h2 id="account-pools-blocked-title" className="font-heading text-xl text-heading">
        This pool has upcoming lessons
      </h2>
      <p className="text-sm text-text-secondary">
        Reschedule or cancel these lessons first, or ask Coach Jason.
      </p>
      <ul className="flex min-h-0 flex-col divide-y divide-border overflow-y-auto rounded-card border border-border bg-surface-soft">
        {lessons.map((lesson) => (
          <li key={lesson.lessonId}>
            <Link
              href={`/dashboard/lessons/${lesson.lessonId}`}
              className="flex min-h-11 flex-col gap-0.5 p-3 focus-visible:-outline-offset-2"
            >
              <span className="text-sm font-semibold underline underline-offset-2">
                {lesson.swimmerFirstNames.join(", ")}
              </span>
              <span className="text-xs text-text-secondary">
                {formatLessonStart(lesson.startsAt)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onClose}
        className="flex-none self-end min-h-11 px-4 rounded-full border border-border text-text font-semibold"
      >
        Close
      </button>
    </dialog>
  );
}
