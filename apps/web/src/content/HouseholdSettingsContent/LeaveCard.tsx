"use client";

import { useActionState, useRef } from "react";

import type { HouseholdRole } from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import { leaveHouseholdAction } from "./actions";

interface Props {
  myRole: HouseholdRole;
  householdName: string;
  isOnlyMember: boolean;
}

export default function LeaveCard({ myRole, householdName, isOnlyMember }: Props) {
  const isOwner = myRole === "owner";
  const leaveDialogRef = useRef<HTMLDialogElement>(null);
  const leaveFormId = "leave-household";

  const [leaveState, leaveAction, isLeaving] = useActionState(leaveHouseholdAction, { status: "idle" });

  function handleLeaveClick() {
    leaveDialogRef.current?.showModal();
  }

  function handleLeaveCancel() {
    leaveDialogRef.current?.close();
  }

  if (isOwner && isOnlyMember) {
    return (
      <p className="text-sm text-text-secondary leading-relaxed">
        You{"\u2019"}re the only member. To leave, invite someone first, then make them the owner.
      </p>
    );
  }

  if (isOwner) {
    return (
      <p className="text-sm text-text-secondary leading-relaxed">
        You{"\u2019"}re the owner. To leave, make someone else the owner first from the {"\u22EE"}
        {" "}menu next to their name.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <form id={leaveFormId} action={leaveAction} className="hidden" />

      <p className="text-sm text-text-secondary leading-relaxed">
        You{"\u2019"}ll stop seeing these swimmers and get a household of your own.
      </p>

      <div>
        <button
          type="button"
          onClick={handleLeaveClick}
          className="inline-flex items-center justify-center rounded-button border-[1.5px] border-danger text-danger font-bold text-sm px-5 h-11 transition-opacity hover:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised"
        >
          Leave household
        </button>
      </div>

      {leaveState.status === "error" && (
        <p role="alert" aria-live="polite" className="text-sm text-danger">
          {leaveState.message}
        </p>
      )}

      <ConfirmDialog
        dialogRef={leaveDialogRef}
        title="Leave household?"
        description={`Leave ${householdName}? You\u2019ll be placed in a new household of your own.`}
        formId={leaveFormId}
        confirmLabel="Leave"
        confirmDanger
        isPending={isLeaving}
        {...(leaveState.status === "error" && { errorMessage: leaveState.message })}
        onCancel={handleLeaveCancel}
      />
    </div>
  );
}
