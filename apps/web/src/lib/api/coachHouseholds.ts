import {
  BalanceHistoryResponseSchema,
  BalanceResponseSchema,
  CashOutBreakdownSchema,
  CashOutResponseSchema,
  CashRefundNeedsAttentionResponseSchema,
  CoachAdjustBalanceResponseSchema,
  CoachFamilyHomePoolSchema,
  CoachHouseholdBalanceListResponseSchema,
  CoachHouseholdBalanceSummaryResponseSchema,
  CoachLegacyHoursImportResponseSchema,
  CoachPendingHomePoolsResponseSchema,
  CoachSwimmerSchema,
  HomePoolHideBlockedBodySchema,
  HouseholdBillingSummarySchema,
  LessonLocationSchema,
  NeedsManualRefundListResponseSchema,
  type ApproveParentHomePoolBody,
  type CoachFamilyHomePool,
  type CoachPendingHomePoolsResponse,
  type BalanceHistoryResponse,
  type BalanceResponse,
  type CashOutBreakdown,
  type CashOutResponse,
  type CashRefundNeedsAttentionResponse,
  type CoachAdjustBalanceBody,
  type CoachAdjustBalanceResponse,
  type CoachFamiliesSortKey,
  type CoachHouseholdBalanceListResponse,
  type CoachHouseholdBalanceSummaryResponse,
  type CoachLegacyHoursImportBody,
  type CoachLegacyHoursImportResponse,
  type CoachSwimmer,
  type CoachUpdateHouseholdBillingBody,
  type CreateHomePoolBody,
  type HomePoolHideBlockedBody,
  type HouseholdBillingSummary,
  type LessonLocation,
  type MarkCashRefundHandledBody,
  type NeedsManualRefundListResponse,
  type PatchHomePoolBody,
  type RejectParentHomePoolBody,
} from "@swim-app/shared";

import { loadError, loadOk, type LoadResult } from "@/lib/loadResult";

export async function fetchCoachPendingHomePools(
  accessToken: string,
): Promise<LoadResult<CoachPendingHomePoolsResponse>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/home-pools/pending`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      },
    );
    if (!response.ok) {
      console.warn(`fetchCoachPendingHomePools: non-2xx response — ${response.status}`);
      return loadError("server");
    }
    const parsed = CoachPendingHomePoolsResponseSchema.safeParse(await response.json());
    if (!parsed.success) {
      const detail = parsed.error.issues
        .map((issue) => `${issue.path.join(".")} (${issue.message})`)
        .join("; ");
      console.warn(`fetchCoachPendingHomePools: response shape mismatch — ${detail}`);
      return loadError("schema");
    }
    return loadOk(parsed.data);
  } catch (error) {
    console.warn("fetchCoachPendingHomePools: network error —", error);
    return loadError("network");
  }
}

export interface FetchCoachFamiliesParams {
  page?: number;
  sort?: CoachFamiliesSortKey;
  search?: string;
}

export async function fetchCoachFamilies(
  accessToken: string,
  params: FetchCoachFamiliesParams = {},
): Promise<LoadResult<CoachHouseholdBalanceListResponse>> {
  try {
    const searchParams = new URLSearchParams();
    if (params.page !== undefined) searchParams.set("page", String(params.page));
    if (params.sort !== undefined) searchParams.set("sort", params.sort);
    if (params.search !== undefined && params.search !== "") {
      searchParams.set("search", params.search);
    }
    const query = searchParams.size > 0 ? `?${searchParams.toString()}` : "";
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/balances${query}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      },
    );
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = CoachHouseholdBalanceListResponseSchema.safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

// GET /coach/households/:id/summary — same shape as a list row, served
// by id so the detail-page server component can resolve its header
// without scanning the paged roster.
export async function fetchCoachFamilySummary(
  accessToken: string,
  householdId: string,
): Promise<
  LoadResult<CoachHouseholdBalanceSummaryResponse> | { kind: "not_found" }
> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/summary`,
      { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
    );
    if (response.status === 404) return { kind: "not_found" };
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = CoachHouseholdBalanceSummaryResponseSchema.safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

export async function fetchCoachFamilySwimmers(
  accessToken: string,
  householdId: string,
): Promise<LoadResult<CoachSwimmer[]> | { kind: "not_found" }> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/swimmers`,
      { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
    );
    if (response.status === 404) return { kind: "not_found" };
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = CoachSwimmerSchema.array().safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

export async function fetchCoachFamilyBalance(
  accessToken: string,
  householdId: string,
): Promise<LoadResult<BalanceResponse> | { kind: "not_found" }> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/balance`,
      { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
    );
    if (response.status === 404) return { kind: "not_found" };
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = BalanceResponseSchema.safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

