import type { Metadata } from "next";

import FaqContent from "@/content/FaqContent";
import { fetchMe } from "@/lib/api/me";

export const metadata: Metadata = {
  title: "Swim Lesson FAQ | Axiom Aquatics, Irvine",
  description:
    "Answers from Coach Jason Guzman about private swim lessons in Irvine: ages, lesson lengths, prices, cancellations and what to bring.",
  alternates: { canonical: "/faq" },
};

export default async function FaqPage() {
  const me = await fetchMe();
  const isAuthenticatedParent = me.ok && me.profile.role === "parent";

  return <FaqContent isAuthenticatedParent={isAuthenticatedParent} />;
}
