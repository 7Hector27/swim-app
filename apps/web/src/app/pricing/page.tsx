import type { Metadata } from "next";

import PricingContent from "@/content/PricingContent";
import { fetchMe } from "@/lib/api/me";

export const metadata: Metadata = {
  title: "Pricing · Axiom Aquatics",
  description:
    "Private swim lesson rates and packages. Pay per lesson or save with a package. Siblings can share a lesson.",
};

export default async function PricingPage() {
  // Public page — anyone can view, no gating. Only read `me` to pick the
  // right destination for the final Book CTA (same logic as the hero).
  const me = await fetchMe();
  const isAuthenticatedParent = me.ok && me.profile.role === "parent";

  return <PricingContent isAuthenticatedParent={isAuthenticatedParent} />;
}
