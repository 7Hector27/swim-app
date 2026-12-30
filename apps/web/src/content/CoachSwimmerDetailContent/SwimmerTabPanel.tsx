import type { CoachSwimmerDetail } from "@swim-app/shared";

import InlineError from "@/components/InlineError";
import { fetchSwimmerTimeline } from "@/lib/api/coachSwimmers";
import { fetchCoachEvaluationsToFinish } from "@/lib/api/coachEvaluationsToFinish";
import { fetchSwimmerDrafts } from "@/lib/api/drafts";
import {
  fetchGolfScoreTrends,
  fetchSkillCategories,
} from "@/lib/api/evaluations";
import { fetchSkillInsights } from "@/lib/api/skillInsights";
import { fetchMeets, fetchSwimmerMeetSwims, fetchSwimmerTimesView } from "@/lib/api/meets";
import { todayInLosAngeles } from "./helpers";
import type { SwimmerTab } from "./swimmerTabs";
import EvaluationsTab from "./tabs/EvaluationsTab";
import NotesTab from "./tabs/NotesTab";
import OverviewTab from "./tabs/OverviewTab";
import SkillsTab from "./tabs/SkillsTab";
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
  const insights = await fetchSkillInsights(swimmer.id, accessToken);
  if (!insights.ok) return <InlineError message="Couldn't load skills." reloadOnRetry />;
  return <SkillsTab swimmer={swimmer} insights={insights.data} />;
}

async function TimesLoader({
  swimmer,
  accessToken,
  startAdding,
}: TabLoaderProps & { startAdding: boolean }) {
  const [swims, meets, timesView, golf] = await Promise.all([
    fetchSwimmerMeetSwims(swimmer.id, accessToken),
    fetchMeets(accessToken),
    fetchSwimmerTimesView(swimmer.id, accessToken),
    fetchGolfScoreTrends(swimmer.id, accessToken),
  ]);
  return (
    <TimesTab
      swimmer={{ id: swimmer.id, firstName: swimmer.firstName, sex: swimmer.sex }}
      swims={swims.ok ? swims.data.swims : []}
      personalBests={swims.ok ? swims.data.personalBests : []}
      meets={meets.ok ? meets.meets : []}
      timesView={timesView.ok ? timesView.data : null}
      golfTrends={golf.ok ? golf.data.trends : []}
      startAdding={startAdding}
      swimsFailed={!swims.ok}
      meetsFailed={!meets.ok}
      golfFailed={!golf.ok}
    />
  );
}

async function EvaluationsLoader({ swimmer, accessToken }: TabLoaderProps) {
  const [insights, lessons, drafts] = await Promise.all([
    fetchSkillInsights(swimmer.id, accessToken),
    fetchCoachEvaluationsToFinish(accessToken, swimmer.id),
    fetchSwimmerDrafts(swimmer.id, accessToken),
  ]);
  if (!insights.ok) return <InlineError message="Couldn't load evaluations." reloadOnRetry />;
  return (
    <EvaluationsTab
      swimmerId={swimmer.id}
      insights={insights.data}
      lessons={lessons.ok ? lessons.data.items : null}
      drafts={drafts.ok ? drafts.data : null}
      today={todayInLosAngeles()}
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
      swimmer={{
        id: swimmer.id,
        nextLesson: swimmer.nextLesson,
        hasFamily: swimmer.householdId !== null,
      }}
      categories={categories.ok ? categories.categories : null}
      timeline={timeline.ok ? timeline.items : null}
      today={todayInLosAngeles()}
    />
  );
}
