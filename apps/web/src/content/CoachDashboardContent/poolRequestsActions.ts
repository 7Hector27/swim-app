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
async function token(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function approvePoolRequestAction(
  householdId: string,
  poolId: string,
  body: ApproveParentHomePoolBody = {},
): Promise<CoachHomePoolMutationResult> {
  const t = await token();
  if (!t) return { kind: "error", message: "Please sign in and try again." };
  return approveCoachFamilyHomePool(t, householdId, poolId, body);
}

export async function rejectPoolRequestAction(
  householdId: string,
  poolId: string,
  body: RejectParentHomePoolBody,
): Promise<CoachHomePoolMutationResult> {
  const t = await token();
  if (!t) return { kind: "error", message: "Please sign in and try again." };
  return rejectCoachFamilyHomePool(t, householdId, poolId, body);
}
