"use server";

import type {
  ApproveParentHomePoolBody,
  RejectParentHomePoolBody,
} from "@swim-app/shared";

import {
  approveCoachFamilyHomePool,
  rejectCoachFamilyHomePool,
  type CoachHomePoolMutationResult,
} from "@/lib/api/coachHouseholds";
import { createClient } from "@/lib/supabase/server";

// Dashboard-local wrappers that reuse the same approve/reject API
// calls the coach family detail page uses (ADR 044). Living here
// keeps the dashboard card self-contained while letting both surfaces
// flow through the single server endpoint.
async function getAccessToken(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function approvePoolRequestAction(
  householdId: string,
  poolId: string,
  body: ApproveParentHomePoolBody = {},
): Promise<CoachHomePoolMutationResult> {
  const accessToken = await getAccessToken();
  if (!accessToken) return { kind: "error", message: "Please sign in and try again." };
  return approveCoachFamilyHomePool(accessToken, householdId, poolId, body);
}

export async function rejectPoolRequestAction(
  householdId: string,
  poolId: string,
  body: RejectParentHomePoolBody,
): Promise<CoachHomePoolMutationResult> {
  const accessToken = await getAccessToken();
  if (!accessToken) return { kind: "error", message: "Please sign in and try again." };
  return rejectCoachFamilyHomePool(accessToken, householdId, poolId, body);
}
