import type { Metadata } from "next";
import { TimesBoardLeagueFilterSchema } from "@swim-app/shared";

import CoachTimesBoardContent from "@/content/CoachTimesBoardContent";
import { fetchCoachTimesBoard } from "@/lib/api/coachTimesBoard";
import { requireAuth } from "@/lib/requireAuth";

export const metadata: Metadata = {
  title: "Times & cuts · Axiom Aquatics",
};

interface CoachTimesPageProps {
  searchParams: Promise<{ league?: string | string[]; set?: string | string[] }>;
}

function pickScalar(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default async function CoachTimesPage({ searchParams }: CoachTimesPageProps) {
  const auth = await requireAuth();
  if (!auth) return null;

  const resolvedSearchParams = await searchParams;
  const leagueRaw = pickScalar(resolvedSearchParams.league);
  const leagueParsed = leagueRaw ? TimesBoardLeagueFilterSchema.safeParse(leagueRaw) : null;
  const setKey = pickScalar(resolvedSearchParams.set);

  const result = await fetchCoachTimesBoard(auth.accessToken, {
    ...(leagueParsed?.success && { league: leagueParsed.data }),
    ...(setKey !== undefined && { set: setKey }),
  });

  return <CoachTimesBoardContent result={result} />;
}
