import type { Metadata } from "next";

import AccountContent from "@/content/AccountContent";
import { fetchDeletionPreview } from "@/lib/api/accountDeletion";
import { fetchBalance } from "@/lib/api/balance";
import { fetchGoogleCalendarStatus } from "@/lib/api/googleCalendar";
import { fetchHousehold } from "@/lib/api/households";
import { fetchLocations, fetchUpcomingLessons } from "@/lib/api/lessons";
import { fetchSwimmers } from "@/lib/api/swimmers";
import { publicEnv } from "@/lib/env";
import { requireAuth } from "@/lib/requireAuth";

export const metadata: Metadata = {
  title: "Account · Axiom Aquatics",
};

interface AccountPageProps {
  searchParams: Promise<{ google?: string | string[] }>;
}

// Build a friendly "Thu, 4:30 PM" label in Los Angeles time for the hero
// stat. Deterministic (locale + tz pinned) so SSR matches the client.
function formatNextLessonLabel(startsAtUtc: string): string {
  const date = new Date(startsAtUtc);
  const LA = "America/Los_Angeles";
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    weekday: "short",
  }).format(date);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
  return `${weekday}, ${time}`;
}

export default async function AccountPage({ searchParams }: AccountPageProps) {
  const auth = await requireAuth();
  if (!auth) return null;
  const isParent = auth.profile.role === "parent";

  const [
    googleCalendarStatus,
    deletionPreview,
    balanceResult,
    swimmersResult,
    upcomingResult,
    locationsResult,
    householdResult,
  ] = await Promise.all([
    auth.profile.role === "coach"
      ? fetchGoogleCalendarStatus(auth.accessToken)
      : Promise.resolve(null),
    isParent ? fetchDeletionPreview(auth.accessToken) : Promise.resolve(null),
    isParent ? fetchBalance(auth.accessToken) : Promise.resolve(null),
    isParent ? fetchSwimmers(auth.accessToken) : Promise.resolve(null),
    isParent
      ? fetchUpcomingLessons(auth.accessToken, { limit: 1 })
      : Promise.resolve(null),
    isParent ? fetchLocations(auth.accessToken) : Promise.resolve(null),
    isParent ? fetchHousehold(auth.accessToken) : Promise.resolve(null),
  ]);

  const resolvedParams = await searchParams;
  const googleParam = Array.isArray(resolvedParams.google)
    ? resolvedParams.google[0]
    : resolvedParams.google;
  const googleConnectError = googleParam === "error";
  const googleDisconnectError = googleParam === "disconnect_error";

  const isViewer =
    householdResult !== null &&
    householdResult.ok &&
    householdResult.household?.myRole === "viewer";
  const balanceCents = balanceResult !== null ? balanceResult.balanceCents : null;
  const swimmerCount =
    swimmersResult !== null && swimmersResult.ok ? swimmersResult.data.length : null;
  const firstUpcoming =
    upcomingResult !== null && upcomingResult.ok
      ? (upcomingResult.data.items[0] ?? null)
      : null;
  const nextLesson = firstUpcoming
    ? {
        startsAtUtc: firstUpcoming.startsAt,
        label: formatNextLessonLabel(firstUpcoming.startsAt),
      }
    : null;
  const homePools =
    locationsResult !== null && locationsResult.ok ? locationsResult.data : null;

  return (
    <AccountContent
      profile={auth.profile}
      googleCalendarStatus={googleCalendarStatus}
      googleConnectError={googleConnectError}
      googleDisconnectError={googleDisconnectError}
      vapidPublicKey={publicEnv.vapidPublicKey}
      deletionPreview={deletionPreview}
      balanceCents={balanceCents}
      isViewer={isViewer}
      swimmerCount={swimmerCount}
      nextLesson={nextLesson}
      homePools={homePools}
    />
  );
}
