"use server";

import type {
  ApproveParentHomePoolBody,
  BalanceHistoryResponse,
  BalanceResponse,
  CashOutBreakdown,
  CashOutResponse,
  CoachAdjustBalanceBody,
  CoachLegacyHoursImportBody,
  CoachUpdateHouseholdBillingBody,
  CreateHomePoolBody,
  MarkCashRefundHandledBody,
  PatchHomePoolBody,
  RejectParentHomePoolBody,
} from "@swim-app/shared";

import {
  addCoachFamilyLegacyHours,
  adjustCoachFamilyBalance,
  approveCoachFamilyHomePool,
  createCoachFamilyHomePool,
  deleteCoachFamilyHomePool,
  deleteCoachFamilyHomePoolHard,
  executeCoachFamilyCashOut,
  fetchCashOutPreview,
  fetchCoachFamilyBalance,
  fetchCoachFamilyBalanceHistory,
  fetchCoachFamilyBilling,
  markCashRefundHandled,
  patchCoachFamilyBilling,
  patchCoachFamilyHomePool,
  rejectCoachFamilyHomePool,
  unhideCoachFamilyHomePool,
  type AdjustBalanceResult,
  type CoachHomePoolHideResult,
  type CoachHomePoolMutationResult,
  type LegacyHoursImportResult,
  type MarkCashRefundHandledResult,
  type PatchCoachFamilyBillingResult,
} from "@/lib/api/coachHouseholds";
import { createClient } from "@/lib/supabase/server";

