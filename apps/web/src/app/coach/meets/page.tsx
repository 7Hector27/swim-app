import type { Metadata } from "next";
import {
  CourseSchema,
  SexSchema,
  TimesBoardLeagueFilterSchema,
  todayLA,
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
  type FetchCoachStandardsGridResult,
  type FetchCoachStandardsSetsResult,
} from "@/lib/api/coachStandards";
import { fetchCoachLeaderboardBoards } from "@/lib/api/leaderboard";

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

interface CutsResolution {
  setsResult: FetchCoachStandardsSetsResult;
  gridResult: FetchCoachStandardsGridResult | null;
  activeSetId: string | null;
  activeCourse: Course;
  activeAgeGroupId: string | null;
  activeSex: Sex;
}

function pickScalar(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

// Fetch the standards sets, then chain the grid fetch off it so the whole
// cuts pipeline runs in parallel with the other three top-level fetches
// via a single Promise.all slot. If sets is unavailable the grid fetch is
// skipped and the caller shows the panel's inline "Couldn't load" state.
async function resolveCutsState(
  accessToken: string,
  resolved: {
    setId?: string | string[];
    course?: string | string[];
    ageGroupId?: string | string[];
    sex?: string | string[];
  },
): Promise<CutsResolution> {
  const setsResult = await fetchCoachStandardsSets(accessToken);

  const sexParsed = SexSchema.safeParse(pickScalar(resolved.sex));
  const sexFallback: Sex = sexParsed.success ? sexParsed.data : "female";

  if (!setsResult.ok || setsResult.data.sets.length === 0) {
    const courseParsed = CourseSchema.safeParse(pickScalar(resolved.course));
    return {
      setsResult,
      gridResult: null,
      activeSetId: null,
      activeCourse: courseParsed.success ? courseParsed.data : "scy",
      activeAgeGroupId: null,
      activeSex: sexFallback,
    };
  }

  const setId = pickScalar(resolved.setId) ?? setsResult.data.sets[0]!.id;
  const activeSet =
    setsResult.data.sets.find((set) => set.id === setId) ??
    setsResult.data.sets[0]!;

  const courseParsed = CourseSchema.safeParse(pickScalar(resolved.course));
  const course: Course =
    courseParsed.success && activeSet.availableCourses.includes(courseParsed.data)
      ? courseParsed.data
      : (activeSet.availableCourses[0] ?? "scy");

  const ageGroupId =
    pickScalar(resolved.ageGroupId) ?? activeSet.ageGroups[0]?.id ?? null;

  const gridResult =
    ageGroupId !== null
      ? await fetchCoachStandardsGrid(accessToken, {
          setId: activeSet.id,
          course,
          ageGroupId,
          sex: sexFallback,
        })
      : null;

  return {
    setsResult,
    gridResult,
    activeSetId: activeSet.id,
    activeCourse: course,
    activeAgeGroupId: ageGroupId,
    activeSex: sexFallback,
  };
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

  // Fire all four datasets in parallel. Only meets is required (throws to
  // the error boundary); the other three return soft-failure envelopes so
  // one tab failing doesn't take the page down — each panel owns its
  // inline "Couldn't load" state. resolveCutsState chains sets → grid so
  // the cuts pipeline runs in parallel with the other three rather than
  // serially after them.
  const [meetsResult, timesResult, cutsState, leaderboards] = await Promise.all([
    fetchMeets(auth.accessToken),
    fetchCoachTimesBoard(auth.accessToken, timesQuery),
    resolveCutsState(auth.accessToken, resolved),
    fetchCoachLeaderboardBoards(auth.accessToken),
  ]);

  if (!meetsResult.ok) {
    throw new Error(`Failed to load meets (${meetsResult.status})`);
  }

  return (
    <CoachMeetsContent
      meets={meetsResult.meets}
      todayIso={todayLA()}
      times={{ result: timesResult }}
      cuts={{
        setsResult: cutsState.setsResult,
        gridResult: cutsState.gridResult,
        activeSetId: cutsState.activeSetId,
        activeCourse: cutsState.activeCourse,
        activeAgeGroupId: cutsState.activeAgeGroupId,
        activeSex: cutsState.activeSex,
      }}
      leaderboards={leaderboards}
    />
  );
}
