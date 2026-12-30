import { Suspense } from "react";
import type { ClaimLinkInfo, CoachSwimmerDetail } from "@swim-app/shared";

import Skeleton from "@/components/Skeleton";
import ProfileDetails, { type SwimmerFamily } from "./ProfileDetails";
import SwimmerHero from "./SwimmerHero";
import SwimmerTabList from "./SwimmerTabList";
import SwimmerTabPanel from "./SwimmerTabPanel";
import type { SkillFilter } from "./skills/skillViews";
import type { SwimmerTab } from "./swimmerTabs";

interface CoachSwimmerDetailContentProps {
  swimmer: CoachSwimmerDetail;
  // Null for swimmers that aren't linked to a family yet (ADR 038).
  family: SwimmerFamily | null;
  initialClaimLink: ClaimLinkInfo | null;
  activeTab: SwimmerTab;
  // What the Skills tab opens filtered to.
  skillFilter: SkillFilter;
  // ?added=1 right after the coach creates a swimmer.
  showAddedConfirmation: boolean;
  accessToken: string;
}

// The header and tabs render straight away. Only the open tab's data is
// fetched, inside a Suspense boundary keyed by tab.
export default function CoachSwimmerDetailContent({
  swimmer,
  family,
  initialClaimLink,
  activeTab,
  skillFilter,
  showAddedConfirmation,
  accessToken,
}: CoachSwimmerDetailContentProps) {
  return (
    <div className="flex flex-1 flex-col">
      <SwimmerHero swimmer={swimmer} />
      <main className="mx-auto flex w-full max-w-content flex-col gap-7 px-page pt-2 pb-16">
        {showAddedConfirmation && (
          <p
            role="status"
            data-testid="coach-swimmer-added-banner"
            className="rounded-card border border-border bg-surface-raised p-4 text-sm font-bold text-text"
          >
            {swimmer.firstName} {swimmer.lastName} added.
          </p>
        )}
        <div className="flex flex-col gap-2 desktop:flex-row desktop:items-center desktop:justify-between">
          <SwimmerTabList
            swimmerId={swimmer.id}
            swimmerFirstName={swimmer.firstName}
            activeTab={activeTab}
          />
          <ProfileDetails swimmer={swimmer} family={family} initialClaimLink={initialClaimLink} />
        </div>
        <div
          role="tabpanel"
          id="swimmer-tab-panel"
          aria-labelledby={`swimmer-tab-${activeTab}`}
          className="flex min-w-0 flex-col gap-7"
        >
          <Suspense key={activeTab} fallback={<TabSkeleton />}>
            <SwimmerTabPanel
              swimmer={swimmer}
              activeTab={activeTab}
              skillFilter={skillFilter}
              accessToken={accessToken}
            />
          </Suspense>
        </div>
      </main>
    </div>
  );
}

function TabSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-5">
      <Skeleton className="h-7 w-48" />
      <Skeleton className="h-56 rounded-card" />
      <Skeleton className="h-40 rounded-card" />
    </div>
  );
}
