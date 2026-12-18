import type { Metadata } from "next";
import { notFound } from "next/navigation";

import AccountInactiveScreen from "@/components/AccountInactiveScreen";
import CoachEnterTimesContent from "@/content/CoachEnterTimesContent";
import { requireAuth } from "@/lib/requireAuth";
import { fetchCoachSwimmers } from "@/lib/api/coachSwimmers";
import {
  fetchMeetDetail,
  fetchMeetEntries,
  fetchMeetSwimmerAgeGroups,
  fetchPbsBeforeMeet,
  fetchStandardSetDetail,
} from "@/lib/api/meets";

export const metadata: Metadata = {
  title: "Enter times · Axiom Aquatics",
};

interface CoachEnterTimesPageProps {
  params: Promise<{ id: string }>;
}

export default async function CoachEnterTimesPage({ params }: CoachEnterTimesPageProps) {
  const [auth, { id }] = await Promise.all([requireAuth(), params]);
  if (!auth) return <AccountInactiveScreen />;

  const [meetResult, swimmersResult, entriesResult, pbsResult, ageGroupsResult] =
    await Promise.all([
      fetchMeetDetail(id, auth.accessToken),
      fetchCoachSwimmers(auth.accessToken),
      fetchMeetEntries(id, auth.accessToken),
      fetchPbsBeforeMeet(id, auth.accessToken),
      fetchMeetSwimmerAgeGroups(id, auth.accessToken),
    ]);

  if (!meetResult.ok) {
    if (meetResult.status === 404) notFound();
    throw new Error(`Failed to load meet (status ${meetResult.status})`);
  }
  if (!swimmersResult.ok) {
    throw new Error(`Failed to load swimmers (${swimmersResult.reason})`);
  }
  if (!entriesResult.ok) {
    throw new Error(`Failed to load meet entries (${entriesResult.status})`);
  }
  if (!pbsResult.ok) {
    throw new Error(`Failed to load PBs (${pbsResult.status})`);
  }
  if (!ageGroupsResult.ok) {
    throw new Error(`Failed to load age groups (${ageGroupsResult.status})`);
  }

  const setResult = await fetchStandardSetDetail(meetResult.meet.standardSetId, auth.accessToken);
  if (!setResult.ok) {
    throw new Error(`Failed to load standard set (${setResult.status})`);
  }

  return (
    <CoachEnterTimesContent
      meet={meetResult.meet}
      swimmers={swimmersResult.data}
      entries={entriesResult.data.entries}
      standardSet={setResult.set}
      pbsBefore={pbsResult.data.rows}
      swimmerAgeGroups={ageGroupsResult.data.rows}
    />
  );
}
