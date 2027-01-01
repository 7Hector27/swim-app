import type { Metadata } from "next";
import { redirect } from "next/navigation";

import type { MissingPolicyAcceptancesResponse } from "@swim-app/shared";

import PolicyUpdatedContent from "@/content/PolicyUpdatedContent";
import { endExpiredSession } from "@/lib/endExpiredSession";
import { publicEnv } from "@/lib/env";
import { policyReturnPath } from "@/lib/policyReturnPath";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "We've updated our policies · Axiom Aquatics",
};

// The interstitial a parent lands on when a gated write
// (POST /lessons, POST /lessons/batch, POST /payments/checkout-session)
// returned 409 policy_acceptance_required. The client caller's redirect
// carries the original path as `?next=`.
//
// If the caller somehow lands here without any stale policies — direct
// link, stale tab, race between accept + reload — bounce straight back
// to `?next=` (or /dashboard if that's missing/unsafe) so the parent
// doesn't see a stray "accept nothing" screen.
export default async function PolicyUpdatedPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const next = policyReturnPath(params.next, publicEnv.siteUrl);

  const supabase = await createClient();
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) {
    const returnTo = `/policy-updated?next=${encodeURIComponent(next)}`;
    redirect(`/login?returnTo=${encodeURIComponent(returnTo)}`);
  }

  const response = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/me/policies/missing`,
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    },
  );
  if (response.status === 401) return endExpiredSession();
  // An inactive account sees its own screen there.
  if (response.status === 403) redirect("/dashboard");
  // Going back to `next` would only send them here again, so show the error page.
  if (!response.ok) throw new Error(`Failed to load policies (status ${response.status})`);
  const json = (await response.json()) as MissingPolicyAcceptancesResponse;
  if (json.missing.length === 0) {
    redirect(next);
  }

  return (
    <PolicyUpdatedContent
      missing={json.missing}
      next={next}
      siteUrl={publicEnv.siteUrl}
    />
  );
}
