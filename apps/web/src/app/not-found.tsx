import type { Metadata } from "next";

import NotFoundContent from "@/content/NotFoundContent";
import { fetchLeaderboardSummary } from "@/lib/api/leaderboard";
import { fetchMe } from "@/lib/api/me";
import { siteLinks } from "@/lib/siteLinks";

// Next.js adds the noindex tag to this page itself.
export const metadata: Metadata = {
  title: "Page not found | Axiom Aquatics",
};

export default async function NotFound() {
  const [meResult, summary] = await Promise.all([fetchMe(), fetchLeaderboardSummary()]);
  const role = meResult.ok ? meResult.profile.role : null;
  const bookHref =
    role === "coach"
      ? "/coach/book"
      : role === "parent"
        ? "/dashboard/book"
        : (siteLinks.booking ?? "/signup");

  return (
    <NotFoundContent
      bookHref={bookHref}
      hasAnyBoard={(summary?.qualifying ?? []).length > 0}
    />
  );
}
