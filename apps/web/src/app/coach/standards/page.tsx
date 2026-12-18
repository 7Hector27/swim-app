import type { Metadata } from "next";
import { CourseSchema, SexSchema } from "@swim-app/shared";

import CoachStandardsContent from "@/content/CoachStandardsContent";
import {
  fetchCoachStandardsGrid,
  fetchCoachStandardsSets,
} from "@/lib/api/coachStandards";
import { requireAuth } from "@/lib/requireAuth";

export const metadata: Metadata = {
  title: "Time standards · Axiom Aquatics",
};

interface CoachStandardsPageProps {
  searchParams: Promise<{
    setId?: string | string[];
    course?: string | string[];
    ageGroupId?: string | string[];
    sex?: string | string[];
  }>;
}

function pickScalar(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export default async function CoachStandardsPage({ searchParams }: CoachStandardsPageProps) {
  const auth = await requireAuth();
  if (!auth) return null;

  const resolvedSearchParams = await searchParams;
  const setsResult = await fetchCoachStandardsSets(auth.accessToken);

  // Resolve filters against the first set the API returns. The API orders
  // sets by `name`; USA Swimming lands first in the Phase 1 data. Course
  // + age group + sex each fall back to a stable default when the query
  // param is missing or invalid, so a bare /coach/standards visit renders
  // a sensible initial slice.
  const setId =
    setsResult.ok && setsResult.data.sets.length > 0
      ? (pickScalar(resolvedSearchParams.setId) ?? setsResult.data.sets[0]!.id)
      : null;
  const activeSet =
    setsResult.ok && setId !== null
      ? setsResult.data.sets.find((set) => set.id === setId) ??
        setsResult.data.sets[0]!
      : null;

  const courseParsed = CourseSchema.safeParse(pickScalar(resolvedSearchParams.course));
  const course =
    courseParsed.success && activeSet?.availableCourses.includes(courseParsed.data)
      ? courseParsed.data
      : (activeSet?.availableCourses[0] ?? "scy");

  const ageGroupId =
    activeSet !== null
      ? (pickScalar(resolvedSearchParams.ageGroupId) ??
          activeSet.ageGroups[0]?.id ??
          null)
      : null;

  const sexParsed = SexSchema.safeParse(pickScalar(resolvedSearchParams.sex));
  const sex = sexParsed.success ? sexParsed.data : "female";

  const gridResult =
    activeSet !== null && ageGroupId !== null
      ? await fetchCoachStandardsGrid(auth.accessToken, {
          setId: activeSet.id,
          course,
          ageGroupId,
          sex,
        })
      : null;

  return (
    <CoachStandardsContent
      setsResult={setsResult}
      gridResult={gridResult}
      activeSetId={activeSet?.id ?? null}
      activeCourse={course}
      activeAgeGroupId={ageGroupId}
      activeSex={sex}
    />
  );
}
