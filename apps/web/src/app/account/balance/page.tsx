import type { Metadata } from "next";
import { redirect } from "next/navigation";

import AccountBalanceContent from "@/content/AccountBalanceContent";
import BalanceViewerNotice from "@/components/BalanceViewerNotice";
import { fetchBalance, fetchBalanceHistory } from "@/lib/api/balance";
import { fetchHousehold } from "@/lib/api/households";
import { requireAuth } from "@/lib/requireAuth";

export const metadata: Metadata = {
  title: "Balance · Axiom Aquatics",
};

interface BalancePageProps {
  searchParams: Promise<{ topup?: string | string[]; resume?: string | string[] }>;
}

export default async function AccountBalancePage({ searchParams }: BalancePageProps) {
  const auth = await requireAuth();
  if (!auth) return null;
  if (auth.profile.role === "coach") redirect("/dashboard");

  const [balance, historyPage, householdResult] = await Promise.all([
    fetchBalance(auth.accessToken),
    fetchBalanceHistory(auth.accessToken),
    fetchHousehold(auth.accessToken),
  ]);

  if (householdResult.ok && householdResult.household?.myRole === "viewer") {
    return <BalanceViewerNotice />;
  }

  const resolvedParams = await searchParams;
  const topupRaw = Array.isArray(resolvedParams.topup)
    ? resolvedParams.topup[0]
    : resolvedParams.topup;
  const topupState: "success" | "cancelled" | null =
    topupRaw === "success" ? "success" : topupRaw === "cancelled" ? "cancelled" : null;

  // ADR 036 Phase 5: when the parent landed here by clicking "Buy a
  // package" on the booking insufficient-balance modal, the URL carries
  // ?resume=book. Subsequent Checkout success_urls point at
  // /dashboard/book?resume=1 so the Stripe round-trip returns the
  // parent to their pending lesson instead of back here.
  const resumeRaw = Array.isArray(resolvedParams.resume)
    ? resolvedParams.resume[0]
    : resolvedParams.resume;
  const resumeBookingReturnTo = resumeRaw === "book" ? "/dashboard/book?resume=1" : null;

  return (
    <AccountBalanceContent
      balance={balance}
      initialHistory={historyPage}
      topupState={topupState}
      resumeBookingReturnTo={resumeBookingReturnTo}
    />
  );
}
