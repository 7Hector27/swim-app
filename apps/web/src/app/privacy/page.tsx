import type { Metadata } from "next";

import PrivacyContent from "@/content/PrivacyContent";

export const metadata: Metadata = {
  title: "Privacy Policy · Axiom Aquatics",
  description:
    "How Axiom Aquatics collects, uses and protects your family's information.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return <PrivacyContent />;
}
