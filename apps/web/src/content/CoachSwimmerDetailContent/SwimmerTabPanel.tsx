import type { CoachSwimmerDetail } from "@swim-app/shared";

import InlineError from "@/components/InlineError";
import SwimmerProgressContent from "@/content/SwimmerProgressContent";
import { fetchSwimmerTimeline } from "@/lib/api/coachSwimmers";
import { fetchSwimmerDrafts } from "@/lib/api/drafts";
import {
  fetchGolfScoreTrends,
  fetchScoreHistory,
  fetchSkillCategories,
  fetchSwimmerEvaluations,
  fetchSwimmerProgress,
} from "@/lib/api/evaluations";
import { fetchSkillInsights } from "@/lib/api/skillInsights";
import { fetchMeets, fetchSwimmerMeetSwims, fetchSwimmerTimesView } from "@/lib/api/meets";
import type { SwimmerTab } from "./swimmerTabs";
import EvaluationsTab from "./tabs/EvaluationsTab";
import NotesTab from "./tabs/NotesTab";
import OverviewTab from "./tabs/OverviewTab";
import TimesTab from "./tabs/TimesTab";

interface SwimmerTabPanelProps {
  swimmer: CoachSwimmerDetail;
  activeTab: SwimmerTab;
  startAdding: boolean;
  accessToken: string;
}

interface TabLoaderProps {
  swimmer: CoachSwimmerDetail;
  accessToken: string;
}

// Runs on the server and loads only what the open tab needs.
export default function SwimmerTabPanel({
  swimmer,
  activeTab,
  startAdding,
  accessToken,
}: SwimmerTabPanelProps) {
  const loaderProps = { swimmer, accessToken };
  switch (activeTab) {
    case "skills":
      return <SkillsLoader {...loaderProps} />;
    case "times":
      return <TimesLoader {...loaderProps} startAdding={startAdding} />;
    case "evaluations":
      return <EvaluationsLoader {...loaderProps} />;
    case "notes":
      return <NotesLoader {...loaderProps} />;
    case "overview":
      return <OverviewLoader {...loaderProps} />;
    case "achievements":
      return <p className="text-sm text-text-secondary">Coming in the next step.</p>;
  }
}

async function OverviewLoader({ swimmer, accessToken }: TabLoaderProps) {
  const insights = await fetchSkillInsights(swimmer.id, accessToken);
  if (!insights.ok) return <InlineError message="Couldn't load the overview." reloadOnRetry />;
  return <OverviewTab swimmer={swimmer} insights={insights.data} />;
}

async function SkillsLoader({ swimmer, accessToken }: TabLoaderProps) {
  const [progress, categories, scoreHistory, golfScore, timesView] = await Promise.all([
    fetchSwimmerProgress(swimmer.id, accessToken),
    fetchSkillCategories(accessToken),
    fetchScoreHistory(swimmer.id, accessToken),
    fetchGolfScoreTrends(swimmer.id, accessToken),
    fetchSwimmerTimesView(swimmer.id, accessToken),
  ]);
  if (!progress.ok) return <InlineError message="Couldn't load skills." reloadOnRetry />;
  return (
    <SwimmerProgressContent
      swimmer={swimmer}
      progress={progress.data}
      categories={categories.ok ? categories.categories : []}
      scoreHistory={
        scoreHistory.ok
          ? scoreHistory.data
          : {
              points: [],
              recentChanges: [],
              milestones: [],
              faultTrends: [],
              measurements: [],
              seasonSummary: null,
            }
      }
      golfScore={golfScore.ok ? golfScore.data : { trends: [] }}
      timesView={timesView.ok ? timesView.data : null}
      nowIso={new Date().toISOString()}
      sectionFailures={{
        categories: !categories.ok,
        scoreHistory: !scoreHistory.ok,
        golfScore: !golfScore.ok,
        timesView: !timesView.ok,
      }}
    />
  );
}

async function TimesLoader({
  swimmer,
  accessToken,
  startAdding,
}: TabLoaderProps & { startAdding: boolean }) {
  const [swims, meets, timesView] = await Promise.all([
    fetchSwimmerMeetSwims(swimmer.id, accessToken),
    fetchMeets(accessToken),
    fetchSwimmerTimesView(swimmer.id, accessToken),
  ]);
  return (
    <TimesTab
      swimmerId={swimmer.id}
      swimmerName={swimmer.firstName}
      swims={swims.ok ? swims.data.swims : []}
      personalBests={swims.ok ? swims.data.personalBests : []}
      meets={meets.ok ? meets.meets : []}
      timesView={timesView.ok ? timesView.data : null}
      timesViewFailed={!timesView.ok}
      startAdding={startAdding}
      swimsFailed={!swims.ok}
      meetsFailed={!meets.ok}
    />
  );
}

async function EvaluationsLoader({ swimmer, accessToken }: TabLoaderProps) {
  const [evaluations, drafts] = await Promise.all([
    fetchSwimmerEvaluations(swimmer.id, accessToken, { limit: 5 }),
    fetchSwimmerDrafts(swimmer.id, accessToken),
  ]);
  return (
    <EvaluationsTab
      swimmerId={swimmer.id}
      evaluations={evaluations.ok ? evaluations.data.evaluations : null}
      drafts={drafts.ok ? drafts.data : null}
    />
  );
}

async function NotesLoader({ swimmer, accessToken }: TabLoaderProps) {
  const [timeline, categories] = await Promise.all([
    fetchSwimmerTimeline(swimmer.id, accessToken),
    fetchSkillCategories(accessToken),
  ]);
  return (
    <NotesTab
      swimmerId={swimmer.id}
      categories={categories.ok ? categories.categories : []}
      timelineItems={timeline.ok ? timeline.items : []}
      timelineFailed={!timeline.ok}
      categoriesFailed={!categories.ok}
    />
  );
}
