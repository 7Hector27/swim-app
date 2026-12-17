"use server";

import type {
  CoachHouseholdSearchResponse,
  GenerateClaimLinkResponse,
} from "@swim-app/shared";
import { GenerateClaimLinkResponseSchema } from "@swim-app/shared";

import { fetchCoachHouseholds } from "@/lib/api/coachBooking";
import { loadError, type LoadResult } from "@/lib/loadResult";
import { createClient } from "@/lib/supabase/server";

type Result = { ok: true } | { ok: false; message: string };
type GenerateResult =
  | { ok: true; data: GenerateClaimLinkResponse }
  | { ok: false; message: string };

// Search picker — reuses GET /coach/households with the same `q` param and
// 2-char minimum the coach booking flow uses. Returns LoadResult so the
// picker can distinguish a 5xx from a legitimately empty match set.
export async function searchHouseholdsForLinkAction(
  q: string,
): Promise<LoadResult<CoachHouseholdSearchResponse>> {
  const token = await getToken();
  if (!token) return loadError("server");
  return fetchCoachHouseholds(token, { q });
}

async function getToken(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function linkCoachSwimmer(
  swimmerId: string,
  householdId: string,
): Promise<Result> {
  const token = await getToken();
  if (!token) return { ok: false, message: "Session expired. Sign in again." };
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${swimmerId}/link`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ householdId }),
      },
    );
    if (response.status === 204) return { ok: true };
    if (response.status === 409) return { ok: false, message: "This swimmer is already linked." };
    if (response.status === 422) return { ok: false, message: "That household could not be found." };
    if (response.status === 404) return { ok: false, message: "Swimmer not found." };
    if (response.status === 403) return { ok: false, message: "You do not have permission." };
    return { ok: false, message: "Could not link. Please try again." };
  } catch {
    return { ok: false, message: "Could not reach the server." };
  }
}

export async function generateClaimLink(swimmerId: string): Promise<GenerateResult> {
  const token = await getToken();
  if (!token) return { ok: false, message: "Session expired. Sign in again." };
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${swimmerId}/claim-link`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (response.status === 403) return { ok: false, message: "You do not have permission." };
    if (response.status === 404) return { ok: false, message: "Swimmer not found." };
    if (response.status === 422) return { ok: false, message: "Linked swimmers cannot have claim links." };
    if (!response.ok) return { ok: false, message: "Could not create the link. Please try again." };
    const body: unknown = await response.json();
    const parsed = GenerateClaimLinkResponseSchema.safeParse(body);
    if (!parsed.success) return { ok: false, message: "Invalid response from the server." };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, message: "Could not reach the server." };
  }
}

export async function revokeClaimLink(
  swimmerId: string,
  linkId: string,
): Promise<Result> {
  const token = await getToken();
  if (!token) return { ok: false, message: "Session expired. Sign in again." };
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${swimmerId}/claim-link/${linkId}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (response.status === 204) return { ok: true };
    if (response.status === 404) return { ok: false, message: "Link already revoked." };
    if (response.status === 403) return { ok: false, message: "You do not have permission." };
    return { ok: false, message: "Could not revoke the link. Please try again." };
  } catch {
    return { ok: false, message: "Could not reach the server." };
  }
}

export async function deleteCoachSwimmer(swimmerId: string): Promise<Result> {
  const token = await getToken();
  if (!token) return { ok: false, message: "Session expired. Sign in again." };
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${swimmerId}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (response.status === 204) return { ok: true };
    if (response.status === 422) return { ok: false, message: "Linked swimmers cannot be deleted." };
    if (response.status === 404) return { ok: false, message: "Swimmer not found." };
    if (response.status === 403) return { ok: false, message: "You do not have permission." };
    return { ok: false, message: "Could not delete. Please try again." };
  } catch {
    return { ok: false, message: "Could not reach the server." };
  }
}
