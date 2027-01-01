import type { HouseholdResponse, PendingInvite } from "@swim-app/shared";

import HouseholdHero from "./HouseholdHero";
import InvitePanel from "./InvitePanel";
import LeaveCard from "./LeaveCard";
import MemberList from "./MemberList";
import RenameForm from "./RenameForm";

interface Props {
  household: HouseholdResponse;
  pendingInvite: PendingInvite | null;
  accessToken: string;
  nowIso: string;
}

export default function HouseholdSettingsContent({ household, pendingInvite, nowIso }: Props) {
  const isOwner = household.myRole === "owner";
  const memberCount = household.members.length;
  const swimmerCount = household.swimmerIds.length;

  return (
    <div className="flex flex-col flex-1 bg-background">
      <HouseholdHero
        householdName={household.name}
        memberCount={memberCount}
        swimmerCount={swimmerCount}
      />

      <main
        id="main-content"
        className="mx-auto w-full max-w-[720px] px-page pt-4 pb-24 flex flex-col gap-5"
      >
        <Card>
          <CardHeader title="Household name" />
          <RenameForm name={household.name} isOwner={isOwner} />
        </Card>

        <Card>
          <CardHeader title="Members" />
          <MemberList
            members={household.members}
            householdName={household.name}
            myRole={household.myRole}
          />
        </Card>

        {isOwner && (
          <Card>
            <CardHeader
              title="Invite someone"
              description="Text this link to another parent or guardian. It works once, expires in 72 hours, and they join as a viewer."
            />
            <InvitePanel pendingInvite={pendingInvite} nowIso={nowIso} />
          </Card>
        )}

        <Card>
          <CardHeader title="Leave household" />
          <LeaveCard
            myRole={household.myRole}
            householdName={household.name}
            isOnlyMember={memberCount === 1}
          />
        </Card>
      </main>
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <section className="bg-surface-raised border border-border rounded-card p-6 flex flex-col gap-[18px]">
      {children}
    </section>
  );
}

function CardHeader({ title, description }: { title: string; description?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <h2 className="m-0 font-heading text-[22px] leading-tight text-heading">{title}</h2>
      {description && (
        <p className="text-sm text-text-secondary leading-normal">{description}</p>
      )}
    </div>
  );
}
