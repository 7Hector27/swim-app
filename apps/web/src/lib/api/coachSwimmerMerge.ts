import {
  MergePreviewResponseSchema,
  type MergePreviewResponse,
} from "@swim-app/shared";

export type FetchMergePreviewResult =
  | { ok: true; data: MergePreviewResponse }
  | { ok: false; status: number; code?: string };

export async function fetchMergePreview(
  sourceId: string,
  destinationId: string,
  accessToken: string,
): Promise<FetchMergePreviewResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${sourceId}/merge/preview?destinationId=${destinationId}`,
      { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
    );
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      return { ok: false, status: response.status, ...(body.error && { code: body.error }) };
    }
    const body: unknown = await response.json();
    const parsed = MergePreviewResponseSchema.safeParse(body);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}