export async function fetchCoachFamilyBalanceHistory(
  accessToken: string,
  householdId: string,
  cursor?: string,
): Promise<LoadResult<BalanceHistoryResponse>> {
  try {
    const url = new URL(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/balance/history`,
    );
    if (cursor) url.searchParams.set("cursor", cursor);
    const response = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = BalanceHistoryResponseSchema.safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

// POST /coach/households/:id/balance/adjust — surfaces the 422
// insufficient_balance body separately so the UI can show the shortfall
// without re-parsing the generic error branch.
export type AdjustBalanceResult =
  | { kind: "ok"; data: CoachAdjustBalanceResponse }
  | {
      kind: "insufficient_balance";
      balanceCents: number;
      priceCents: number;
      shortfallCents: number;
    }
  | { kind: "error"; message: string };

export async function adjustCoachFamilyBalance(
  accessToken: string,
  householdId: string,
  body: CoachAdjustBalanceBody,
): Promise<AdjustBalanceResult> {
  let status = 0;
  let responseBody: unknown = null;
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/balance/adjust`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
      },
    );
    status = response.status;
    try {
      responseBody = await response.json();
    } catch {
      // non-JSON body
    }
  } catch {
    return { kind: "error", message: "Could not reach the server. Please try again." };
  }

  if (status === 201) {
    const parsed = CoachAdjustBalanceResponseSchema.safeParse(responseBody);
    if (!parsed.success) {
      return { kind: "error", message: "Unexpected response from server." };
    }
    return { kind: "ok", data: parsed.data };
  }
  if (
    status === 422 &&
    typeof responseBody === "object" &&
    responseBody !== null &&
    (responseBody as { error?: unknown }).error === "insufficient_balance" &&
    typeof (responseBody as { balanceCents?: unknown }).balanceCents === "number" &&
    typeof (responseBody as { priceCents?: unknown }).priceCents === "number" &&
    typeof (responseBody as { shortfallCents?: unknown }).shortfallCents === "number"
  ) {
    const typed = responseBody as {
      balanceCents: number;
      priceCents: number;
      shortfallCents: number;
    };
    return {
      kind: "insufficient_balance",
      balanceCents: typed.balanceCents,
      priceCents: typed.priceCents,
      shortfallCents: typed.shortfallCents,
    };
  }
  return { kind: "error", message: "Could not adjust the balance. Please try again." };
}

// GET /coach/households/:id/balance/cash-out/preview — read-only
// breakdown shown in the refund-leftover modal step one.
export async function fetchCashOutPreview(
  accessToken: string,
  householdId: string,
): Promise<LoadResult<CashOutBreakdown>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/balance/cash-out/preview`,
      { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
    );
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = CashOutBreakdownSchema.safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

// POST /coach/households/:id/balance/cash-out — executes the refund +
// write-off, returns the breakdown and refund-job summary.
export async function executeCoachFamilyCashOut(
  accessToken: string,
  householdId: string,
): Promise<LoadResult<CashOutResponse>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/balance/cash-out`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = CashOutResponseSchema.safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

// GET /coach/households/:id/needs-manual-refund — pending needs-manual-
// handling jobs for the one family (powers the family-page banner).
export async function fetchCoachFamilyNeedsManualRefund(
  accessToken: string,
  householdId: string,
): Promise<LoadResult<NeedsManualRefundListResponse>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/needs-manual-refund`,
      { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
    );
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = NeedsManualRefundListResponseSchema.safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

// GET /coach/cash-refunds/needs-attention — global list powering the
// attention section at the top of /coach/families.
export async function fetchCoachNeedsAttention(
  accessToken: string,
): Promise<LoadResult<CashRefundNeedsAttentionResponse>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/cash-refunds/needs-attention`,
      { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
    );
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = CashRefundNeedsAttentionResponseSchema.safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

// POST /coach/cash-refund-jobs/:jobId/mark-refunded — Jason types a note
// after settling a needs-manual-handling job off platform.
export type MarkCashRefundHandledResult =
  | { kind: "ok" }
  | { kind: "not_found" }
  | { kind: "invalid_state" }
  | { kind: "error"; message: string };

