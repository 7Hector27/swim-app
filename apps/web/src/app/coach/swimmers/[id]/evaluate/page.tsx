import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { EvaluationDraftSchema, isSafeReturnTo } from "@swim-app/shared";
import type { EvaluationDraft, GetSessionResponse } from "@swim-app/shared";

import AccountInactiveScreen from "@/components/AccountInactiveScreen";
import EvaluateContent from "@/content/EvaluateContent";
import { requireAuth } from "@/lib/requireAuth";
import { fetchCoachSwimmerDetail } from "@/lib/api/coachSwimmers";
import {
  fetchScreens,
  fetchSession,
  fetchSkillCategories,
  fetchSwimmerSkills,
} from "@/lib/api/evaluations";
import { publicEnv } from "@/lib/env";

export const metadata: Metadata = {
  title: "Evaluate · Axiom Aquatics",
};

interface EvaluatePageProps {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string>>;
}

export default async function EvaluatePage({ params, searchParams }: EvaluatePageProps) {
  const [auth, { id }, resolvedSearchParams] = await Promise.all([
    requireAuth(),
    params,
    searchParams ?? Promise.resolve({}),
  ]);
  if (!auth) return <AccountInactiveScreen />;

  const [swimmerResult, screensResult, skillsResult, categoriesResult] = await Promise.all([
    fetchCoachSwimmerDetail(id, auth.accessToken),
    fetchScreens(auth.accessToken),
    fetchSwimmerSkills(id, auth.accessToken),
    fetchSkillCategories(auth.accessToken),
  ]);

  if (!swimmerResult.ok) {
    if (swimmerResult.status === 404) notFound();
    if (swimmerResult.status === 403) redirect("/dashboard");
    throw new Error(`Failed to load swimmer (status ${swimmerResult.status})`);
  }
  if (!screensResult.ok) {
    throw new Error(`Failed to load screens (status ${screensResult.status})`);
  }
  // Write page — Jason is about to grade this swimmer. If prev grades don't
  // load, the "previous grade" chips on every skill card would be wrong
  // (every skill would read "New"), which would quietly mislead the entry.
  // Throw so the error boundary renders rather than rendering the form on
  // top of missing context.
  if (!skillsResult.ok) {
    throw new Error(`Failed to load prior skills (status ${skillsResult.status})`);
  }
  const prevGrades = skillsResult.data.grades;

  const resolvedParams = resolvedSearchParams as Record<string, string | undefined>;
  const resumeDraftId = resolvedParams["resumeDraft"];
  let resumeDraft: EvaluationDraft | undefined;
  if (resumeDraftId) {
    const draftRes = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/drafts/${resumeDraftId}`, {
      headers: { Authorization: `Bearer ${auth.accessToken}` },
      cache: "no-store",
    });
    if (draftRes.ok) {
      const data: unknown = await draftRes.json().catch(() => null);
      const parsed = EvaluationDraftSchema.safeParse(data);
      if (parsed.success) resumeDraft = parsed.data;
    }
  }

  // Edit mode (ADR 032): ?editSession=<id> pre-fills the form from the
  // target session. A sanitized ?returnTo deep-links back to the caller
  // after a successful PATCH. ?skill=<slug> still scrolls to that skill.
  const editSessionId = resolvedParams["editSession"];
  let editSession: GetSessionResponse | undefined;
  if (editSessionId) {
    const result = await fetchSession(editSessionId, auth.accessToken);
    if (!result.ok) {
      if (result.status === 404 || result.status === 403) notFound();
      throw new Error(`Failed to load session for edit (status ${result.status})`);
    }
    if (result.data.swimmerId !== id) {
      // Session belongs to a different swimmer; treat as not found.
      notFound();
    }
    editSession = result.data;
  }

  const returnToParam = resolvedParams["returnTo"] ?? null;
  // Mirror the signup sanitizer. Falls back to the swimmer page when the
  // param is missing, unsafe, or decode-fails.
  const safeReturnTo =
    returnToParam && isSafeReturnTo(returnToParam, publicEnv.siteUrl)
      ? returnToParam
      : `/coach/swimmers/${id}`;

  // ?lessonId=<uuid> deep-link from CoachLessonRow / lesson detail.
  // Only accept strict UUID shape; anything else silently drops to
  // null so a bad URL doesn't make the server reject every save.
  const lessonIdParam = resolvedParams["lessonId"];
  const initialLessonId =
    lessonIdParam && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(lessonIdParam)
      ? lessonIdParam
      : null;

  return (
    <EvaluateContent
      swimmer={swimmerResult.swimmer}
      screens={screensResult.screens}
      prevGrades={prevGrades}
      {...(resumeDraft !== undefined && { resumeDraft })}
      {...(editSession !== undefined && { editSession })}
      {...(categoriesResult.ok && { categories: categoriesResult.categories })}
      returnTo={safeReturnTo}
      initialLessonId={initialLessonId}
    />
  );
}
