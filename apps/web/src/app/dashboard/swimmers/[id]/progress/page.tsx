import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import AccountInactiveScreen from "@/components/AccountInactiveScreen";
import ParentSwimmerProgressContent from "@/content/ParentSwimmerProgressContent";
import { requireAuth } from "@/lib/requireAuth";
import {
  fetchParentGolfScore,
  fetchParentScoreHistory,
  fetchParentSkillCategories,
  fetchParentSwimmer,
  fetchParentSwimmerProgress,
  fetchParentSwimmerTimesView,
} from "@/lib/api/parentProgress";

export const metadata: Metadata = {
  title: "Progress · Axiom Aquatics",
};

interface Props {
  params: Promise<{ id: string }>;
}

export default async function ParentSwimmerProgressPage({ params }: Props) {
  const [auth, { id }] = await Promise.all([requireAuth(), params]);
  if (!auth) return <AccountInactiveScreen />;

  // Coaches have their own progress route
  if (auth.profile.role === "coach") {
    redirect(`/coach/swimmers/${id}/progress`);
  }

  const [
    swimmerResult,
    progressResult,
    categoriesResult,
    scoreHistoryResult,
    golfScoreResult,
    timesViewResult,
  ] = await Promise.all([
    fetchParentSwimmer(id, auth.accessToken),
    fetchParentSwimmerProgress(id, auth.accessToken),
    fetchParentSkillCategories(auth.accessToken),
    fetchParentScoreHistory(id, auth.accessToken),
    fetchParentGolfScore(id, auth.accessToken),
    fetchParentSwimmerTimesView(id, auth.accessToken),
  ]);

  if (!swimmerResult.ok) {
    if (swimmerResult.status === 404) notFound();
    if (swimmerResult.status === 403) redirect("/dashboard");
    throw new Error(`Failed to load swimmer (status ${swimmerResult.status})`);
  }

  if (!progressResult.ok) {
    if (progressResult.status === 404) notFound();
    if (progressResult.status === 403) redirect("/dashboard");
    throw new Error(`Failed to load progress (status ${progressResult.status})`);
  }

  const categories = categoriesResult.ok ? categoriesResult.categories : [];

  // Charts gracefully degrade when score-history fails: when the fetch
  // errors we omit the prop and let ParentSwimmerProgressContent fall back
  // to its own EMPTY_SCORE_HISTORY default. Keeping the empty-shape in one
  // place avoids a drift risk where the fallback here didn't match the
  // parent-facing schema (ADR 032 strips sessionId and faultTrends from
  // the parent response).
  return (
    <ParentSwimmerProgressContent
      swimmer={swimmerResult.swimmer}
      progress={progressResult.data}
      categories={categories}
      {...(scoreHistoryResult.ok && { scoreHistory: scoreHistoryResult.data })}
      {...(golfScoreResult.ok && { golfScore: golfScoreResult.data })}
      timesView={timesViewResult.ok ? timesViewResult.data : null}
      sectionFailures={{
        categories: !categoriesResult.ok,
        scoreHistory: !scoreHistoryResult.ok,
        golfScore: !golfScoreResult.ok,
        timesView: !timesViewResult.ok,
      }}
    />
  );
}