async function token(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export type FamilyHistoryActionResult =
  | { ok: true; data: BalanceHistoryResponse }
  | { ok: false; message: string };

export async function fetchMoreFamilyHistoryAction(
  householdId: string,
  cursor: string,
): Promise<FamilyHistoryActionResult> {
  const t = await token();
  if (!t) return { ok: false, message: "Please sign in and try again." };
  const next = await fetchCoachFamilyBalanceHistory(
    t,
    householdId,
    cursor === "" ? undefined : cursor,
  );
  if (!next.ok) return { ok: false, message: "Could not load more history." };
  return { ok: true, data: next.data };
}

export type FamilyBalanceActionResult =
  | { ok: true; data: BalanceResponse }
  | { ok: false };

export async function refreshFamilyBalanceAction(
  householdId: string,
): Promise<FamilyBalanceActionResult> {
  const t = await token();
  if (!t) return { ok: false };
  const result = await fetchCoachFamilyBalance(t, householdId);
  if ("kind" in result) return { ok: false };
  if (!result.ok) return { ok: false };
  return { ok: true, data: result.data };
}

export async function submitCoachAdjustmentAction(
  householdId: string,
  body: CoachAdjustBalanceBody,
): Promise<AdjustBalanceResult> {
  const t = await token();
  if (!t) return { kind: "error", message: "Please sign in and try again." };
  return adjustCoachFamilyBalance(t, householdId, body);
}

// ── Cash-out (ADR 036 Phase 8 Part B) ───────────────────────────────────

export type FetchCashOutPreviewResult =
  | { ok: true; data: CashOutBreakdown }
  | { ok: false; message: string };

export async function fetchCashOutPreviewAction(
  householdId: string,
): Promise<FetchCashOutPreviewResult> {
  const t = await token();
  if (!t) return { ok: false, message: "Please sign in and try again." };
  const result = await fetchCashOutPreview(t, householdId);
  if (!result.ok) return { ok: false, message: "Could not load the refund preview." };
  return { ok: true, data: result.data };
}

export type ExecuteCashOutActionResult =
  | { ok: true; data: CashOutResponse }
  | { ok: false; message: string };

export async function executeCashOutAction(
  householdId: string,
): Promise<ExecuteCashOutActionResult> {
  const t = await token();
  if (!t) return { ok: false, message: "Please sign in and try again." };
  const result = await executeCoachFamilyCashOut(t, householdId);
  if (!result.ok) return { ok: false, message: "Could not issue the refund. Please try again." };
  return { ok: true, data: result.data };
}

export async function markCashRefundHandledAction(
  jobId: string,
  body: MarkCashRefundHandledBody,
): Promise<MarkCashRefundHandledResult> {
  const t = await token();
  if (!t) return { kind: "error", message: "Please sign in and try again." };
  return markCashRefundHandled(t, jobId, body);
}

// ── Home pools (ADR 040) ────────────────────────────────────────────────

export async function createCoachFamilyHomePoolAction(
  householdId: string,
  body: CreateHomePoolBody,
): Promise<CoachHomePoolMutationResult> {
  const t = await token();
  if (!t) return { kind: "error", message: "Please sign in and try again." };
  return createCoachFamilyHomePool(t, householdId, body);
}

export async function patchCoachFamilyHomePoolAction(
  householdId: string,
  poolId: string,
  body: PatchHomePoolBody,
): Promise<CoachHomePoolMutationResult> {
  const t = await token();
  if (!t) return { kind: "error", message: "Please sign in and try again." };
  return patchCoachFamilyHomePool(t, householdId, poolId, body);
}

export async function hideCoachFamilyHomePoolAction(
  householdId: string,
  poolId: string,
): Promise<CoachHomePoolHideResult> {
  const t = await token();
  if (!t) return { kind: "error", message: "Please sign in and try again." };
  return deleteCoachFamilyHomePool(t, householdId, poolId);
}

// docs/plans/pool-delete.md — hard delete the home pool (or scrub to
// a stub when past lessons still reference it). Enqueues the family's
// `parent_home_pool_decided` email with decision='removed' server-side.
export async function deleteCoachFamilyHomePoolAction(
  householdId: string,
  poolId: string,
): Promise<CoachHomePoolHideResult> {
  const t = await token();
  if (!t) return { kind: "error", message: "Please sign in and try again." };
  return deleteCoachFamilyHomePoolHard(t, householdId, poolId);
}

export async function unhideCoachFamilyHomePoolAction(
  householdId: string,
  poolId: string,
): Promise<CoachHomePoolMutationResult> {
  const t = await token();
  if (!t) return { kind: "error", message: "Please sign in and try again." };
  return unhideCoachFamilyHomePool(t, householdId, poolId);
}

export async function approveParentHomePoolAction(
  householdId: string,
  poolId: string,
  body: ApproveParentHomePoolBody,
): Promise<CoachHomePoolMutationResult> {
  const t = await token();
  if (!t) return { kind: "error", message: "Please sign in and try again." };
  return approveCoachFamilyHomePool(t, householdId, poolId, body);
}

export async function rejectParentHomePoolAction(
  householdId: string,
  poolId: string,
  body: RejectParentHomePoolBody,
): Promise<CoachHomePoolMutationResult> {
  const t = await token();
  if (!t) return { kind: "error", message: "Please sign in and try again." };
  return rejectCoachFamilyHomePool(t, householdId, poolId, body);
}

// ── Billing settings + legacy hours (ADR 043) ──────────────────────────

export async function patchFamilyBillingAction(
  householdId: string,
  body: CoachUpdateHouseholdBillingBody,
): Promise<PatchCoachFamilyBillingResult> {
  const t = await token();
  if (!t) return { kind: "error", message: "Please sign in and try again." };
  return patchCoachFamilyBilling(t, householdId, body);
}

export async function addFamilyLegacyHoursAction(
  householdId: string,
  body: CoachLegacyHoursImportBody,
): Promise<LegacyHoursImportResult> {
  const t = await token();
  if (!t) return { kind: "error", message: "Please sign in and try again." };
  return addCoachFamilyLegacyHours(t, householdId, body);
}

export async function refreshFamilyBillingAction(householdId: string) {
  const t = await token();
  if (!t) return { ok: false as const };
  const result = await fetchCoachFamilyBilling(t, householdId);
  if ("kind" in result) return { ok: false as const };
  if (!result.ok) return { ok: false as const };
  return { ok: true as const, data: result.data };
}
