import type { Metadata } from "next";

import PricingContent from "@/content/PricingContent";
import { fetchMe } from "@/lib/api/me";

export const metadata: Metadata = {
  title: "Private Swim Lesson Prices in Irvine | Axiom Aquatics",
  description:
    "Private swim lessons in Irvine from $60 for a 30-minute lesson. See prices for one swimmer or siblings, and save 10% or 20% with a package.",
  alternates: { canonical: "/pricing" },
};

export default async function PricingPage() {
  // Public page — anyone can view, no gating. Only read `me` to pick the
  // right destination for the final Book CTA (same logic as the hero).
  const me = await fetchMe();
  const isAuthenticatedParent = me.ok && me.profile.role === "parent";

  return <PricingContent isAuthenticatedParent={isAuthenticatedParent} />;
}
