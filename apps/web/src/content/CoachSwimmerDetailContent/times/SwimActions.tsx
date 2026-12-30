"use client";

import { useActionState, useRef, useState } from "react";
import { formatSwimTime, parseSwimTime, type MeetSwimResponse } from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import TimeInput from "@/components/TimeInput";
import { eventName } from "@/lib/swimLabels";
import { deleteSwimForSwimmer, editSwimForSwimmer } from "../actions";
import type { DeleteSwimState, EditSwimState } from "../actions";
import { formatDayMonth } from "../helpers";

interface SwimActionsProps {
  swim: MeetSwimResponse;
  swimmerId: string;
}

// Edit and Delete for one recorded swim.
export default function SwimActions({ swim, swimmerId }: SwimActionsProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(false);
  // Kept in state so an error from the server never wipes what was typed.
  const [editTime, setEditTime] = useState<number | null>(() => parseSwimTime(swim.timeString));
  const [editSwumOn, setEditSwumOn] = useState(swim.swumOn);
  const [deleteState, deleteAction, isDeleting] = useActionState<DeleteSwimState, FormData>(
    deleteSwimForSwimmer.bind(null, swimmerId, swim.id),
    { status: "idle" },
  );
  const [editState, editAction, isSaving] = useActionState<EditSwimState, FormData>(
    async (previous, formData) => {
      const next = await editSwimForSwimmer(swimmerId, swim.id, previous, formData);
      if (next.status === "success") setEditing(false);
      return next;
    },
    { status: "idle" },
  );

  if (editing) {
    return (
      <form action={editAction} className="flex w-full flex-col gap-2 py-2">
        <input
          type="hidden"
          name="timeString"
          value={editTime === null ? "" : formatSwimTime(editTime)}
        />
        <input type="hidden" name="swumOn" value={editSwumOn} />
        <div className="flex flex-wrap items-end gap-2">
          <TimeInput value={editTime} onChange={setEditTime} />
          <label className="flex flex-col gap-1 text-xs font-bold text-text-secondary">
            Date
            <input
              type="date"
              value={editSwumOn}
              onChange={(event) => setEditSwumOn(event.target.value)}
              className="h-11 rounded-lg border border-border bg-background px-3 text-base font-normal text-text"
            />
          </label>
        </div>
        {editState.status === "error" && (
          <p role="alert" className="text-xs text-danger">
            {editState.message}
          </p>
        )}
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={isSaving}
            className="min-h-11 rounded-full bg-button-primary-background px-5 text-sm font-bold text-button-primary-text transition-transform duration-150 active:scale-[0.97] disabled:opacity-60"
          >
            {isSaving ? "Saving…" : "Save"}
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="min-h-11 rounded-full border border-border px-5 text-sm font-bold text-text"
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="min-h-11 text-sm font-bold text-accent"
      >
        Edit
      </button>
      <button
        type="button"
        onClick={() => dialogRef.current?.showModal()}
        className="min-h-11 text-sm font-bold text-danger"
      >
        Delete
      </button>
      <form id={`delete-swim-${swim.id}`} action={deleteAction} className="hidden" />
      <ConfirmDialog
        dialogRef={dialogRef}
        title="Delete this swim?"
        description={`${eventName(swim)} · ${swim.timeString} on ${formatDayMonth(swim.swumOn)} will be permanently removed.`}
        formId={`delete-swim-${swim.id}`}
        confirmLabel="Delete"
        confirmDanger
        isPending={isDeleting}
        {...(deleteState.status === "error" && { errorMessage: deleteState.message })}
        onCancel={() => dialogRef.current?.close()}
      />
    </>
  );
}
