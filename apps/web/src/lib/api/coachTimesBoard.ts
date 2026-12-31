import {
  CoachTimesBoardResponseSchema,
  type CoachTimesBoardQuery,
  type CoachTimesBoardResponse,
} from "@swim-app/shared";

export type FetchCoachTimesBoardResult =
  | { ok: true; data: CoachTimesBoardResponse }
  | { ok: false; status: number };

// Server-side fetcher for the Times tab of /coach/meets. Returns a
// soft-failure shape so the panel can render an inline error instead of
// taking the whole page down.
export async function fetchCoachTimesBoard(
  accessToken: string,
  query: CoachTimesBoardQuery = {},
): Promise<FetchCoachTimesBoardResult> {
  try {
    const params = new URLSearchParams();
    if (query.league !== undefined) params.set("league", query.league);
    if (query.set !== undefined) params.set("set", query.set);
    if (query.range !== undefined) params.set("range", query.range);
    const suffix = params.toString().length > 0 ? `?${params.toString()}` : "";
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/times-board${suffix}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      },
    );
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = CoachTimesBoardResponseSchema.safeParse(body);
    if (!parsed.success) {
      return { ok: false, status: 500 };
    }
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 500 };
  }
}
