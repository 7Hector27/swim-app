import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import AccountInactiveScreen from "@/components/AccountInactiveScreen";
import CoachSwimmerDetailContent from "@/content/CoachSwimmerDetailContent";
import { parseSkillFilter } from "@/content/CoachSwimmerDetailContent/skills/skillViews";
import { parseSwimmerTab } from "@/content/CoachSwimmerDetailContent/swimmerTabs";
import { fetchCoachClaimLink } from "@/lib/api/claimLinks";
import { fetchCoachFamilySummary } from "@/lib/api/coachHouseholds";
import { fetchCoachSwimmerDetail } from "@/lib/api/coachSwimmers";
import { requireAuth } from "@/lib/requireAuth";

export const metadata: Metadata = {
  title: "Swimmer · Axiom Aquatics",
};

interface CoachSwimmerPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function CoachSwimmerPage({ params, searchParams }: CoachSwimmerPageProps) {
  const [auth, { id }, query] = await Promise.all([requireAuth(), params, searchParams]);
  if (!auth) return <AccountInactiveScreen />;

  const swimmerResult = await fetchCoachSwimmerDetail(id, auth.accessToken);
  if (!swimmerResult.ok) {
    if (swimmerResult.status === 404) notFound();
    if (swimmerResult.status === 403) redirect("/dashboard");
    throw new Error(`Failed to load swimmer (status ${swimmerResult.status})`);
  }
  const { swimmer } = swimmerResult;

  // Linked swimmers get their family card, unlinked ones the claim-link tools
  // (ADR 038). Neither may take the page down, so failures come back as null.
  const [familyResult, claimLinkResult] = await Promise.all([
    swimmer.householdId === null
      ? null
      : fetchCoachFamilySummary(auth.accessToken, swimmer.householdId),
    swimmer.householdId === null ? fetchCoachClaimLink(swimmer.id, auth.accessToken) : null,
  ]);
  const familySummary =
    familyResult !== null && "ok" in familyResult && familyResult.ok ? familyResult.data : null;

  return (
    <CoachSwimmerDetailContent
      swimmer={swimmer}
      family={
        swimmer.householdId === null
          ? null
          : {
              householdId: swimmer.householdId,
              householdName: swimmer.householdName ?? "Family",
              ownerFullName: familySummary?.ownerFullName ?? swimmer.memberNames[0] ?? null,
              summary:
                familySummary === null
                  ? null
                  : {
                      balanceCents: familySummary.balanceCents,
                      activeSwimmerCount: familySummary.activeSwimmerCount,
                    },
            }
      }
      initialClaimLink={claimLinkResult?.link ?? null}
      activeTab={parseSwimmerTab(query["tab"])}
      skillFilter={parseSkillFilter(query["show"])}
      showAddedConfirmation={query["added"] === "1"}
      accessToken={auth.accessToken}
    />
  );
}
