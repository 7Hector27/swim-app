"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import type {
  ParentGolfScoreTrendsResponse,
  ParentScoreHistoryResponse,
  ParentSkillCategoryWithSkills,
  ParentSwimmer,
  ParentSwimmerProgressResponse,
  ParentSwimmerSummarySkillsRated,
  TimesViewResponse,
} from "@swim-app/shared";

import SwimmerHeader from "./SwimmerHeader";
import TabList, { type SwimmerTab } from "./TabList";
import OverviewPanel from "./panels/OverviewPanel";
import SkillsPanel from "./panels/SkillsPanel";
import StartsPanel from "./panels/StartsPanel";
import TimesPanel from "./panels/TimesPanel";

// "Secondary section" result shape used for data sources that are nice to
// have but can fail without blocking the whole page. Matches the
// SectionResult pattern the current SwimmerProfileContent uses.
export type SectionResult<T> = { ok: true; data: T } | { ok: false };

export interface SwimmerPageContentProps {
  swimmer: ParentSwimmer;
  // All other household swimmers, in the same order fetchSwimmers returns.
  // Passed as a flat list so the switcher can render them beside the
  // current swimmer. Empty when the household has only this one.
  siblings: ParentSwimmer[];
  // Zero-indexed position in the household roster (current + siblings
  // combined, source order). Drives the shared avatar palette.
  colorIndex: number;
  age: number;
  clubName: string | null;
  canEdit: boolean;
  lastLessonLabel: string | null;
  progress: ParentSwimmerProgressResponse;
  scoreHistory: SectionResult<ParentScoreHistoryResponse>;
  categories: SectionResult<ParentSkillCategoryWithSkills[]>;
  golfScore: SectionResult<ParentGolfScoreTrendsResponse>;
  timesView: SectionResult<TimesViewResponse>;
  // "Thu, Jan 28", or null with nothing booked.
  nextLessonLabel: string | null;
  // Null when the lessons couldn't load.
  hasHadLesson: boolean | null;
  skillsRated: ParentSwimmerSummarySkillsRated | null;
}

const VALID_TABS = new Set<SwimmerTab>(["overview", "skills", "starts", "times"]);

function parseTab(raw: string | null): SwimmerTab {
  if (raw && VALID_TABS.has(raw as SwimmerTab)) return raw as SwimmerTab;
  return "overview";
}

// Orchestrator. Reads `?tab=` from the URL on every render so back/forward
// and deep links work; mounts exactly one panel at a time so each tab's
// entry animations (fire-once) run on tab enter, not on re-render. A
// refresh counter + `key` on the panel wrapper also forces a remount when
// the same tab is re-clicked (rare, but keeps the animation contract).
export default function SwimmerPageContent(props: SwimmerPageContentProps) {
  const params = useSearchParams();
  const activeTab = parseTab(params?.get("tab") ?? null);

  // Panel re-mount counter. Bumps on every tab change so React fully
  // unmounts the previous panel instead of reconciling; that triggers the
  // CSS `.rise` / `.count` / `.grow` / etc. entry animations once per
  // entry, matching the motion spec.
  const lastTabRef = useRef<SwimmerTab>(activeTab);
  const [enterCount, setEnterCount] = useState(0);
  useEffect(() => {
    if (lastTabRef.current !== activeTab) {
      lastTabRef.current = activeTab;
      setEnterCount((count) => count + 1);
    }
  }, [activeTab]);

  const panelKey = `${activeTab}-${enterCount}`;

  return (
    <div className="flex flex-col flex-1 relative">
      <a
        href={`#swimmer-panel-${activeTab}`}
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 bg-surface-raised text-text px-3 py-2 rounded-card font-bold z-[60]"
      >
        Skip to {props.swimmer.firstName}&rsquo;s progress
      </a>

      <SwimmerHeader
        swimmer={props.swimmer}
        siblings={props.siblings}
        activeTab={activeTab}
        colorIndex={props.colorIndex}
        age={props.age}
        clubName={props.clubName}
        canEdit={props.canEdit}
        lastLessonLabel={props.lastLessonLabel}
      />

      <main
        id="main"
        className="mx-auto max-w-content w-full px-page flex flex-col gap-7 pt-6 pb-24 tablet:pb-16"
      >
        <TabList active={activeTab} swimmerFirstName={props.swimmer.firstName} />

        <div
          key={panelKey}
          role="tabpanel"
          id={`swimmer-panel-${activeTab}`}
          aria-labelledby={`swimmer-tab-${activeTab}`}
          tabIndex={0}
          className="flex flex-col gap-7 rounded-card focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
        >
          {activeTab === "overview" && (
            <OverviewPanel
              swimmer={props.swimmer}
              progress={props.progress}
              scoreHistory={props.scoreHistory}
              skillsRated={props.skillsRated}
              canBook={props.canEdit}
              nextLessonLabel={props.nextLessonLabel}
              hasHadLesson={props.hasHadLesson}
            />
          )}
          {activeTab === "skills" && (
            <SkillsPanel
              swimmer={props.swimmer}
              progress={props.progress}
              scoreHistory={props.scoreHistory}
              categories={props.categories}
              timesView={props.timesView}
              skillsRated={props.skillsRated}
            />
          )}
          {activeTab === "starts" && (
            <StartsPanel swimmer={props.swimmer} progress={props.progress} />
          )}
          {activeTab === "times" && (
            <TimesPanel
              swimmer={props.swimmer}
              timesView={props.timesView}
              golfScore={props.golfScore}
            />
          )}
        </div>
      </main>
    </div>
  );
}
