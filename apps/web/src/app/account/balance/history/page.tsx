import type { Metadata } from "next";
import { redirect } from "next/navigation";

import BalanceViewerNotice from "@/components/BalanceViewerNotice";
import BalanceHistoryContent from "@/content/BalanceHistoryContent";
import { fetchBalance, fetchBalanceHistory } from "@/lib/api/balance";
import { fetchHousehold } from "@/lib/api/households";
import { requireAuth } from "@/lib/requireAuth";

export const metadata: Metadata = {
  title: "Transaction history · Axiom Aquatics",
};

export default async function AccountBalanceHistoryPage() {
  const auth = await requireAuth();
  if (!auth) return null;
  if (auth.profile.role === "coach") redirect("/dashboard");

  const [historyPage, balance, householdResult] = await Promise.all([
    fetchBalanceHistory(auth.accessToken),
    fetchBalance(auth.accessToken),
    fetchHousehold(auth.accessToken),
  ]);

  if (householdResult.ok && householdResult.household?.myRole === "viewer") {
    return <BalanceViewerNotice />;
  }

  return (
    <BalanceHistoryContent
      initial={historyPage}
      balanceCents={balance?.balanceCents ?? null}
    />
  );
}
