import type { Metadata } from "next";
import {
  TimesBoardLeagueFilterSchema,
  TimesBoardRangeSchema,
  todayLA,
} from "@swim-app/shared";

import CoachMeetsContent from "@/content/CoachMeetsContent";
import {
  currentSets,
  resolveCutsSelection,
  type CutsPanelProps,
  type CutsResult,
} from "@/content/CoachMeetsContent/cutsHelpers";
import { requireAuth } from "@/lib/requireAuth";
import { fetchMeets } from "@/lib/api/meets";
import { fetchCoachTimesBoard } from "@/lib/api/coachTimesBoard";
import {
  fetchCoachStandardsByAgeGroup,
  fetchCoachStandardsGrid,
  fetchCoachStandardsSets,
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
    range?: string | string[];
    course?: string | string[];
    ageGroup?: string | string[];
    sex?: string | string[];
  }>;
}

function pickScalar(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

// The cut times depend on the sets, so they load one after the other, side by side
// with the other tabs' data.
async function loadCuts(
  accessToken: string,
  wanted: Parameters<typeof resolveCutsSelection>[1],
): Promise<CutsPanelProps> {
  const loaded = await fetchCoachStandardsSets(accessToken);
  const setsResult = loaded.ok
    ? { ...loaded, data: { sets: currentSets(loaded.data.sets, todayLA()) } }
    : loaded;
  const selection = setsResult.ok
    ? resolveCutsSelection(setsResult.data.sets, wanted)
    : null;
  if (selection === null) return { setsResult, shown: null };

  const { set, course, ageGroup, sex } = selection;
  const cuts: CutsResult =
    set.kind === "qualifying"
      ? {
          kind: "qualifying",
          result: await fetchCoachStandardsByAgeGroup(accessToken, {
            setId: set.id,
            course,
          }),
        }
      : {
          kind: "levels",
          result: await fetchCoachStandardsGrid(accessToken, {
            setId: set.id,
            course,
            ageGroupId: ageGroup.standard.id,
            sex,
          }),
        };
  return { setsResult, shown: { selection, cuts } };
}

export default async function CoachMeetsPage({ searchParams }: CoachMeetsPageProps) {
  const auth = await requireAuth();
  if (!auth) return null;

  const resolved = await searchParams;

  const league = TimesBoardLeagueFilterSchema.safeParse(pickScalar(resolved.league)).data;
  const range = TimesBoardRangeSchema.safeParse(pickScalar(resolved.range)).data;
  // The Times and Cuts tabs share one cut set.
  const setKey = pickScalar(resolved.set);

  // Fire all four datasets in parallel. Only meets is required (throws to
  // the error boundary); the other three return soft-failure envelopes so
  // one tab failing doesn't take the page down — each panel owns its
  // inline "Couldn't load" state.
  const [meetsResult, timesResult, cuts, leaderboards] = await Promise.all([
    fetchMeets(auth.accessToken),
    fetchCoachTimesBoard(auth.accessToken, {
      ...(league !== undefined && { league }),
      ...(range !== undefined && { range }),
      ...(setKey !== undefined && setKey !== "" && { set: setKey }),
    }),
    loadCuts(auth.accessToken, {
      set: setKey,
      ageGroup: pickScalar(resolved.ageGroup),
      course: pickScalar(resolved.course),
      sex: pickScalar(resolved.sex),
    }),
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
      cuts={cuts}
      leaderboards={leaderboards}
    />
  );
}
