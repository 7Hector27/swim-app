import type { Metadata } from "next";

import SignupContent from "@/content/SignupContent";
import {
  PAYMENTS_REFUND_VERSION,
  PRIVACY_VERSION,
  TERMS_VERSION,
} from "@swim-app/shared";

export const metadata: Metadata = {
  title: "Create account · Axiom Aquatics",
};

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string }>;
}) {
  // Logged-in users are redirected to /dashboard by middleware (updateSession)
  // before this page renders.
  const params = await searchParams;
  return (
    <SignupContent
      termsVersion={TERMS_VERSION}
      privacyVersion={PRIVACY_VERSION}
      paymentsRefundVersion={PAYMENTS_REFUND_VERSION}
      {...(params.returnTo !== undefined && { returnTo: params.returnTo })}
    />
  );
}
