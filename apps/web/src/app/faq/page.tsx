import type { Metadata } from "next";

import FaqContent from "@/content/FaqContent";

export const metadata: Metadata = {
  title: "Swim Lesson FAQ | Axiom Aquatics, Irvine",
  description:
    "Answers from Coach Jason Guzman about private swim lessons in Irvine: ages, lesson lengths, prices, cancellations and what to bring.",
  alternates: { canonical: "/faq" },
};

export default function FaqPage() {
  return <FaqContent />;
}
