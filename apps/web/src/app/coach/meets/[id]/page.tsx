import type { Metadata } from "next";
import { notFound } from "next/navigation";

import AccountInactiveScreen from "@/components/AccountInactiveScreen";
import CoachMeetDetailContent from "@/content/CoachMeetDetailContent";
import { requireAuth } from "@/lib/requireAuth";
import { fetchMeetResults } from "@/lib/api/meets";

export const metadata: Metadata = {
  title: "Meet · Axiom Aquatics",
};

interface CoachMeetPageProps {
  params: Promise<{ id: string }>;
}

export default async function CoachMeetPage({ params }: CoachMeetPageProps) {
  const [auth, { id }] = await Promise.all([requireAuth(), params]);
  if (!auth) return <AccountInactiveScreen />;

  const results = await fetchMeetResults(id, auth.accessToken);
  if (!results.ok) {
    if (results.status === 404) notFound();
    throw new Error(`Failed to load meet results (status ${results.status})`);
  }

  return <CoachMeetDetailContent results={results.data} />;
}
