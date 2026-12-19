import { redirect } from "next/navigation";
import { todayLA } from "@swim-app/shared";

import { requireAuth } from "@/lib/requireAuth";
import {
  fetchPoolClosures,
  fetchPoolClosuresYearly,
} from "@/lib/api/coachAvailability";
import { fetchCoachLocations } from "@/lib/api/coachBooking";
import CoachPoolsContent from "@/content/CoachPoolsContent";

export const metadata = {
  title: "Pools · Axiom Aquatics",
};

export default async function CoachPoolsPage() {
  const auth = await requireAuth();
  if (!auth) return null;
  if (auth.profile.role !== "coach") {
    redirect("/dashboard");
  }

  const [locationsResult, closuresResult, yearlyResult] = await Promise.all([
    fetchCoachLocations(auth.accessToken),
    fetchPoolClosures(auth.accessToken),
    fetchPoolClosuresYearly(auth.accessToken),
  ]);

  // Pools is a write page. Any failure here should bounce to the route
  // error boundary rather than render a broken editor.
  if (!locationsResult.ok) {
    throw new Error(`Failed to load pools (${locationsResult.reason})`);
  }
  if (!closuresResult.ok) {
    throw new Error(`Failed to load pools (${closuresResult.reason})`);
  }
  if (!yearlyResult.ok) {
    throw new Error(`Failed to load pools (${yearlyResult.reason})`);
  }

  // Pools page manages the shared pool list in full; hide home pools so the
  // coach only sees the ones they're accountable for.
  const sharedLocations = locationsResult.data.filter((pool) => !pool.isHomePool);

  return (
    <CoachPoolsContent
      initialLocations={sharedLocations}
      initialPoolClosures={closuresResult.data}
      initialYearlyClosures={yearlyResult.data}
      today={todayLA()}
    />
  );
}
