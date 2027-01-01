import type { Metadata } from "next";
import { redirect } from "next/navigation";

import ParentLessonsContent from "@/content/ParentLessonsContent";
import { requireAuth } from "@/lib/requireAuth";
import { fetchHousehold } from "@/lib/api/households";
import { fetchAllUpcomingLessons, fetchPastLessons } from "@/lib/api/lessons";
import { PAGE_SIZE } from "@/content/ParentLessonsContent/constants";

export const metadata: Metadata = { title: "Lessons · Axiom Aquatics" };

export default async function ParentLessonsPage() {
  const auth = await requireAuth();
  if (!auth) redirect("/login");
  if (auth.profile.role !== "parent") redirect("/dashboard");

  const [upcomingResult, pastResult, householdResult] = await Promise.all([
    fetchAllUpcomingLessons(auth.accessToken),
    fetchPastLessons(auth.accessToken, { limit: PAGE_SIZE }),
    fetchHousehold(auth.accessToken),
  ]);

  // Primary — the lessons page is the lessons list. If either load fails,
  // throw so the route error boundary renders rather than a half-empty page.
  if (!upcomingResult.ok) {
    throw new Error(`Failed to load upcoming lessons (${upcomingResult.reason})`);
  }
  if (!pastResult.ok) {
    throw new Error(`Failed to load past lessons (${pastResult.reason})`);
  }

  // If the role can't be read, treat the parent as a viewer and hide the
  // buttons. The API checks the role again on every change.
  const myRole = householdResult.ok ? householdResult.household?.myRole : undefined;

  return (
    <ParentLessonsContent
      lessons={upcomingResult.data}
      initialPast={pastResult.data.items}
      initialPastCursor={pastResult.data.nextCursor}
      nowIso={new Date().toISOString()}
      canManage={myRole === "owner" || myRole === "manager"}
    />
  );
}
