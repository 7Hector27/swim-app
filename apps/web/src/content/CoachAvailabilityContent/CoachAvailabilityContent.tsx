"use client";

import { useSearchParams } from "next/navigation";
import type {
  AvailabilityConfig,
  AvailabilityOverride,
  AvailabilityPreviewResponse,
  BlockedTime,
  LessonLocation,
  PoolClosure,
  PoolClosureYearly,
  SeasonWithIsCurrent,
} from "@swim-app/shared";

import Tabs, { type TabDef } from "@/components/Tabs";

import HoursTab from "./HoursTab";
import PoolsTab from "./PoolsTab";

interface Props {
  initialSeasons: SeasonWithIsCurrent[];
  initialOverrides: AvailabilityOverride[];
  initialBlockedTimes: BlockedTime[];
  initialPreview: AvailabilityPreviewResponse;
  initialWeekStart: string;
  initialConfig: AvailabilityConfig;
  initialLocations?: LessonLocation[];
  initialPoolClosures?: PoolClosure[];
  initialYearlyClosures?: PoolClosureYearly[];
  today: string;
}

type TabKey = "hours" | "pools";

const TABS: readonly TabDef<TabKey>[] = [
  { key: "hours", label: "Hours" },
  { key: "pools", label: "Pools" },
] as const;

function readTab(raw: string | null): TabKey {
  return raw === "pools" ? "pools" : "hours";
}

export default function CoachAvailabilityContent({
  initialSeasons,
  initialOverrides,
  initialBlockedTimes,
  initialPreview,
  initialWeekStart,
  initialConfig,
  initialLocations = [],
  initialPoolClosures = [],
  initialYearlyClosures = [],
  today,
}: Props) {
  const searchParams = useSearchParams();
  const activeTab = readTab(searchParams?.get("tab") ?? null);

  return (
    <main id="main-content" className="flex-1 pb-tab-safe">
      <div className="mx-auto max-w-content px-page pt-8 pb-16 tablet:pt-12 tablet:pb-24 flex flex-col gap-6 tablet:gap-8">
        <header>
          <h1 className="text-3xl tablet:text-4xl text-heading">Availability</h1>
          <p className="mt-2 text-sm text-text-secondary">
            When and where you teach.
          </p>
        </header>

        <Tabs
          tabs={TABS}
          active={activeTab}
          defaultKey="hours"
          ariaLabel="Availability sections"
        >
          {(tab) =>
            tab === "hours" ? (
              <HoursTab
                initialSeasons={initialSeasons}
                initialOverrides={initialOverrides}
                initialBlockedTimes={initialBlockedTimes}
                initialPreview={initialPreview}
                initialWeekStart={initialWeekStart}
                initialConfig={initialConfig}
                today={today}
              />
            ) : (
              <PoolsTab
                initialLocations={initialLocations}
                initialPoolClosures={initialPoolClosures}
                initialYearlyClosures={initialYearlyClosures}
                today={today}
                initialMaxFamilyPoolDriveMinutes={initialConfig.maxFamilyPoolDriveMinutes}
                initialDriveTimeBufferMinutes={initialConfig.driveTimeBufferMinutes}
              />
            )
          }
        </Tabs>
      </div>
    </main>
  );
}
