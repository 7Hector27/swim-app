import type { Metadata } from "next";

import NotFoundContent from "@/content/NotFoundContent";
import { fetchLeaderboardSummary } from "@/lib/api/leaderboard";
import { fetchHousehold } from "@/lib/api/households";
import { fetchMe } from "@/lib/api/me";
import { NOT_FOUND_TITLE } from "@/lib/notFoundTitle";
import { siteLinks } from "@/lib/siteLinks";

// Next.js adds the noindex tag to this page itself.
export const metadata: Metadata = {
  title: NOT_FOUND_TITLE,
};

// Only an owner or manager can book. If we can't tell, don't offer it.
async function canParentBook(accessToken: string): Promise<boolean> {
  const result = await fetchHousehold(accessToken);
  if (!result.ok || result.household === null) return false;
  return result.household.myRole === "owner" || result.household.myRole === "manager";
}

export default async function NotFound() {
  const [meResult, summary] = await Promise.all([fetchMe(), fetchLeaderboardSummary()]);
  const role = meResult.ok ? meResult.profile.role : null;
  const canBook =
    meResult.ok && role === "parent" ? await canParentBook(meResult.accessToken) : true;
  const bookHref =
    role === "coach"
      ? "/coach/book"
      : role === "parent"
        ? "/dashboard/book"
        : (siteLinks.booking ?? "/signup");
  const secondLink = canBook
    ? { label: "Book a lesson", href: bookHref }
    : { label: "See your lessons", href: "/dashboard/lessons" };

  return (
    <NotFoundContent
      secondLink={secondLink}
      hasAnyBoard={(summary?.qualifying ?? []).length > 0}
    />
  );
}
