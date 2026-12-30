import type { Metadata } from "next";

import AccountInactiveScreen from "@/components/AccountInactiveScreen";
import { toPickerSwimmer } from "@/components/SwimmerPicker/helpers";
import CoachNewMeetContent from "@/content/CoachNewMeetContent";
import { requireAuth } from "@/lib/requireAuth";
import { fetchCoachSwimmers } from "@/lib/api/coachSwimmers";
import { fetchMeetGroups, fetchStandardSets } from "@/lib/api/meets";
import { todayLA } from "@swim-app/shared";

export const metadata: Metadata = {
  title: "New meet · Axiom Aquatics",
};

export default async function CoachNewMeetPage() {
  const auth = await requireAuth();
  if (!auth) return <AccountInactiveScreen />;

  const today = todayLA();
  const [swimmersResult, setsResult, groupsResult] = await Promise.all([
    fetchCoachSwimmers(auth.accessToken),
    fetchStandardSets(auth.accessToken, today),
    fetchMeetGroups(auth.accessToken),
  ]);

  if (!swimmersResult.ok) {
    throw new Error(`Failed to load swimmers (${swimmersResult.reason})`);
  }
  if (!setsResult.ok) {
    throw new Error(`Failed to load standard sets (${setsResult.status})`);
  }

  return (
    <CoachNewMeetContent
      swimmers={swimmersResult.data.map(toPickerSwimmer)}
      // Without the groups the coach can still pick swimmers one by one.
      groups={groupsResult.ok ? groupsResult.groups : []}
      standardSets={setsResult.sets}
      todayIso={today}
    />
  );
}
