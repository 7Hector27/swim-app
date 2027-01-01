import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import AccountInactiveScreen from "@/components/AccountInactiveScreen";
import SwimmerPageContent from "@/content/SwimmerPageContent";
import {
  formatLessonDayLabel,
  parentSwimmerAge,
  swimmerClubName,
} from "@/content/SwimmerPageContent/helpers";
import { fetchClubs } from "@/lib/api/clubs";
import { fetchHousehold } from "@/lib/api/households";
import {
  fetchParentGolfScore,
  fetchParentScoreHistory,
  fetchParentSkillCategories,
  fetchParentSwimmer,
  fetchParentSwimmerProgress,
  fetchParentSwimmerSummaries,
  fetchParentSwimmerTimesView,
} from "@/lib/api/parentProgress";
import { fetchSwimmers } from "@/lib/api/swimmers";
import { isMissing, NOT_FOUND_TITLE } from "@/lib/notFoundTitle";
import { requireAuth } from "@/lib/requireAuth";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const fallback = { title: "Progress · Axiom Aquatics" };
  const [auth, { id }] = await Promise.all([requireAuth(), params]);
  if (auth?.profile.role !== "parent") return fallback;
  // The same request the page makes, so it's only sent once.
  const result = await fetchParentSwimmer(id, auth.accessToken);
  if (!result.ok) return isMissing(result.status) ? { title: NOT_FOUND_TITLE } : fallback;
  return { title: `${result.swimmer.firstName}’s progress · Axiom Aquatics` };
}

export default async function SwimmerPage({ params }: Props) {
  const [auth, { id }] = await Promise.all([requireAuth(), params]);
  if (!auth) return <AccountInactiveScreen />;

  // Coaches have their own progress route; viewers of other roles bounce
  // to the dashboard home.
  if (auth.profile.role === "coach") redirect(`/coach/swimmers/${id}`);
  if (auth.profile.role !== "parent") redirect("/dashboard");

  const token = auth.accessToken;

  // Progress and swimmer are primary — if either fails we can't render the
  // page shell. Everything else is nice-to-have and threads through as a
  // SectionResult so the panel can choose to hide or show an inline error.
  const [
    swimmerResult,
    progressResult,
    householdResult,
    swimmersResult,
    clubsResult,
    scoreHistoryResult,
    categoriesResult,
    golfResult,
    timesViewResult,
    summariesResult,
  ] = await Promise.all([
    fetchParentSwimmer(id, token),
    fetchParentSwimmerProgress(id, token),
    fetchHousehold(token),
    fetchSwimmers(token),
    fetchClubs(token),
    fetchParentScoreHistory(id, token),
    fetchParentSkillCategories(token),
    fetchParentGolfScore(id, token),
    fetchParentSwimmerTimesView(id, token),
    fetchParentSwimmerSummaries(token),
  ]);

  if (!swimmerResult.ok) {
    if (isMissing(swimmerResult.status)) notFound();
    if (swimmerResult.status === 403) redirect("/dashboard");
    throw new Error(`Failed to load swimmer (status ${swimmerResult.status})`);
  }
  if (!progressResult.ok) {
    if (progressResult.status === 404) notFound();
    if (progressResult.status === 403) redirect("/dashboard");
    throw new Error(`Failed to load progress (status ${progressResult.status})`);
  }
  if (!householdResult.ok) {
    throw new Error(`Failed to load household (status ${householdResult.status})`);
  }
  if (householdResult.household === null) redirect("/dashboard");

  const swimmer = swimmerResult.swimmer;
  const age = parentSwimmerAge(swimmer.birthDate);

  const clubs = clubsResult.ok ? clubsResult.data : [];
  const clubName = clubsResult.ok ? swimmerClubName(swimmer, clubs) : null;

  // Siblings = everyone else in the household; colorIndex = position in
  // the combined roster so the shared avatar palette stays consistent
  // with the dashboard swimmer card and the progress picker. The parent
  // swimmers fetch returns swimmers in a stable server order.
  const allSwimmers = swimmersResult.ok ? swimmersResult.data : [swimmer];
  const colorIndex = Math.max(
    0,
    allSwimmers.findIndex((candidate) => candidate.id === swimmer.id),
  );
  const siblings = allSwimmers.filter((candidate) => candidate.id !== swimmer.id);

  // Extras for this swimmer: lessons and the skill count. The page still works
  // without them.
  const summary = summariesResult.ok
    ? summariesResult.data.summaries.find((entry) => entry.swimmerId === swimmer.id)
    : undefined;
  const lastLessonLabel = summary?.lastPastLesson
    ? formatLessonDayLabel(summary.lastPastLesson.startsAt)
    : null;

  const role = householdResult.household.myRole;
  const canEdit = role === "owner" || role === "manager";

  return (
    <SwimmerPageContent
      swimmer={swimmer}
      siblings={siblings}
      colorIndex={colorIndex}
      age={age}
      clubName={clubName}
      canEdit={canEdit}
      lastLessonLabel={lastLessonLabel}
      progress={progressResult.data}
      scoreHistory={
        scoreHistoryResult.ok ? { ok: true, data: scoreHistoryResult.data } : { ok: false }
      }
      categories={
        categoriesResult.ok ? { ok: true, data: categoriesResult.categories } : { ok: false }
      }
      golfScore={golfResult.ok ? { ok: true, data: golfResult.data } : { ok: false }}
      timesView={timesViewResult.ok ? { ok: true, data: timesViewResult.data } : { ok: false }}
      nextLessonLabel={summary?.nextLesson ? formatLessonDayLabel(summary.nextLesson.startsAt) : null}
      hasHadLesson={summary ? summary.lastPastLesson !== null : null}
      skillsRated={summary?.skillsRated ?? null}
    />
  );
}
