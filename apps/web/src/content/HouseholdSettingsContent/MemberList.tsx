"use client";

import { useEffect, useRef, useState } from "react";

import type { HouseholdMember, HouseholdRole } from "@swim-app/shared";

import { paletteFor } from "@/lib/avatarPalette";

import MemberRow from "./MemberRow";
import RolesDisclosure from "./RolesDisclosure";

interface Props {
  members: HouseholdMember[];
  householdName: string;
  myRole: HouseholdRole;
}

function membersHint(isOwner: boolean, memberCount: number): string {
  if (!isOwner) return "Only the owner can change roles.";
  if (memberCount === 1) return "Invite someone below to share this household.";
  return "Tap \u22EE to change someone\u2019s role or remove them.";
}

export default function MemberList({ members, householdName, myRole }: Props) {
  const isOwner = myRole === "owner";

  const noticeRef = useRef<HTMLParagraphElement>(null);
  const previousMembersRef = useRef(members);
  const [removedName, setRemovedName] = useState<string | null>(null);

  // A removed member's row takes its focused menu button with it, so say what
  // happened and move focus to that message.
  useEffect(() => {
    const removed = previousMembersRef.current.find(
      (previous) =>
        previous.profileId !== undefined &&
        !members.some((member) => member.profileId === previous.profileId),
    );
    previousMembersRef.current = members;
    if (removed && isOwner) setRemovedName(removed.fullName ?? "The member");
  }, [members, isOwner]);

  useEffect(() => {
    if (removedName !== null) noticeRef.current?.focus();
  }, [removedName]);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-text-secondary leading-normal">
        Everyone sees your swimmers. Owners and managers can also book lessons and add swimmers.
        Viewers can only look.
      </p>

      <RolesDisclosure />

      <ul className="list-none mt-2 -mb-1">
        {members.map((member, index) => {
          const palette = paletteFor(index);
          return (
            <MemberRow
              key={member.profileId ?? member.fullName ?? member.joinedAt}
              member={member}
              isOwnerView={isOwner}
              isSelf={member.isYou}
              householdName={householdName}
              paletteClass={`${palette.light} ${palette.dark}`}
            />
          );
        })}
      </ul>

      {removedName !== null && (
        <p ref={noticeRef} tabIndex={-1} role="status" className="text-sm text-success outline-none">
          {removedName} was removed.
        </p>
      )}

      <p className="text-[13px] text-text-secondary leading-normal">
        {membersHint(isOwner, members.length)}
      </p>
    </div>
  );
}
