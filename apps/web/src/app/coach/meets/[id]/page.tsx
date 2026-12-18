import type { Metadata } from "next";
import { notFound } from "next/navigation";

import AccountInactiveScreen from "@/components/AccountInactiveScreen";
import CoachMeetDetailContent from "@/content/CoachMeetDetailContent";
import { requireAuth } from "@/lib/requireAuth";
import { fetchCoachSwimmers } from "@/lib/api/coachSwimmers";
import {
  fetchMeetEntries,
  fetchMeetResults,
  fetchStandardSets,
} from "@/lib/api/meets";
import { todayLA } from "@swim-app/shared";

export const metadata: Metadata = {
  title: "Meet · Axiom Aquatics",
};

interface CoachMeetPageProps {
  params: Promise<{ id: string }>;
}

export default async function CoachMeetPage({ params }: CoachMeetPageProps) {
  const [auth, { id }] = await Promise.all([requireAuth(), params]);
  if (!auth) return <AccountInactiveScreen />;

  // The results payload is the page's primary surface — a failure here is
  // a hard error. Roster + swimmer list + active standards sets power the
  // edit panel; they're secondary (the main page still renders without
  // them), but they do need to resolve before we hand the content to a
  // client component that assumes the edit panel is always available.
  const [resultsRes, swimmersRes, entriesRes, setsRes] = await Promise.all([
    fetchMeetResults(id, auth.accessToken),
    fetchCoachSwimmers(auth.accessToken),
    fetchMeetEntries(id, auth.accessToken),
    fetchStandardSets(auth.accessToken, todayLA()),
  ]);

  if (!resultsRes.ok) {
    if (resultsRes.status === 404) notFound();
    throw new Error(`Failed to load meet results (status ${resultsRes.status})`);
  }
  if (!swimmersRes.ok) {
    throw new Error(`Failed to load swimmers (${swimmersRes.reason})`);
  }
  if (!entriesRes.ok) {
    throw new Error(`Failed to load meet entries (${entriesRes.status})`);
  }
  if (!setsRes.ok) {
    throw new Error(`Failed to load standard sets (${setsRes.status})`);
  }

  // Keep the meet's current set in the picker even if `today` is outside
  // its validity window — otherwise the dropdown would show an empty value
  // for an older meet.
  const activeSets = setsRes.sets;
  const hasCurrentSet = activeSets.some((set) => set.id === resultsRes.data.meet.standardSetId);
  const standardSets = hasCurrentSet
    ? activeSets
    : [
        ...activeSets,
        {
          id: resultsRes.data.meet.standardSetId,
          key: "",
          name: resultsRes.data.meet.standardSetName,
          kind: resultsRes.data.meet.standardSetKind,
          validFrom: resultsRes.data.meet.startDate,
          validTo: resultsRes.data.meet.endDate,
          ageGroups: [],
        },
      ];

  const editSwimmers = swimmersRes.data.map((swimmer) => ({
    id: swimmer.id,
    firstName: swimmer.firstName,
    lastName: swimmer.lastName,
    sex: swimmer.sex,
    birthMonthYear: swimmer.birthMonthYear,
  }));

  return (
    <CoachMeetDetailContent
      results={resultsRes.data}
      swimmers={editSwimmers}
      standardSets={standardSets}
      entrySwimmerIds={entriesRes.data.entries.map((entry) => entry.swimmerId)}
    />
  );
}