export async function markCashRefundHandled(
  accessToken: string,
  jobId: string,
  body: MarkCashRefundHandledBody,
): Promise<MarkCashRefundHandledResult> {
  let status = 0;
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/cash-refund-jobs/${jobId}/mark-refunded`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
      },
    );
    status = response.status;
  } catch {
    return { kind: "error", message: "Could not reach the server. Please try again." };
  }
  if (status === 200) return { kind: "ok" };
  if (status === 404) return { kind: "not_found" };
  if (status === 422) return { kind: "invalid_state" };
  return { kind: "error", message: "Could not mark this refund as handled. Please try again." };
}

// ── Home pools (ADR 040) ────────────────────────────────────────────────

export async function fetchCoachFamilyHomePools(
  accessToken: string,
  householdId: string,
): Promise<LoadResult<CoachFamilyHomePool[]> | { kind: "not_found" }> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/home-pools`,
      { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
    );
    if (response.status === 404) return { kind: "not_found" };
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = CoachFamilyHomePoolSchema.array().safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

export type CoachHomePoolMutationResult =
  | { kind: "ok"; data: LessonLocation }
  | { kind: "error"; message: string };

export async function createCoachFamilyHomePool(
  accessToken: string,
  householdId: string,
  body: CreateHomePoolBody,
): Promise<CoachHomePoolMutationResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/home-pools`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
      },
    );
    if (response.status === 201) {
      const parsed = LessonLocationSchema.safeParse(await response.json());
      if (!parsed.success) return { kind: "error", message: "Unexpected response shape." };
      return { kind: "ok", data: parsed.data };
    }
    return { kind: "error", message: "Could not add the home pool. Please try again." };
  } catch {
    return { kind: "error", message: "Could not reach the server. Please try again." };
  }
}

export async function patchCoachFamilyHomePool(
  accessToken: string,
  householdId: string,
  poolId: string,
  body: PatchHomePoolBody,
): Promise<CoachHomePoolMutationResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/home-pools/${poolId}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
      },
    );
    if (response.status === 200) {
      const parsed = LessonLocationSchema.safeParse(await response.json());
      if (!parsed.success) return { kind: "error", message: "Unexpected response shape." };
      return { kind: "ok", data: parsed.data };
    }
    if (response.status === 404) return { kind: "error", message: "This pool is no longer here." };
    return { kind: "error", message: "Could not save the change. Please try again." };
  } catch {
    return { kind: "error", message: "Could not reach the server. Please try again." };
  }
}

export async function unhideCoachFamilyHomePool(
  accessToken: string,
  householdId: string,
  poolId: string,
): Promise<CoachHomePoolMutationResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/home-pools/${poolId}/unhide`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    if (response.status === 200) {
      const parsed = LessonLocationSchema.safeParse(await response.json());
      if (!parsed.success) return { kind: "error", message: "Unexpected response shape." };
      return { kind: "ok", data: parsed.data };
    }
    if (response.status === 404) return { kind: "error", message: "This pool is no longer here." };
    return { kind: "error", message: "Could not unhide the pool. Please try again." };
  } catch {
    return { kind: "error", message: "Could not reach the server. Please try again." };
  }
}

export type CoachHomePoolHideResult =
  | { kind: "ok" }
  | { kind: "blocked"; blocked: HomePoolHideBlockedBody }
  | { kind: "error"; message: string };

export async function deleteCoachFamilyHomePool(
  accessToken: string,
  householdId: string,
  poolId: string,
): Promise<CoachHomePoolHideResult> {
  let response: Response;
  try {
    response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/home-pools/${poolId}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
  } catch {
    return { kind: "error", message: "Could not reach the server. Please try again." };
  }
  if (response.status === 204) return { kind: "ok" };
  if (response.status === 409) {
    const parsed = HomePoolHideBlockedBodySchema.safeParse(await response.json());
    if (!parsed.success) return { kind: "error", message: "Unexpected server response." };
    return { kind: "blocked", blocked: parsed.data };
  }
  if (response.status === 404) return { kind: "error", message: "This pool is no longer here." };
  return { kind: "error", message: "Could not hide the pool. Please try again." };
}

