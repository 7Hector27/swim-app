"use client";

import type { HouseholdMember, HouseholdRole } from "@swim-app/shared";

import { paletteFor } from "@/lib/avatarPalette";

import MemberRow from "./MemberRow";
import RolesDisclosure from "./RolesDisclosure";

interface Props {
  members: HouseholdMember[];
  householdName: string;
  myRole: HouseholdRole;
}

export default function MemberList({ members, householdName, myRole }: Props) {
  const isOwner = myRole === "owner";

  const ownerMember = members.find((member) => member.role === "owner");
  const currentProfileId = ownerMember?.profileId ?? "";

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-text-secondary leading-normal">
        Everyone sees your swimmers. Owners and managers can also book lessons and add swimmers.
        Viewers can only look.
      </p>

      <RolesDisclosure />

      <ul className="list-none mt-2 -mb-1">
        {members.map((member, index) => {
          const isSelf = isOwner
            ? member.role === "owner"
            : member.profileId === currentProfileId;
          const palette = paletteFor(index);
          return (
            <MemberRow
              key={member.profileId ?? member.fullName ?? member.joinedAt}
              member={member}
              isOwnerView={isOwner}
              isSelf={isSelf}
              householdName={householdName}
              paletteClass={`${palette.light} ${palette.dark}`}
            />
          );
        })}
      </ul>

      <p className="text-[13px] text-text-secondary leading-normal">
        {isOwner
          ? "Tap \u22EE to change someone\u2019s role or remove them."
          : "Only the owner can change roles."}
      </p>
    </div>
  );
}
