import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import type { GetEvaluationsItem, SwimmerSkillsResponse } from "@swim-app/shared";
import { DraftsListResponseSchema } from "@swim-app/shared";

import AccountInactiveScreen from "@/components/AccountInactiveScreen";
import CoachSwimmerDetailContent from "@/content/CoachSwimmerDetailContent";
import type {
  CoachSwimmerSectionFailures,
  SectionResult,
} from "@/content/CoachSwimmerDetailContent/CoachSwimmerDetailContent";
import { requireAuth } from "@/lib/requireAuth";
import { fetchCoachSwimmerDetail, fetchSwimmerTimeline } from "@/lib/api/coachSwimmers";
import {
  fetchSkillCategories,
  fetchSwimmerEvaluations,
  fetchSwimmerSkills,
} from "@/lib/api/evaluations";
import { fetchCoachClaimLink } from "@/lib/api/claimLinks";
import { fetchCoachFamilyBalance } from "@/lib/api/coachHouseholds";
import { fetchSwimmerMeetSwims, fetchSwimmerTimesView, fetchMeets } from "@/lib/api/meets";

export const metadata: Metadata = {
  title: "Swimmer · Axiom Aquatics",
};

interface CoachSwimmerPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ added?: string | string[]; tab?: string | string[] }>;
}

type TabId = "evaluations" | "notes" | "times";
const TAB_IDS = new Set<TabId>(["evaluations", "notes", "times"]);

function pickTab(value: string | string[] | undefined): TabId | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw !== undefined && TAB_IDS.has(raw as TabId)) return raw as TabId;
  return undefined;
}

export default async function CoachSwimmerPage({ params, searchParams }: CoachSwimmerPageProps) {
  const [auth, { id }, resolvedSearchParams] = await Promise.all([
    requireAuth(),
    params,
    searchParams,
  ]);
  if (!auth) return <AccountInactiveScreen />;

  // ?added=1 lands here after POST /coach/swimmers via the Add swimmer
  // form. Drives a one-shot confirmation banner that disappears on the
  // next navigation.
  const addedRaw = Array.isArray(resolvedSearchParams.added)
    ? resolvedSearchParams.added[0]
    : resolvedSearchParams.added;
  const showAddedConfirmation = addedRaw === "1";
  const initialTab = pickTab(resolvedSearchParams.tab);

  const [
    swimmerResult,
    skillsResult,
    categoriesResult,
    timelineResult,
    swimsResult,
    meetsResult,
    draftsRes,
    evaluationsResult,
    timesViewResult,
  ] = await Promise.all([
    fetchCoachSwimmerDetail(id, auth.accessToken),
    fetchSwimmerSkills(id, auth.accessToken),
    fetchSkillCategories(auth.accessToken),
    fetchSwimmerTimeline(id, auth.accessToken),
    fetchSwimmerMeetSwims(id, auth.accessToken),
    fetchMeets(auth.accessToken),
    fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${id}/drafts`, {
      headers: { Authorization: `Bearer ${auth.accessToken}` },
      cache: "no-store",
    }),
    // Only need the top 5 for the detail page's Evaluations section.
    fetchSwimmerEvaluations(id, auth.accessToken, { limit: 5 }),
    // Times tab payload. Server composes every level/qualify/focus chip so
    // the Times tab client component only has to render. Soft-fails to
    // null so a transient 500 doesn't take down the whole swimmer page.
    fetchSwimmerTimesView(id, auth.accessToken),
  ]);

  if (!swimmerResult.ok) {
    if (swimmerResult.status === 404) notFound();
    if (swimmerResult.status === 403) redirect("/dashboard");
    throw new Error(`Failed to load swimmer (status ${swimmerResult.status})`);
  }

  // Family balance for the left-rail snippet — soft-fails to null so a
  // transient /coach/households/:id/balance error doesn't break the whole
  // swimmer page. ADR 038: unlinked swimmers have no household, so skip
  // the balance call entirely rather than passing null through the helper.
  const swimmerHouseholdId = swimmerResult.swimmer.householdId;
  const balanceResult = swimmerHouseholdId === null
    ? null
    : await fetchCoachFamilyBalance(auth.accessToken, swimmerHouseholdId);
  const familyBalanceCents =
    balanceResult !== null && "ok" in balanceResult && balanceResult.ok
      ? balanceResult.data.balanceCents
      : null;

  // ADR 038 Phase 3: for unlinked swimmers, fetch the current live claim
  // link so the Not-linked card can render the Manage / Revoke affordances
  // without a client round-trip. The raw token is never returned here —
  // only metadata (id + expiresAt + createdAt).
  const claimLinkResponse = swimmerHouseholdId === null
    ? await fetchCoachClaimLink(swimmerResult.swimmer.id, auth.accessToken)
    : null;
  const initialClaimLink = claimLinkResponse?.link ?? null;

  // Skills fetch still runs: coachingPriorities feeds the Current focus tile.
  const coachingPriorities: SwimmerSkillsResponse["coachingPriorities"] = skillsResult.ok
    ? skillsResult.data.coachingPriorities
    : [];
  const categories = categoriesResult.ok ? categoriesResult.categories : [];
  const timelineItems = timelineResult.ok ? timelineResult.items : [];
  const swims = swimsResult.ok ? swimsResult.data.swims : [];
  const personalBests = swimsResult.ok ? swimsResult.data.personalBests : [];
  const meets = meetsResult.ok ? meetsResult.meets : [];
  const timesView = timesViewResult.ok ? timesViewResult.data : null;
  // Drafts is a raw fetch (not a helper). Consider both transport failure
  // (!draftsRes.ok) and schema mismatch as a load failure — Jason must NOT
  // see "no drafts" if the fetch actually broke.
  const draftsJson = draftsRes.ok ? await draftsRes.json().catch(() => null) : null;
  const draftsParsed = DraftsListResponseSchema.safeParse(draftsJson);
  const draftsFailed = !draftsRes.ok || !draftsParsed.success;
  const swimmerDrafts = draftsParsed.success ? draftsParsed.data.drafts : [];
  // Thread the result all the way to the content so a server error renders
  // an inline retry instead of the "No evaluations yet" empty-state copy.
  const evaluationsSection: SectionResult<GetEvaluationsItem[]> = evaluationsResult.ok
    ? { ok: true, data: evaluationsResult.data.evaluations }
    : { ok: false };

  // Per-section failure flags for the secondary fetches on this page.
  const sectionFailures: CoachSwimmerSectionFailures = {
    skills: !skillsResult.ok,
    categories: !categoriesResult.ok,
    timeline: !timelineResult.ok,
    swims: !swimsResult.ok,
    meets: !meetsResult.ok,
    drafts: draftsFailed,
    timesView: !timesViewResult.ok,
  };

  return (
    <CoachSwimmerDetailContent
      swimmer={swimmerResult.swimmer}
      coachingPriorities={coachingPriorities}
      categories={categories}
      timelineItems={timelineItems}
      swims={swims}
      personalBests={personalBests}
      meets={meets}
      timesView={timesView}
      drafts={swimmerDrafts}
      evaluationsResult={evaluationsSection}
      sectionFailures={sectionFailures}
      familyBalanceCents={familyBalanceCents}
      initialClaimLink={initialClaimLink}
      showAddedConfirmation={showAddedConfirmation}
      {...(initialTab !== undefined && { initialTab })}
    />
  );
}
