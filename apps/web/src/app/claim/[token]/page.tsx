import type { Metadata } from "next";
import { redirect } from "next/navigation";

import ClaimContent from "@/content/ClaimContent";
import { getClaimPreview } from "@/lib/api/claimLinks";
import { fetchHousehold } from "@/lib/api/households";
import { requireAuth } from "@/lib/requireAuth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Claim swimmer · Axiom Aquatics",
  // Prevents the token in the URL from leaking to third-party origins via
  // the Referer header. Sets <meta name="referrer" content="no-referrer">.
  referrer: "no-referrer",
};

interface Props {
  params: Promise<{ token: string }>;
}

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export default async function ClaimPage({ params }: Props) {
  const { token } = await params;

  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const isSignedIn = Boolean(claimsData);

  if (!TOKEN_RE.test(token)) {
    return (
      <ClaimContent status="not_found" token={token} isSignedIn={isSignedIn} />
    );
  }

  const preview = await getClaimPreview(token);
  if (!preview) {
    return (
      <ClaimContent status="not_found" token={token} isSignedIn={isSignedIn} />
    );
  }

  // Redirect unauthenticated users to sign up — but only for pending
  // links. Expired / revoked / accepted render a message to anyone, same
  // as the household invite flow.
  let householdRole: "owner" | "manager" | "viewer" | null = null;
  if (preview.status === "pending") {
    if (!isSignedIn) {
      redirect(`/signup?returnTo=/claim/${token}`);
    }
    // Resolve the role so the public-visibility checkbox renders only for
    // owners, with the manager info line beneath. Viewers see no public
    // affordance; the accept endpoint rejects them with 403 regardless.
    const auth = await requireAuth();
    if (auth) {
      const householdResult = await fetchHousehold(auth.accessToken);
      if (householdResult.ok && householdResult.household) {
        householdRole = householdResult.household.myRole;
      }
    }
  }

  return (
    <ClaimContent
      status={preview.status}
      preview={preview}
      token={token}
      isSignedIn={isSignedIn}
      householdRole={householdRole}
    />
  );
}
