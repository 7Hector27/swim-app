import type { MetadataRoute } from "next";

import { fetchLeaderboardSummary } from "@/lib/api/leaderboard";
import { publicEnv } from "@/lib/env";
import { isIndexableDeployment, PUBLIC_PATHS } from "@/lib/searchIndexing";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!isIndexableDeployment(process.env.NEXT_PUBLIC_APP_ENV)) return [];

  // Listed only while a board is public, matching the nav and footer links.
  const summary = await fetchLeaderboardSummary();
  const hasAnyBoard = (summary?.qualifying ?? []).length > 0;
  const paths = hasAnyBoard ? [...PUBLIC_PATHS, "/leaderboard"] : PUBLIC_PATHS;

  return paths.map((path) => ({ url: new URL(path, publicEnv.siteUrl).href }));
}
