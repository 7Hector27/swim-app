import type { Metadata } from "next";

import LoginContent from "@/content/LoginContent";

export const metadata: Metadata = {
  title: "Sign in · Axiom Aquatics",
};

const NOTICE_MESSAGES: Record<string, string> = {
  "link-expired": "That link expired or was already used.",
  "session-expired": "You were signed out. Sign in to pick up where you left off.",
  "password-updated": "Password updated. Log in with your new password.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; returnTo?: string }>;
}) {
  // Logged-in users are redirected to /dashboard by middleware (updateSession)
  // before this page renders, so the layout is re-fetched with the live
  // session instead of serving from the router cache.
  const params = await searchParams;
  const noticeCode = params.notice ?? "";
  const notice = NOTICE_MESSAGES[noticeCode];
  const returnTo = params.returnTo;

  return (
    <LoginContent
      {...(notice !== undefined && { notice })}
      {...(returnTo !== undefined && { returnTo })}
    />
  );
}
