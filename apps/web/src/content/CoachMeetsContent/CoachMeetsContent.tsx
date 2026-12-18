"use client";

import { useActionState, useRef } from "react";
import Link from "next/link";
import { formatDateRange, type Course, type MeetResponse } from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import { deleteMeet } from "./actions";
import type { DeleteMeetState } from "./actions";

const COURSE_LABELS: Record<Course, string> = {
  scy: "SCY",
  scm: "SCM",
  lcm: "LCM",
};

interface CoachMeetsContentProps {
  meets: MeetResponse[];
}

function MeetRow({ meet }: { meet: MeetResponse }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [deleteState, deleteAction, isDeleting] = useActionState<DeleteMeetState, FormData>(
    deleteMeet.bind(null, meet.id),
    { status: "idle" },
  );

  function openDialog() {
    dialogRef.current?.showModal();
  }
  function closeDialog() {
    dialogRef.current?.close();
  }

  return (
    <li className="flex items-center justify-between gap-3 py-3 border-t border-border first:border-t-0">
      <div className="flex flex-col gap-0.5 min-w-0 flex-1">
        <Link
          href={`/coach/meets/${meet.id}`}
          className="font-semibold text-text text-sm hover:text-link truncate"
        >
          {meet.name}
        </Link>
        <p className="text-xs text-text-secondary">
          {formatDateRange(meet.startDate, meet.endDate)}
          {" · "}{COURSE_LABELS[meet.course]}
          {meet.swimCount > 0 && ` · ${meet.swimCount} result${meet.swimCount === 1 ? "" : "s"}`}
        </p>
      </div>

      <form id={`delete-meet-${meet.id}`} action={deleteAction} className="hidden" />
      <button
        type="button"
        onClick={openDialog}
        className="text-xs font-semibold text-danger hover:opacity-80 min-h-[44px] px-2 shrink-0"
      >
        Delete
      </button>

      {deleteState.status === "error" && (
        <p role="alert" className="text-xs text-danger mt-1">
          {deleteState.message}
        </p>
      )}

      <ConfirmDialog
        dialogRef={dialogRef}
        title="Delete meet?"
        description={
          meet.swimCount > 0
            ? `"${meet.name}" and its ${meet.swimCount} recorded result${meet.swimCount === 1 ? "" : "s"} will be permanently deleted.`
            : `"${meet.name}" will be permanently deleted.`
        }
        formId={`delete-meet-${meet.id}`}
        confirmLabel="Delete"
        confirmDanger
        isPending={isDeleting}
        {...(deleteState.status === "error" && { errorMessage: deleteState.message })}
        onCancel={closeDialog}
      />
    </li>
  );
}

export default function CoachMeetsContent({ meets }: CoachMeetsContentProps) {
  // Newest first.
  const sorted = [...meets].sort((a, b) => b.startDate.localeCompare(a.startDate));

  return (
    <div className="flex flex-col flex-1">
      <main className="flex-1 px-page py-16">
        <div className="mx-auto max-w-content flex flex-col gap-8">
          <div className="flex flex-col gap-4 tablet:flex-row tablet:items-start tablet:justify-between">
            <h1
              className="text-heading font-heading font-semibold"
              style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
            >
              Meets
            </h1>
            <Link
              href="/coach/meets/new"
              className="inline-flex items-center justify-center px-5 min-h-[44px] font-bold text-sm rounded-button bg-button-primary-background text-button-primary-text"
            >
              Create meet
            </Link>
          </div>

          {sorted.length === 0 ? (
            <p className="text-sm text-text-secondary">
              No meets yet. Create one to start recording results.
            </p>
          ) : (
            <ul className="flex flex-col">
              {sorted.map((meet) => (
                <MeetRow key={meet.id} meet={meet} />
              ))}
            </ul>
          )}
        </div>
      </main>
    </div>
  );
}
