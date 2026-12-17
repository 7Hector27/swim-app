import {
  ClaimPreviewResponseSchema,
  GenerateClaimLinkResponseSchema,
  ListClaimLinkResponseSchema,
  type ClaimPreviewResponse,
  type GenerateClaimLinkResponse,
  type ListClaimLinkResponse,
} from "@swim-app/shared";

export async function fetchCoachClaimLink(
  swimmerId: string,
  accessToken: string,
): Promise<ListClaimLinkResponse | null> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${swimmerId}/claim-link`,
      { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
    );
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const parsed = ListClaimLinkResponseSchema.safeParse(body);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function getClaimPreview(
  token: string,
): Promise<ClaimPreviewResponse | null> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/claim/${token}`,
      { cache: "no-store" },
    );
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const parsed = ClaimPreviewResponseSchema.safeParse(body);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// Used by the shared `GenerateClaimLinkResponse` validation in the client
// `generate` server action.
export const GenerateClaimLinkResponseClientSchema = GenerateClaimLinkResponseSchema;
export type GenerateClaimLinkResponseClient = GenerateClaimLinkResponse;
