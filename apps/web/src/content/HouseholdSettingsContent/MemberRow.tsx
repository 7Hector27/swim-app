"use client";

import { useActionState, useRef, useState, useTransition } from "react";

import type { HouseholdMember, HouseholdRole } from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import { changeMemberRoleAction, removeMemberAction } from "./actions";
import MemberMenu from "./MemberMenu";
import TransferOwnershipDialog from "./TransferOwnershipDialog";
import { initialsFor, ROLE_PILL } from "./helpers";

interface Props {
  member: HouseholdMember;
  isOwnerView: boolean;
  isSelf: boolean;
  householdName: string;
  paletteClass: string;
}

export default function MemberRow({
  member,
  isOwnerView,
  isSelf,
  householdName,
  paletteClass,
}: Props) {
  const profileId = member.profileId ?? "";
  const displayName = member.fullName ?? "Unknown member";
  const rolePill = ROLE_PILL[member.role];
  const initials = initialsFor(member.fullName);

  const removeFormId = `remove-member-${profileId}`;
  const removeDialogRef = useRef<HTMLDialogElement>(null);
  const transferDialogRef = useRef<HTMLDialogElement>(null);

  const boundRemove = removeMemberAction.bind(null, profileId);
  const [removeState, removeAction, isRemoving] = useActionState(boundRemove, { status: "idle" });

  const boundChangeRole = changeMemberRoleAction.bind(null, profileId);
  const [roleState, roleAction, isChangingRole] = useActionState(boundChangeRole, { status: "idle" });
  const [, startTransition] = useTransition();
  // The server response does not echo the submitted role, and `member.role`
  // stays on the pre-save value until the page revalidates — so capture
  // the role we just sent so the success toast reads the new label
  // instead of the old one.
  const [submittedRole, setSubmittedRole] = useState<HouseholdRole | null>(null);

  function handleRemoveCancel() {
    removeDialogRef.current?.close();
  }

  function handleTransferClose() {
    transferDialogRef.current?.close();
  }

  function handleSelectRole(nextRole: Exclude<HouseholdRole, "owner">) {
    if (nextRole === member.role) return;
    const formData = new FormData();
    formData.set("role", nextRole);
    setSubmittedRole(nextRole);
    startTransition(() => {
      roleAction(formData);
    });
  }

  function handleMakeOwner() {
    transferDialogRef.current?.showModal();
  }

  function handleRemove() {
    removeDialogRef.current?.showModal();
  }

  const showsMenu = isOwnerView && !isSelf && profileId && member.role !== "owner";

  return (
    <li className="flex items-center gap-3 py-3.5 border-t border-border first:border-t-0">
      <form id={removeFormId} action={removeAction} className="hidden" />

      <span
        aria-hidden="true"
        className={`flex-none w-10 h-10 rounded-xl flex items-center justify-center font-heading text-base leading-none ${paletteClass}`}
      >
        {initials}
      </span>

      <div className="flex-1 min-w-0">
        <div className="text-[15px] font-bold text-heading truncate">
          {displayName}
          {isSelf && <span className="font-medium text-text-secondary"> {"\u00B7"} You</span>}
        </div>
        <div className="mt-0.5">
          <span
            className={`inline-block px-2.5 py-[3px] rounded-button text-xs font-extrabold ${rolePill.className}`}
          >
            {rolePill.label}
          </span>
        </div>

        {(roleState.status === "success" || isChangingRole) && (
          <p role="status" aria-live="polite" className="mt-1 text-xs text-success">
            {isChangingRole
              ? "Saving\u2026"
              : `Role saved. ${displayName} is now ${ROLE_PILL[submittedRole ?? member.role].label.toLowerCase()}.`}
          </p>
        )}
        {roleState.status === "error" && (
          <p role="alert" aria-live="polite" className="mt-1 text-xs text-danger">
            {roleState.message}
          </p>
        )}
        {removeState.status === "error" && (
          <p role="alert" aria-live="polite" className="mt-1 text-xs text-danger">
            {removeState.message}
          </p>
        )}
      </div>

      {showsMenu && (
        <MemberMenu
          memberName={displayName}
          currentRole={member.role as Exclude<HouseholdRole, "owner">}
          onSelectRole={handleSelectRole}
          onMakeOwner={handleMakeOwner}
          onRemove={handleRemove}
        />
      )}

      {isOwnerView && !isSelf && profileId && (
        <>
          <ConfirmDialog
            dialogRef={removeDialogRef}
            title={`Remove ${displayName}?`}
            description={`Remove ${displayName} from the ${householdName} household? They\u2019ll be placed in a new household of their own.`}
            formId={removeFormId}
            confirmLabel="Remove"
            confirmDanger
            isPending={isRemoving}
            {...(removeState.status === "error" && { errorMessage: removeState.message })}
            onCancel={handleRemoveCancel}
          />
          <TransferOwnershipDialog
            profileId={profileId}
            memberName={displayName}
            dialogRef={transferDialogRef}
            onClose={handleTransferClose}
          />
        </>
      )}
    </li>
  );
}
