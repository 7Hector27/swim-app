"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import type { ReactNode } from "react";
import type { ClaimLinkInfo, CoachSwimmerDetail, League } from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import SideSheet from "@/components/SideSheet";
import ToggleSwitch from "@/components/ToggleSwitch";
import { formatDollars } from "@/lib/formatDollars";
import { hideSwimmer } from "./actions";
import { formatMonthYear } from "./helpers";
import SwimmerIcon from "./SwimmerIcon";
import NotLinkedCard from "./NotLinkedCard";

export interface SwimmerFamily {
  householdId: string;
  householdName: string;
  ownerFullName: string | null;
  // Null when the family summary couldn't load. The card then leaves the
  // numbers out instead of showing a wrong balance.
  summary: { balanceCents: number; activeSwimmerCount: number } | null;
}

interface ProfileDetailsProps {
  swimmer: CoachSwimmerDetail;
  family: SwimmerFamily | null;
  initialClaimLink: ClaimLinkInfo | null;
}

const LOW_BALANCE_CENTS = 6_000;

const LEAGUE_LABELS: Record<League, string> = {
  club: "Club",
  summer_league: "Summer League",
};

export default function ProfileDetails({ swimmer, family, initialClaimLink }: ProfileDetailsProps) {
  const [isOpen, setIsOpen] = useState(false);
  const clubNames = swimmer.clubs
    .map((club) => club.otherClubName ?? club.clubName)
    .filter((name): name is string => name !== null);
  const { completedCount, firstLessonAt } = swimmer.lessonStats;
  const pool = swimmer.homePool;

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="inline-flex min-h-11 flex-none items-center gap-2 self-start text-sm font-bold text-link hover:text-link-hover"
      >
        <SwimmerIcon name="person" />
        Profile details
      </button>

      <SideSheet
        open={isOpen}
        onClose={() => setIsOpen(false)}
        title="Profile details"
        subtitle={`${swimmer.firstName} ${swimmer.lastName}`}
        data-testid="profile-details"
      >
        <div className="flex flex-col divide-y divide-border">
          <DetailsSection title="Family">
            {family === null ? (
              <NotLinkedCard
                swimmerId={swimmer.id}
                swimmerFirstName={swimmer.firstName}
                initialClaimLink={initialClaimLink}
              />
            ) : (
              <FamilyCard family={family} />
            )}
            {swimmer.members.some((member) => member.phone !== null) && (
              <dl className="flex flex-col">
                {swimmer.members.map(
                  (member) =>
                    member.phone !== null && (
                      <DetailRow
                        key={`${member.fullName ?? ""}-${member.phone}`}
                        label={member.fullName ?? "Phone"}
                      >
                        <a
                          href={`tel:${member.phone}`}
                          className="inline-flex min-h-11 items-center text-link tabular-nums"
                        >
                          {member.phone}
                        </a>
                      </DetailRow>
                    ),
                )}
              </dl>
            )}
          </DetailsSection>

          <DetailsSection title="Swimmer">
            <dl className="flex flex-col gap-2.5">
              <DetailRow label="Age">{swimmer.age}</DetailRow>
              <DetailRow label="Club">
                {clubNames.length > 0 ? clubNames.join(", ") : "None"}
              </DetailRow>
              {swimmer.currentLeagues.length > 0 && (
                <DetailRow label="Leagues">
                  {swimmer.currentLeagues.map((league) => LEAGUE_LABELS[league]).join(", ")}
                </DetailRow>
              )}
              {firstLessonAt !== null && (
                <DetailRow label="Swimming with you since">
                  {formatMonthYear(firstLessonAt)}
                </DetailRow>
              )}
              <DetailRow label="Lessons">
                {completedCount === 0 ? "None yet" : `${completedCount} so far`}
              </DetailRow>
              {pool !== null && (
                <DetailRow label="Home pool">
                  {pool.address}, {pool.city}
                </DetailRow>
              )}
            </dl>
          </DetailsSection>

          <DetailsSection title="Visibility">
            <VisibilityToggle swimmer={swimmer} />
          </DetailsSection>

          {family === null && (
            <DetailsSection title="More">
              <Link
                href={`/coach/swimmers/${swimmer.id}/merge`}
                className="flex min-h-11 items-center gap-2.5 text-sm font-bold text-text no-underline"
              >
                <SwimmerIcon name="merge" />
                <span className="flex-1">Merge with another swimmer</span>
                <SwimmerIcon name="chevronRight" />
              </Link>
            </DetailsSection>
          )}
        </div>
      </SideSheet>
    </>
  );
}

function DetailsSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 py-5 first:pt-0 last:pb-0">
      <h3 className="font-body text-xs font-bold tracking-wider text-text-secondary uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <dt className="text-text-secondary">{label}</dt>
      <dd className="text-right font-bold text-text">{children}</dd>
    </div>
  );
}

function FamilyCard({ family }: { family: SwimmerFamily }) {
  const { summary } = family;
  const swimmerCount =
    summary === null
      ? null
      : `${summary.activeSwimmerCount} ${summary.activeSwimmerCount === 1 ? "swimmer" : "swimmers"}`;
  const subline = [family.ownerFullName, swimmerCount].filter((part) => part !== null).join(" · ");
  const isLow = summary !== null && summary.balanceCents < LOW_BALANCE_CENTS;

  return (
    <div
      data-testid="coach-swimmer-family-balance"
      className="flex flex-col gap-3 rounded-card border border-border bg-surface-soft p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-bold text-heading">{family.householdName}</p>
          {subline !== "" && <p className="mt-0.5 text-sm text-text-secondary">{subline}</p>}
        </div>
        <div className="flex-none text-right">
          <p className="text-xs text-text-secondary">Balance</p>
          <p className="text-lg font-bold text-heading tabular-nums">
            {summary === null ? "Couldn't load" : formatDollars(summary.balanceCents)}
          </p>
          {isLow && <p className="text-xs font-bold text-danger">Low</p>}
        </div>
      </div>
      <Link
        href={`/coach/families/${family.householdId}`}
        className="flex h-11 items-center justify-center gap-2 rounded-button border border-border text-sm font-bold text-text no-underline transition-transform duration-150 active:scale-[0.97]"
      >
        Open family
        <SwimmerIcon name="chevronRight" />
      </Link>
    </div>
  );
}

// A coach can hide a swimmer but only the family can make them public again
// (docs/accounts.md), so the switch locks once it is on.
function VisibilityToggle({ swimmer }: { swimmer: CoachSwimmerDetail }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [isPending, startTransition] = useTransition();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isHidden = !swimmer.isPublic;

  function hide() {
    setErrorMessage(null);
    startTransition(async () => {
      const result = await hideSwimmer(swimmer.id);
      if (result.status === "error") {
        setErrorMessage(result.message);
        return;
      }
      dialogRef.current?.close();
    });
  }

  return (
    <>
      <ToggleSwitch
        checked={isHidden}
        disabled={isHidden}
        onChange={() => dialogRef.current?.showModal()}
        label="Hide from public"
        description={
          isHidden
            ? "Only the family can turn this back on."
            : `Keeps ${swimmer.firstName} off public results and meet pages.`
        }
      />
      <ConfirmDialog
        dialogRef={dialogRef}
        title={`Hide ${swimmer.firstName} from public?`}
        description={`${swimmer.firstName} comes off public results and meet pages. Only the family can turn this back on.`}
        confirmLabel="Hide"
        confirmPendingLabel="Hiding…"
        onConfirm={hide}
        isPending={isPending}
        {...(errorMessage !== null && { errorMessage })}
        onCancel={() => dialogRef.current?.close()}
      />
    </>
  );
}
