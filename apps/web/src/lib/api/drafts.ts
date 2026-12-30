import { DraftsListResponseSchema, type EvaluationDraft } from "@swim-app/shared";

import { loadError, loadOk, type LoadResult } from "@/lib/loadResult";

// GET /coach/swimmers/:id/drafts. A failure must stay distinct from "no
// drafts", or the coach may start a second evaluation over an open one.
export async function fetchSwimmerDrafts(
  swimmerId: string,
  accessToken: string,
): Promise<LoadResult<EvaluationDraft[]>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${swimmerId}/drafts`,
      { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
    );
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = DraftsListResponseSchema.safeParse(body);
    return parsed.success ? loadOk(parsed.data.drafts) : loadError("schema");
  } catch {
    return loadError("network");
  }
}
