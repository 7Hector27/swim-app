import type { Metadata } from "next";
import { redirect } from "next/navigation";

import ParentProgressContent from "@/content/ParentProgressContent";
import { requireAuth } from "@/lib/requireAuth";
import { fetchParentSwimmerSummaries } from "@/lib/api/parentProgress";
import { fetchSwimmers } from "@/lib/api/swimmers";

export const metadata: Metadata = { title: "Progress · Axiom Aquatics" };

export default async function ParentProgressPage() {
  const auth = await requireAuth();
  if (!auth) redirect("/login");
  if (auth.profile.role !== "parent") redirect("/dashboard");

  const [swimmersResult, summariesResult] = await Promise.all([
    fetchSwimmers(auth.accessToken),
    fetchParentSwimmerSummaries(auth.accessToken),
  ]);
  // Primary — the progress page is the swimmer list. If the load fails,
  // throw so the route error boundary renders rather than an empty page.
  if (!swimmersResult.ok) throw new Error("Failed to load swimmers");
  const swimmers = swimmersResult.data;

  if (swimmers.length === 0) redirect("/dashboard");

  const firstSwimmer = swimmers[0];
  if (swimmers.length === 1 && firstSwimmer) {
    redirect(`/dashboard/swimmers/${firstSwimmer.id}/progress`);
  }

  // Summaries are nice-to-have decoration (last-rated date, chip, rope).
  // A failed fetch falls through to the summary-less card layout — the
  // picker still works, just without the extra signals.
  const summaries = summariesResult.ok ? summariesResult.data.summaries : [];

  return <ParentProgressContent swimmers={swimmers} summaries={summaries} />;
}
