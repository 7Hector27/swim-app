import type { Metadata } from "next";

import LessonsContent from "@/content/LessonsContent";
import { fetchMe } from "@/lib/api/me";

export const metadata: Metadata = {
  title: "Swim Lessons for Kids and Adults in Irvine | Axiom Aquatics",
  description:
    "One-on-one and sibling swim lessons in Irvine with Coach Jason Guzman. Ages, lesson lengths, prices and what to expect at your pool.",
  alternates: { canonical: "/lessons" },
};

export default async function LessonsPage() {
  const me = await fetchMe();
  const isAuthenticatedParent = me.ok && me.profile.role === "parent";

  return <LessonsContent isAuthenticatedParent={isAuthenticatedParent} />;
}
