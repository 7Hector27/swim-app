import type { Metadata } from "next";
import { redirect } from "next/navigation";

import AccountPoolsContent from "@/content/AccountPoolsContent";
import { fetchHousehold, fetchParentHomePools } from "@/lib/api/households";
import { requireAuth } from "@/lib/requireAuth";

export const metadata: Metadata = {
  title: "Home pools · Axiom Aquatics",
};

export default async function AccountPoolsPage() {
  const auth = await requireAuth();
  if (!auth) return null;
  if (auth.profile.role !== "parent") {
    redirect("/account");
  }

  const [result, householdResult] = await Promise.all([
    fetchParentHomePools(auth.accessToken),
    fetchHousehold(auth.accessToken),
  ]);
  if (!result.ok) {
    throw new Error(`Failed to load home pools (${result.reason})`);
  }

  const isViewer = householdResult.ok && householdResult.household?.myRole === "viewer";

  return <AccountPoolsContent initialPools={result.data} isViewer={isViewer} />;
}
