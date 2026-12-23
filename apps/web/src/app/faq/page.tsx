import type { Metadata } from "next";

import FaqContent from "@/content/FaqContent";

export const metadata: Metadata = {
  title: "FAQ · Axiom Aquatics",
  description:
    "Answers about lessons, pricing, progress and getting ready, from Coach Jason.",
};

export default function FaqPage() {
  return <FaqContent />;
}
