import type { Metadata } from "next";

import InviteContent from "@/content/InviteContent";
import { getInviteStatus } from "@/lib/api/invites";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Join household · Axiom Aquatics",
  // Prevents the token in the URL from leaking to third-party origins via the
  // Referer header.  Sets <meta name="referrer" content="no-referrer">.
  referrer: "no-referrer",
};

interface Props {
  params: Promise<{ token: string }>;
}

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export default async function InvitePage({ params }: Props) {
  const { token } = await params;

  if (!TOKEN_RE.test(token)) {
    return (
      <InviteContent
        status="not_found"
        householdName=""
        token={token}
        isSignedIn={false}
      />
    );
  }

  const inviteData = await getInviteStatus(token);
  if (!inviteData) {
    return (
      <InviteContent
        status="not_found"
        householdName=""
        token={token}
        isSignedIn={false}
      />
    );
  }

  // Check auth so the client can render the right CTAs: signed-in users see
  // "Join <household>", signed-out users see Create account / Log in both
  // carrying returnTo=/invite/<token>. Unlike the earlier page, signed-out
  // users with a pending invite are no longer server-redirected to /signup —
  // the client surfaces both auth options directly on the invite card.
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const isSignedIn = Boolean(data);

  return (
    <InviteContent
      status={inviteData.status}
      householdName={inviteData.householdName ?? ""}
      token={token}
      isSignedIn={isSignedIn}
    />
  );
}
