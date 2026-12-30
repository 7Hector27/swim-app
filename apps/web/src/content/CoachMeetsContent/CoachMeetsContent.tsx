"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type {
  CoachLeaderboardBoardsResponse,
  Course,
  MeetListItem,
  Sex,
} from "@swim-app/shared";

import CoachPageHeader from "@/components/CoachPageHeader";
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
  meets: MeetListItem[];
  todayIso: string;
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
  leaderboards: CoachLeaderboardBoardsResponse | null;
}

export default function CoachMeetsContent({
  meets,
  todayIso,
  times,
  cuts,
  leaderboards,
}: CoachMeetsContentProps) {
  const searchParams = useSearchParams();
  const activeTab = readTab(searchParams?.get("tab") ?? null);

  return (
    <main id="main-content" className="flex-1 pb-tab-safe">
      <CoachPageHeader
        title="Meets"
        meta="Meets, times, cuts and leaderboards."
        rightSlot={
          <Link
            href="/coach/meets/new"
            className="inline-flex min-h-12 items-center justify-center gap-2.5 rounded-button bg-accent-on-section px-6 font-bold text-medal-ink transition-transform duration-150 active:scale-[0.97]"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path d="M6 1v10M1 6h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            Create meet
          </Link>
        }
      />
      <div className="mx-auto flex max-w-content flex-col gap-5 px-page pt-4 pb-16 tablet:gap-6 tablet:pb-24">
        <Tabs
          tabs={TABS}
          active={activeTab}
          defaultKey="meets"
          ariaLabel="Meets sections"
          variant="pill"
        >
          {(tab) => {
            if (tab === "meets") return <MeetsPanel meets={meets} todayIso={todayIso} />;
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
            return <LeaderboardsPanel data={leaderboards} />;
          }}
        </Tabs>
      </div>
    </main>
  );
}
