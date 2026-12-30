import { AchievementsResponseSchema, type AchievementsResponse } from "@swim-app/shared";

import { loadError, loadOk, type LoadResult } from "@/lib/loadResult";

// GET /coach/swimmers/:id/achievements. Coach-only.
export async function fetchAchievements(
  swimmerId: string,
  accessToken: string,
): Promise<LoadResult<AchievementsResponse>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${swimmerId}/achievements`,
      { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
    );
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = AchievementsResponseSchema.safeParse(body);
    return parsed.success ? loadOk(parsed.data) : loadError("schema");
  } catch {
    return loadError("network");
  }
}
