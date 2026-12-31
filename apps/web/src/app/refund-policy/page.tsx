import type { Metadata } from "next";

import RefundPolicyContent from "@/content/RefundPolicyContent";

export const metadata: Metadata = {
  title: "Payments, Credit, and Refunds · Axiom Aquatics",
  description:
    "How lesson credit, packages, cancellations and refunds work at Axiom Aquatics.",
  alternates: { canonical: "/refund-policy" },
};

export default function RefundPolicyPage() {
  return <RefundPolicyContent />;
}
