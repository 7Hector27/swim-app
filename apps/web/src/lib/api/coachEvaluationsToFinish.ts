import {
  EvaluationsToFinishResponseSchema,
  type EvaluationsToFinishResponse,
} from "@swim-app/shared";

import { loadError, loadOk, type LoadResult } from "@/lib/loadResult";

export async function fetchCoachEvaluationsToFinish(
  accessToken: string,
  // Only this swimmer's lessons. Everyone's when left out.
  swimmerId?: string,
): Promise<LoadResult<EvaluationsToFinishResponse>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/evaluations-to-finish${swimmerId === undefined ? "" : `?swimmerId=${swimmerId}`}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      },
    );
    if (!response.ok) return loadError("server");
    const parsed = EvaluationsToFinishResponseSchema.safeParse(await response.json());
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}
