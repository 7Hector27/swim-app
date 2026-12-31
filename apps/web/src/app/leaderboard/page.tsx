import type { Metadata } from "next";

import LeaderboardLandingContent from "@/content/LeaderboardLandingContent";
import { fetchLeaderboardBoards } from "@/lib/api/leaderboard";

export const metadata: Metadata = {
  title: "Leaderboards · Axiom Aquatics",
  description:
    "See the fastest meet swims from Coach Jason Guzman's swimmers in Irvine, by event and age group.",
  alternates: { canonical: "/leaderboard" },
};

export default async function LeaderboardPage() {
  const data = await fetchLeaderboardBoards();
  return <LeaderboardLandingContent boards={data?.boards ?? null} />;
}
