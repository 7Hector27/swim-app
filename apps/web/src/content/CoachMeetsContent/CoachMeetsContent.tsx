"use client";

import { useSearchParams } from "next/navigation";
import type {
  Course,
  LeaderboardSummary,
  MeetResponse,
  Sex,
} from "@swim-app/shared";

import Tabs, { type TabDef } from "@/components/Tabs";
import type { FetchCoachTimesBoardResult } from "@/lib/api/coachTimesBoard";
import type {
  FetchCoachStandardsGridResult,
  FetchCoachStandardsSetsResult,
} from "@/lib/api/coachStandards";

import CutsPanel from "./CutsPanel";
import LeaderboardsPanel from "./LeaderboardsPanel";
import MeetsPanel from "./MeetsPanel";
import TimesPanel from "./TimesPanel";

type TabKey = "meets" | "times" | "cuts" | "leaderboards";

const TABS: readonly TabDef<TabKey>[] = [
  { key: "meets", label: "Meets" },
  { key: "times", label: "Times" },
  { key: "cuts", label: "Cuts" },
  { key: "leaderboards", label: "Leaderboards" },
] as const;

function readTab(raw: string | null): TabKey {
  if (raw === "times" || raw === "cuts" || raw === "leaderboards") return raw;
  return "meets";
}

interface CoachMeetsContentProps {
  meets: MeetResponse[];
  times: {
    result: FetchCoachTimesBoardResult;
  };
  cuts: {
    setsResult: FetchCoachStandardsSetsResult;
    gridResult: FetchCoachStandardsGridResult | null;
    activeSetId: string | null;
    activeCourse: Course;
    activeAgeGroupId: string | null;
    activeSex: Sex;
  };
  leaderboards: {
    summary: LeaderboardSummary | null;
  };
}

export default function CoachMeetsContent({
  meets,
  times,
  cuts,
  leaderboards,
}: CoachMeetsContentProps) {
  const searchParams = useSearchParams();
  const activeTab = readTab(searchParams?.get("tab") ?? null);

  return (
    <main id="main-content" className="flex-1 pb-tab-safe">
      <div className="mx-auto max-w-content px-page pt-8 pb-16 tablet:pt-12 tablet:pb-24 flex flex-col gap-6 tablet:gap-8">
        <header>
          <h1
            className="text-heading font-heading font-semibold text-3xl tablet:text-4xl"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            Meets
          </h1>
          <p className="mt-2 text-sm text-text-secondary">
            Meets, times, cuts and leaderboards.
          </p>
        </header>

        <Tabs
          tabs={TABS}
          active={activeTab}
          defaultKey="meets"
          ariaLabel="Meets sections"
        >
          {(tab) => {
            if (tab === "meets") return <MeetsPanel meets={meets} />;
            if (tab === "times") return <TimesPanel result={times.result} />;
            if (tab === "cuts") {
              return (
                <CutsPanel
                  setsResult={cuts.setsResult}
                  gridResult={cuts.gridResult}
                  activeSetId={cuts.activeSetId}
                  activeCourse={cuts.activeCourse}
                  activeAgeGroupId={cuts.activeAgeGroupId}
                  activeSex={cuts.activeSex}
                />
              );
            }
            return <LeaderboardsPanel summary={leaderboards.summary} />;
          }}
        </Tabs>
      </div>
    </main>
  );
}
