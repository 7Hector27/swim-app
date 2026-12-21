import type { Metadata } from "next";
import { redirect } from "next/navigation";

import AccountPoolsContent from "@/content/AccountPoolsContent";
import { fetchParentHomePools } from "@/lib/api/households";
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

  const result = await fetchParentHomePools(auth.accessToken);
  if (!result.ok) {
    throw new Error(`Failed to load home pools (${result.reason})`);
  }

  return <AccountPoolsContent initialPools={result.data} />;
}
