import type { Metadata } from "next";
import {
  CourseSchema,
  SexSchema,
  TimesBoardLeagueFilterSchema,
  type Course,
  type Sex,
} from "@swim-app/shared";

import CoachMeetsContent from "@/content/CoachMeetsContent";
import { requireAuth } from "@/lib/requireAuth";
import { fetchMeets } from "@/lib/api/meets";
import { fetchCoachTimesBoard } from "@/lib/api/coachTimesBoard";
import {
  fetchCoachStandardsGrid,
  fetchCoachStandardsSets,
} from "@/lib/api/coachStandards";
import { fetchLeaderboardSummary } from "@/lib/api/leaderboard";

export const metadata: Metadata = {
  title: "Meets · Axiom Aquatics",
};

interface CoachMeetsPageProps {
  searchParams: Promise<{
    tab?: string | string[];
    league?: string | string[];
    set?: string | string[];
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

export default async function CoachMeetsPage({ searchParams }: CoachMeetsPageProps) {
  const auth = await requireAuth();
  if (!auth) return null;

  const resolved = await searchParams;

  const leagueRaw = pickScalar(resolved.league);
  const leagueParsed = leagueRaw ? TimesBoardLeagueFilterSchema.safeParse(leagueRaw) : null;
  const setKey = pickScalar(resolved.set);
  const timesQuery = {
    ...(leagueParsed?.success && { league: leagueParsed.data }),
    ...(setKey !== undefined && { set: setKey }),
  };

  // Fire all four fetches in parallel. Only meets is required (throws to
  // the error boundary); the other three return soft-failure envelopes so
  // one tab failing doesn't take the page down — each panel owns its
  // inline "Couldn't load" state.
  const [meetsResult, timesResult, setsResult, summary] = await Promise.all([
    fetchMeets(auth.accessToken),
    fetchCoachTimesBoard(auth.accessToken, timesQuery),
    fetchCoachStandardsSets(auth.accessToken),
    fetchLeaderboardSummary(),
  ]);

  if (!meetsResult.ok) {
    throw new Error(`Failed to load meets (${meetsResult.status})`);
  }

  // Resolve Cuts filters against the first available set. Course + age
  // group + sex each fall back to a stable default when the query param
  // is missing or invalid, so a bare /coach/meets?tab=cuts visit renders
  // a sensible initial slice. (Lifted from the old /coach/standards page.)
  const setId =
    setsResult.ok && setsResult.data.sets.length > 0
      ? (pickScalar(resolved.setId) ?? setsResult.data.sets[0]!.id)
      : null;
  const activeSet =
    setsResult.ok && setId !== null
      ? setsResult.data.sets.find((set) => set.id === setId) ??
        setsResult.data.sets[0]!
      : null;

  const courseParsed = CourseSchema.safeParse(pickScalar(resolved.course));
  const course: Course =
    courseParsed.success && activeSet?.availableCourses.includes(courseParsed.data)
      ? courseParsed.data
      : (activeSet?.availableCourses[0] ?? "scy");

  const ageGroupId =
    activeSet !== null
      ? (pickScalar(resolved.ageGroupId) ??
          activeSet.ageGroups[0]?.id ??
          null)
      : null;

  const sexParsed = SexSchema.safeParse(pickScalar(resolved.sex));
  const sex: Sex = sexParsed.success ? sexParsed.data : "female";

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
    <CoachMeetsContent
      meets={meetsResult.meets}
      times={{ result: timesResult }}
      cuts={{
        setsResult,
        gridResult,
        activeSetId: activeSet?.id ?? null,
        activeCourse: course,
        activeAgeGroupId: ageGroupId,
        activeSex: sex,
      }}
      leaderboards={{ summary }}
    />
  );
}
