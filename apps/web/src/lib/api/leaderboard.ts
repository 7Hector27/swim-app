import {
  CoachLeaderboardBoardsResponseSchema,
  LeaderboardSummarySchema,
  PublicLeaderboardBoardsResponseSchema,
  type CoachLeaderboardBoardsResponse,
  type LeaderboardSummary,
  type PublicLeaderboardBoardsResponse,
} from "@swim-app/shared";

export async function fetchLeaderboardSummary(): Promise<LeaderboardSummary | null> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/leaderboard/summary`, {
      next: { revalidate: 60 },
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const parsed = LeaderboardSummarySchema.safeParse(body);
    if (!parsed.success) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

// Every public list. Cached for a minute like the summary, so the homepage
// doesn't hit the API on each visit.
export async function fetchLeaderboardBoards(): Promise<PublicLeaderboardBoardsResponse | null> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/leaderboard/boards`, {
      next: { revalidate: 60 },
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const parsed = PublicLeaderboardBoardsResponseSchema.safeParse(body);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function fetchCoachLeaderboardBoards(
  accessToken: string,
): Promise<CoachLeaderboardBoardsResponse | null> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/leaderboard/boards`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const parsed = CoachLeaderboardBoardsResponseSchema.safeParse(body);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
