import { SkillInsightsResponseSchema, type SkillInsightsResponse } from "@swim-app/shared";

import { loadError, loadOk, type LoadResult } from "@/lib/loadResult";

// GET /coach/swimmers/:id/skill-insights. Coach-only.
export async function fetchSkillInsights(
  swimmerId: string,
  accessToken: string,
): Promise<LoadResult<SkillInsightsResponse>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${swimmerId}/skill-insights`,
      { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
    );
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = SkillInsightsResponseSchema.safeParse(body);
    return parsed.success ? loadOk(parsed.data) : loadError("schema");
  } catch {
    return loadError("network");
  }
}
