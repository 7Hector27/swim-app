import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import AccountInactiveScreen from "@/components/AccountInactiveScreen";
import SwimmerPageContent from "@/content/SwimmerPageContent";
import {
  filterLessonsForSwimmer,
  formatLastLessonLabel,
  parentSwimmerAge,
  swimmerClubName,
} from "@/content/SwimmerPageContent/helpers";
import { fetchClubs } from "@/lib/api/clubs";
import { fetchHousehold } from "@/lib/api/households";
import { fetchUpcomingLessons, fetchPastLessons } from "@/lib/api/lessons";
import {
  fetchParentGolfScore,
  fetchParentScoreHistory,
  fetchParentSkillCategories,
  fetchParentSwimmer,
  fetchParentSwimmerProgress,
  fetchParentSwimmerTimesView,
} from "@/lib/api/parentProgress";
import { fetchSwimmers } from "@/lib/api/swimmers";
import { requireAuth } from "@/lib/requireAuth";

export const metadata: Metadata = {
  title: "Progress · Axiom Aquatics",
};

interface Props {
  params: Promise<{ id: string }>;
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
    upcomingResult,
    pastResult,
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
    fetchUpcomingLessons(token),
    fetchPastLessons(token, { limit: 50 }),
  ]);

  if (!swimmerResult.ok) {
    // 422 is an ID that could never be real, such as a mistyped address.
    if (swimmerResult.status === 404 || swimmerResult.status === 422) notFound();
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

  // "Last lesson <date>" line: filter to this swimmer, pick the most recent
  // past lesson, format on the server for SSR/hydration parity.
  // The past list also holds lessons that were called off, some with a date
  // still ahead. Those weren't a lesson.
  const pastList = pastResult.ok
    ? pastResult.data.items.filter(
        (lesson) => lesson.status === "completed" || lesson.status === "approved",
      )
    : [];
  const myPastLessons = filterLessonsForSwimmer(pastList, swimmer.id).sort((a, b) =>
    a.startsAt < b.startsAt ? 1 : -1,
  );
  const lastLessonLabel =
    myPastLessons.length > 0 ? formatLastLessonLabel(myPastLessons[0]!.startsAt) : null;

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
      clubsResult={clubsResult.ok ? { ok: true, data: clubsResult.data } : { ok: false }}
      upcomingLessons={
        upcomingResult.ok ? { ok: true, data: upcomingResult.data.items } : { ok: false }
      }
      pastLessons={pastResult.ok ? { ok: true, data: pastResult.data.items } : { ok: false }}
    />
  );
}
