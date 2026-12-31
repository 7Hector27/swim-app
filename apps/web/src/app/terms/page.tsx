import type { Metadata } from "next";

import TermsContent from "@/content/TermsContent";

export const metadata: Metadata = {
  title: "Terms of Service · Axiom Aquatics",
  description:
    "The terms for using Axiom Aquatics to book private swim lessons in Irvine.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return <TermsContent />;
}
