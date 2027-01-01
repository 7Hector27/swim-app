"use client";

import Link from "next/link";
import { useActionState, useLayoutEffect, useRef } from "react";

import ConfirmDialog from "@/components/ConfirmDialog";
import { removeSwimmer, type RemoveSwimmerState } from "./actions";

interface RemoveSwimmerDialogProps {
  swimmerId: string;
  firstName: string;
  onClosed: (wasRemoved: boolean) => void;
}

export default function RemoveSwimmerDialog({
  swimmerId,
  firstName,
  onClosed,
}: RemoveSwimmerDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, formAction, isPending] = useActionState<RemoveSwimmerState, FormData>(
    removeSwimmer.bind(null, swimmerId),
    { status: "idle" },
  );
  const formId = `remove-swimmer-${swimmerId}`;
  const wasRemoved = state.status === "removed";

  // Opens on mount, and again if the parent closed it before the swimmer was
  // removed, so the message is always seen.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, [wasRemoved]);

  return (
    <>
      <form id={formId} action={formAction} className="hidden" />
      <ConfirmDialog
        dialogRef={dialogRef}
        title={`Remove ${firstName}?`}
        description={`This removes ${firstName} from your account. Past lesson records are kept.`}
        formId={formId}
        confirmLabel="Remove"
        confirmDanger
        isPending={isPending}
        {...(wasRemoved && { doneMessage: `${firstName} was removed.` })}
        {...(state.status === "error" && { errorMessage: state.message })}
        onCancel={() => dialogRef.current?.close()}
        onClosed={() => onClosed(wasRemoved)}
      >
        {state.status === "has_upcoming_lessons" && (
          <div className="flex flex-col items-start gap-1 text-sm">
            <p role="alert" className="text-danger">
              {upcomingLessonsMessage(firstName, state.upcomingLessonCount)}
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
    </>
  );
}

function upcomingLessonsMessage(firstName: string, lessonCount: number): string {
  return lessonCount === 1
    ? `${firstName} still has an upcoming lesson. Cancel it before removing ${firstName}.`
    : `${firstName} still has ${lessonCount} upcoming lessons. Cancel them before removing ${firstName}.`;
}
