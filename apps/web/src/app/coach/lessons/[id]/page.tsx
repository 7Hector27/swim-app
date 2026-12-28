import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import AccountInactiveScreen from "@/components/AccountInactiveScreen";
import CoachLessonDetailContent from "@/content/CoachLessonDetailContent";
import { requireAuth } from "@/lib/requireAuth";
import { fetchCoachLesson, fetchLessonNotes } from "@/lib/api/lessons";
import { fetchSkillCategories } from "@/lib/api/evaluations";

export const metadata: Metadata = {
  title: "Lesson · Axiom Aquatics",
};

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ action?: string }>;
}

export default async function CoachLessonPage({ params, searchParams }: PageProps) {
  const [auth, { id }, { action }] = await Promise.all([requireAuth(), params, searchParams]);
  if (!auth) return <AccountInactiveScreen />;
  if (auth.profile.role !== "coach") redirect("/dashboard");

  // Lesson fetch runs first — a 404 should short-circuit so the notes +
  // categories fetches don't do extra work against a lesson that isn't
  // visible to the coach.
  const lessonResult = await fetchCoachLesson(auth.accessToken, id);
  if (!lessonResult.ok) {
    if (lessonResult.status === 404) notFound();
    throw new Error(`Failed to load lesson (status ${lessonResult.status})`);
  }
  const [notesResult, categoriesResult] = await Promise.all([
    fetchLessonNotes(auth.accessToken, id),
    fetchSkillCategories(auth.accessToken),
  ]);
  // Notes are secondary — the lesson detail is the primary data. Pass as a
  // SectionResult so the content component renders InlineError when the load
  // fails, instead of collapsing to an empty notes list.
  const notes = notesResult.ok ? { ok: true as const, data: notesResult.data } : { ok: false as const };
  // Categories feed the AddNoteForm's skill select. A failed fetch isn't
  // a reason to break the page — the select just hides.
  const categories = categoriesResult.ok ? categoriesResult.categories : undefined;

  // ADR 036 Phase 8 Part B Stop 3 piece 12 (animation audit #3): the
  // approve / decline / no-show server actions redirect back to this
  // page with ?action=<kind>. Normalize + thread the toast prop so
  // the content component fires its one-shot bottom-anchored
  // confirmation toast after the page lands. Unknown values are
  // ignored so a stray URL param can't surface a bogus toast.
  const toastAction: "approved" | "declined" | "no_show" | undefined =
    action === "approved" || action === "declined" || action === "no_show"
      ? action
      : undefined;

  return (
    <CoachLessonDetailContent
      lesson={lessonResult.lesson}
      notes={notes}
      {...(categories !== undefined && { categories })}
      {...(toastAction !== undefined && { toastAction })}
    />
  );
}