// POST /coach/households/:id/home-pools/:poolId/delete
// (docs/plans/pool-delete.md). Hard delete when no lessons reference
// the pool; scrubbed stub when only past lessons do; 409 when upcoming
// lessons still reference the pool.
export async function deleteCoachFamilyHomePoolHard(
  accessToken: string,
  householdId: string,
  poolId: string,
): Promise<CoachHomePoolHideResult> {
  let response: Response;
  try {
    response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/home-pools/${poolId}/delete`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
  } catch {
    return { kind: "error", message: "Could not reach the server. Please try again." };
  }
  if (response.status === 204) return { kind: "ok" };
  if (response.status === 409) {
    // Backend ships `home_pool_delete_blocked`; the shared schema is
    // still pinned to the legacy `home_pool_hide_blocked` literal, so
    // read the raw body and normalize before parsing.
    const raw = (await response.json().catch(() => null)) as
      | { error?: string; lessons?: unknown }
      | null;
    if (
      raw !== null &&
      (raw.error === "home_pool_delete_blocked" ||
        raw.error === "home_pool_hide_blocked")
    ) {
      const parsed = HomePoolHideBlockedBodySchema.safeParse({
        error: "home_pool_hide_blocked",
        lessons: raw.lessons,
      });
      if (parsed.success) return { kind: "blocked", blocked: parsed.data };
    }
    return { kind: "error", message: "Unexpected server response." };
  }
  if (response.status === 404) return { kind: "error", message: "This pool is no longer here." };
  return { kind: "error", message: "Could not delete the pool. Please try again." };
}

// ── Approve / reject parent-added home pool (ADR 044) ──────────────────

export async function approveCoachFamilyHomePool(
  accessToken: string,
  householdId: string,
  poolId: string,
  body: ApproveParentHomePoolBody,
): Promise<CoachHomePoolMutationResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/home-pools/${poolId}/approve`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
      },
    );
    if (response.status === 200) {
      const parsed = LessonLocationSchema.safeParse(await response.json());
      if (!parsed.success) return { kind: "error", message: "Unexpected response shape." };
      return { kind: "ok", data: parsed.data };
    }
    if (response.status === 404) return { kind: "error", message: "This pool is no longer here." };
    return { kind: "error", message: "Could not approve the pool. Please try again." };
  } catch {
    return { kind: "error", message: "Could not reach the server. Please try again." };
  }
}

export async function rejectCoachFamilyHomePool(
  accessToken: string,
  householdId: string,
  poolId: string,
  body: RejectParentHomePoolBody,
): Promise<CoachHomePoolMutationResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/home-pools/${poolId}/reject`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
      },
    );
    if (response.status === 200) {
      const parsed = LessonLocationSchema.safeParse(await response.json());
      if (!parsed.success) return { kind: "error", message: "Unexpected response shape." };
      return { kind: "ok", data: parsed.data };
    }
    if (response.status === 404) return { kind: "error", message: "This pool is no longer here." };
    return { kind: "error", message: "Could not reject the pool. Please try again." };
  } catch {
    return { kind: "error", message: "Could not reach the server. Please try again." };
  }
}

// ── Billing settings (ADR 043) ──────────────────────────────────────────

export async function fetchCoachFamilyBilling(
  accessToken: string,
  householdId: string,
): Promise<LoadResult<HouseholdBillingSummary> | { kind: "not_found" }> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/billing`,
      { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
    );
    if (response.status === 404) return { kind: "not_found" };
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = HouseholdBillingSummarySchema.safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

export type PatchCoachFamilyBillingResult =
  | { kind: "ok"; data: HouseholdBillingSummary }
  | { kind: "error"; message: string };

export async function patchCoachFamilyBilling(
  accessToken: string,
  householdId: string,
  body: CoachUpdateHouseholdBillingBody,
): Promise<PatchCoachFamilyBillingResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/billing`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
      },
    );
    if (response.status === 404) {
      return { kind: "error", message: "That family is gone." };
    }
    if (!response.ok) {
      return { kind: "error", message: "Couldn't save billing settings. Please try again." };
    }
    const json: unknown = await response.json();
    const parsed = HouseholdBillingSummarySchema.safeParse(json);
    if (!parsed.success) {
      return { kind: "error", message: "Unexpected response from server." };
    }
    return { kind: "ok", data: parsed.data };
  } catch {
    return { kind: "error", message: "Could not reach the server. Please try again." };
  }
}

export type LegacyHoursImportResult =
  | { kind: "ok"; data: CoachLegacyHoursImportResponse }
  | { kind: "error"; message: string };

export async function addCoachFamilyLegacyHours(
  accessToken: string,
  householdId: string,
  body: CoachLegacyHoursImportBody,
): Promise<LegacyHoursImportResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/households/${householdId}/balance/legacy-hours`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
      },
    );
    if (response.status === 404) {
      return { kind: "error", message: "That family is gone." };
    }
    if (response.status === 422) {
      return { kind: "error", message: "Hours must be between 0.25 and 200." };
    }
    if (!response.ok) {
      return { kind: "error", message: "Couldn't add the hours. Please try again." };
    }
    const json: unknown = await response.json();
    const parsed = CoachLegacyHoursImportResponseSchema.safeParse(json);
    if (!parsed.success) {
      return { kind: "error", message: "Unexpected response from server." };
    }
    return { kind: "ok", data: parsed.data };
  } catch {
    return { kind: "error", message: "Could not reach the server. Please try again." };
  }
}
