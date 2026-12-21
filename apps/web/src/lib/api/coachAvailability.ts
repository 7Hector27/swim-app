import {
  AvailabilityConfigSchema,
  AvailabilityOverrideSchema,
  AvailabilityPreviewResponseSchema,
  BlockedTimeSchema,
  CopyNextYearResponseSchema,
  DriveTimeSchema,
  LessonLocationSchema,
  OverrideDeleteResponseSchema,
  OverrideMutationResponseSchema,
  PoolAutoMoveMovedLessonSchema,
  PoolAutoMoveNeedsAttentionLessonSchema,
  PoolAutoMoveResultSchema,
  PoolClosureDeleteResponseSchema,
  PoolClosureImpactResponseSchema,
  PoolClosureMutationResponseSchema,
  PoolClosureSchema,
  PoolClosureYearlyMutationResponseSchema,
  PoolClosureYearlySchema,
  SeasonDeleteResponseSchema,
  SeasonMutationResponseSchema,
  SeasonWithIsCurrentSchema,
  type AvailabilityConfig,
  type AvailabilityOverride,
  type AvailabilityPreviewResponse,
  type BlockedTime,
  type CopyNextYearResponse,
  type CreateLocationBody,
  type CreateOverrideBody,
  type CreatePoolClosureBody,
  type CreatePoolClosureYearlyBody,
  type CreateSeasonBody,
  type DriveTime,
  type LessonLocation,
  type OverrideDeleteResponse,
  type OverrideMutationResponse,
  type PatchAvailabilityConfigBody,
  type PatchLocationBody,
  type PatchLocationsOrderBody,
  type PatchOverrideBody,
  type PatchPoolClosureBody,
  type PatchPoolClosureYearlyBody,
  type PatchSeasonBody,
  type PoolAutoMoveNeedsAttentionLesson,
  type PoolAutoMoveResult,
  type PoolClosure,
  type PoolClosureDeleteResponse,
  type PoolClosureImpactPreviewBody,
  type PoolClosureImpactResponse,
  type PoolClosureYearly,
  type SeasonDeleteResponse,
  type SeasonMutationResponse,
  type SeasonWithIsCurrent,
  type UpsertManualDriveTimeBody,
} from "@swim-app/shared";

import { z } from "zod";

import { loadError, loadOk, type LoadResult } from "@/lib/loadResult";

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code?: string; conflictingSeasonName?: string };

async function parseError(response: Response): Promise<{ status: number; code?: string; conflictingSeasonName?: string }> {
  try {
    const body: unknown = await response.json();
    const b = body as { error?: unknown; conflictingSeasonName?: unknown } | null;
    const code = typeof b?.error === "string" ? b.error : undefined;
    const conflictingSeasonName = typeof b?.conflictingSeasonName === "string" ? b.conflictingSeasonName : undefined;
    if (code !== undefined) return { status: response.status, code, ...(conflictingSeasonName !== undefined && { conflictingSeasonName }) };
  } catch {
    // non-JSON body
  }
  return { status: response.status };
}

function authHeaders(accessToken: string, json = false): HeadersInit {
  const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}` };
  if (json) headers["Content-Type"] = "application/json";
  return headers;
}

// ── Availability config (default hours) ──────────────────────────────────────

export async function fetchAvailabilityConfig(
  accessToken: string,
): Promise<LoadResult<AvailabilityConfig>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/availability-config`,
      { headers: authHeaders(accessToken), cache: "no-store" },
    );
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = AvailabilityConfigSchema.safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

export async function patchAvailabilityConfig(
  accessToken: string,
  body: PatchAvailabilityConfigBody,
): Promise<ApiResult<AvailabilityConfig>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/availability-config`,
      {
        method: "PATCH",
        headers: authHeaders(accessToken, true),
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = AvailabilityConfigSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

// ── Seasons ──────────────────────────────────────────────────────────────────

export async function fetchSeasons(
  accessToken: string,
): Promise<LoadResult<SeasonWithIsCurrent[]>> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/seasons`, {
      headers: authHeaders(accessToken),
      cache: "no-store",
    });
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = SeasonWithIsCurrentSchema.array().safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

export async function createSeason(
  accessToken: string,
  body: CreateSeasonBody,
): Promise<ApiResult<SeasonMutationResponse>> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/seasons`, {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(body),
    });
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = SeasonMutationResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function patchSeason(
  accessToken: string,
  id: string,
  body: PatchSeasonBody,
): Promise<ApiResult<SeasonMutationResponse>> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/seasons/${id}`, {
      method: "PATCH",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(body),
    });
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = SeasonMutationResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function deleteSeason(
  accessToken: string,
  id: string,
): Promise<ApiResult<SeasonDeleteResponse>> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/seasons/${id}`, {
      method: "DELETE",
      headers: authHeaders(accessToken),
    });
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = SeasonDeleteResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

// Dry-run companion to deleteSeason: fetches the impact warnings the
// server would compute if the season were deleted, without actually
// deleting. Powers the Delete-season confirm step so the coach sees
// which lessons would fall outside the resulting hours.
export async function fetchSeasonDeleteImpact(
  accessToken: string,
  id: string,
): Promise<ApiResult<SeasonDeleteResponse>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/seasons/${id}/delete-impact`,
      { headers: authHeaders(accessToken), cache: "no-store" },
    );
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = SeasonDeleteResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function copyNextYear(
  accessToken: string,
): Promise<ApiResult<CopyNextYearResponse>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/seasons/copy-next-year`,
      { method: "POST", headers: authHeaders(accessToken) },
    );
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = CopyNextYearResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

// ── Overrides ────────────────────────────────────────────────────────────────

export async function fetchOverrides(
  accessToken: string,
): Promise<LoadResult<AvailabilityOverride[]>> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/overrides`, {
      headers: authHeaders(accessToken),
      cache: "no-store",
    });
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = AvailabilityOverrideSchema.array().safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

export async function createOverride(
  accessToken: string,
  body: CreateOverrideBody,
): Promise<ApiResult<OverrideMutationResponse>> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/overrides`, {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(body),
    });
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = OverrideMutationResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function patchOverride(
  accessToken: string,
  id: string,
  body: PatchOverrideBody,
): Promise<ApiResult<OverrideMutationResponse>> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/overrides/${id}`, {
      method: "PATCH",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(body),
    });
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = OverrideMutationResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function deleteOverride(
  accessToken: string,
  id: string,
): Promise<ApiResult<OverrideDeleteResponse>> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/overrides/${id}`, {
      method: "DELETE",
      headers: authHeaders(accessToken),
    });
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = OverrideDeleteResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

// ── Blocked times (read-only in this editor) ─────────────────────────────────

export async function fetchBlockedTimes(
  accessToken: string,
): Promise<LoadResult<BlockedTime[]>> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/blocked-times`, {
      headers: authHeaders(accessToken),
      cache: "no-store",
    });
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = BlockedTimeSchema.array().safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

// ── Pool closures ────────────────────────────────────────────────────────────

export async function fetchPoolClosures(
  accessToken: string,
): Promise<LoadResult<PoolClosure[]>> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/pool-closures`, {
      headers: authHeaders(accessToken),
      cache: "no-store",
    });
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = PoolClosureSchema.array().safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

export async function fetchPoolClosureImpact(
  accessToken: string,
  id: string,
): Promise<ApiResult<PoolClosureImpactResponse>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/pool-closures/${id}/impact`,
      { headers: authHeaders(accessToken), cache: "no-store" },
    );
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = PoolClosureImpactResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function previewPoolClosureImpact(
  accessToken: string,
  body: PoolClosureImpactPreviewBody,
): Promise<ApiResult<PoolClosureImpactResponse>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/pool-closures/impact-preview`,
      {
        method: "POST",
        headers: authHeaders(accessToken, true),
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = PoolClosureImpactResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

// POST /coach/pool-closures also carries an `autoMove` summary on top of the
// base PoolClosureMutationResponse — the server runs the auto-move engine in
// the same transaction, so the UI gets back what moved and what needs
// attention.
const PoolClosureCreateResponseSchema =
  PoolClosureMutationResponseSchema.extend({
    autoMove: PoolAutoMoveResultSchema.optional(),
  });
export type PoolClosureCreateResponse = z.infer<
  typeof PoolClosureCreateResponseSchema
>;

export async function createPoolClosure(
  accessToken: string,
  body: CreatePoolClosureBody,
): Promise<ApiResult<PoolClosureCreateResponse>> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/pool-closures`, {
      method: "POST",
      headers: authHeaders(accessToken, true),
      body: JSON.stringify(body),
    });
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = PoolClosureCreateResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

// PATCH mirrors POST: when the edit expands the closure's coverage, the
// server runs the same auto-move engine and sends back the summary so the
// UI can surface the "N moved / M need attention" toast. Narrowing-only
// edits omit the field.
export async function patchPoolClosure(
  accessToken: string,
  id: string,
  body: PatchPoolClosureBody,
): Promise<ApiResult<PoolClosureCreateResponse>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/pool-closures/${id}`,
      {
        method: "PATCH",
        headers: authHeaders(accessToken, true),
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = PoolClosureCreateResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function deletePoolClosure(
  accessToken: string,
  id: string,
): Promise<ApiResult<PoolClosureDeleteResponse>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/pool-closures/${id}`,
      { method: "DELETE", headers: authHeaders(accessToken) },
    );
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = PoolClosureDeleteResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

// ── Yearly pool closures ─────────────────────────────────────────────────────

export async function fetchPoolClosuresYearly(
  accessToken: string,
): Promise<LoadResult<PoolClosureYearly[]>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/pool-closures-yearly`,
      { headers: authHeaders(accessToken), cache: "no-store" },
    );
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = PoolClosureYearlySchema.array().safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

// Mirror the one-off closure endpoint: POST returns the autoMove summary
// alongside the base yearly mutation response so the Pools page can surface
// "N moved to X, Y need attention" after save.
const PoolClosureYearlyCreateResponseSchema =
  PoolClosureYearlyMutationResponseSchema.extend({
    autoMove: PoolAutoMoveResultSchema.optional(),
  });
export type PoolClosureYearlyCreateResponse = z.infer<
  typeof PoolClosureYearlyCreateResponseSchema
>;

export async function createPoolClosureYearly(
  accessToken: string,
  body: CreatePoolClosureYearlyBody,
): Promise<ApiResult<PoolClosureYearlyCreateResponse>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/pool-closures-yearly`,
      {
        method: "POST",
        headers: authHeaders(accessToken, true),
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = PoolClosureYearlyCreateResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

// Same pattern as patchPoolClosure: PATCH echoes autoMove whenever the
// server actually ran the engine (any date field changed).
export async function patchPoolClosureYearly(
  accessToken: string,
  id: string,
  body: PatchPoolClosureYearlyBody,
): Promise<ApiResult<PoolClosureYearlyCreateResponse>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/pool-closures-yearly/${id}`,
      {
        method: "PATCH",
        headers: authHeaders(accessToken, true),
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = PoolClosureYearlyCreateResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function deletePoolClosureYearly(
  accessToken: string,
  id: string,
): Promise<ApiResult<Record<string, never>>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/pool-closures-yearly/${id}`,
      { method: "DELETE", headers: authHeaders(accessToken) },
    );
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    return { ok: true, data: {} };
  } catch {
    return { ok: false, status: 0 };
  }
}

// ── Locations (reorder, create, patch with auto-move result) ─────────────────

// Patch returns the updated LessonLocation plus an optional autoMove summary
// when the request flipped isActive. A 409 pool_hide_blocked surfaces the
// needsAttention list so the Pools page can show its blocking dialog.
export type PatchLocationResult =
  | { ok: true; location: LessonLocation; autoMove: PoolAutoMoveResult | null }
  | { ok: false; code: "pool_hide_blocked"; needsAttention: PoolAutoMoveNeedsAttentionLesson[] }
  | { ok: false; code: "error"; status: number; message?: string };

const PatchLocationResponseSchema = LessonLocationSchema.extend({
  autoMove: PoolAutoMoveResultSchema.optional(),
});

const PoolHideBlockedBodySchema = z.object({
  error: z.literal("pool_hide_blocked"),
  needsAttention: z.array(PoolAutoMoveNeedsAttentionLessonSchema),
});

export async function createCoachLocation(
  accessToken: string,
  body: CreateLocationBody,
): Promise<ApiResult<LessonLocation>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/locations`,
      {
        method: "POST",
        headers: authHeaders(accessToken, true),
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = LessonLocationSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function patchCoachLocationFull(
  accessToken: string,
  id: string,
  body: PatchLocationBody,
): Promise<PatchLocationResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/locations/${id}`,
      {
        method: "PATCH",
        headers: authHeaders(accessToken, true),
        body: JSON.stringify(body),
      },
    );
    const data: unknown = await response.json().catch(() => null);

    if (response.status === 409) {
      const blocked = PoolHideBlockedBodySchema.safeParse(data);
      if (blocked.success) {
        return {
          ok: false,
          code: "pool_hide_blocked",
          needsAttention: blocked.data.needsAttention,
        };
      }
    }

    if (!response.ok) {
      const message =
        typeof data === "object" && data !== null && "error" in data
          ? String((data as { error: unknown }).error)
          : undefined;
      return {
        ok: false,
        code: "error",
        status: response.status,
        ...(message !== undefined && { message }),
      };
    }

    const parsed = PatchLocationResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, code: "error", status: 500 };
    const { autoMove, ...location } = parsed.data;
    return {
      ok: true,
      location,
      autoMove: autoMove ?? null,
    };
  } catch {
    return { ok: false, code: "error", status: 0 };
  }
}

export async function patchLocationsOrder(
  accessToken: string,
  body: PatchLocationsOrderBody,
): Promise<ApiResult<LessonLocation[]>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/locations/order`,
      {
        method: "PATCH",
        headers: authHeaders(accessToken, true),
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = LessonLocationSchema.array().safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

// ── Single-lesson auto-move ──────────────────────────────────────────────────

const AutoMoveLessonResponseSchema = z.union([
  z.object({ moved: PoolAutoMoveMovedLessonSchema }),
  z.object({ needsAttention: PoolAutoMoveNeedsAttentionLessonSchema }),
]);

export type AutoMoveLessonResponse = z.infer<typeof AutoMoveLessonResponseSchema>;

export async function autoMoveLesson(
  accessToken: string,
  lessonId: string,
): Promise<ApiResult<AutoMoveLessonResponse>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/lessons/${lessonId}/auto-move`,
      { method: "POST", headers: authHeaders(accessToken) },
    );
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = AutoMoveLessonResponseSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

// ── Drive times (ADR 044) ────────────────────────────────────────────────────

export async function fetchDriveTimes(
  accessToken: string,
): Promise<LoadResult<DriveTime[]>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/drive-times`,
      { headers: authHeaders(accessToken), cache: "no-store" },
    );
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = DriveTimeSchema.array().safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

// Returns every active approved pool — shared AND parent-added home
// pools. Powers the coach drive-times table so Jason can see pair
// labels + per-pool retry chips for home pools, not just the shared
// three. GET /coach/locations stays shared-only for the rest of the
// Pools page.
export async function fetchCoachPoolRoster(
  accessToken: string,
): Promise<LoadResult<LessonLocation[]>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/pool-roster`,
      { headers: authHeaders(accessToken), cache: "no-store" },
    );
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = LessonLocationSchema.array().safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}

export async function upsertManualDriveTime(
  accessToken: string,
  fromId: string,
  toId: string,
  body: UpsertManualDriveTimeBody,
): Promise<ApiResult<DriveTime>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/drive-times/${fromId}/${toId}`,
      {
        method: "PUT",
        headers: authHeaders(accessToken, true),
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) return { ok: false, ...(await parseError(response)) };
    const data: unknown = await response.json();
    const parsed = DriveTimeSchema.safeParse(data);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, data: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function deleteManualDriveTime(
  accessToken: string,
  fromId: string,
  toId: string,
): Promise<ApiResult<Record<string, never>>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/drive-times/${fromId}/${toId}`,
      { method: "DELETE", headers: authHeaders(accessToken) },
    );
    if (response.status === 204) return { ok: true, data: {} };
    return { ok: false, ...(await parseError(response)) };
  } catch {
    return { ok: false, status: 0 };
  }
}

export interface RecalculateDriveTimesResponse {
  computed: boolean;
  cellCount: number;
}

// Thicker return type for recalculate so the UI can surface the real
// reason + Google's error message (parsed out of the 502 body) in the
// toast. The generic parseError only pulls `code` and drops `detail`.
export type RecalculateDriveTimesResult =
  | { ok: true; data: RecalculateDriveTimesResponse }
  | { ok: false; status: number; code?: string; reason?: string; detail?: string };

export async function recalculateDriveTimes(
  accessToken: string,
): Promise<RecalculateDriveTimesResult> {
  let response: Response;
  try {
    response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/drive-times/recalculate`,
      { method: "POST", headers: authHeaders(accessToken) },
    );
  } catch {
    return { ok: false, status: 0 };
  }
  if (!response.ok) {
    try {
      const body = (await response.json()) as {
        error?: unknown;
        reason?: unknown;
        detail?: unknown;
      } | null;
      return {
        ok: false,
        status: response.status,
        ...(typeof body?.error === "string" && { code: body.error }),
        ...(typeof body?.reason === "string" && { reason: body.reason }),
        ...(typeof body?.detail === "string" && body.detail.length > 0 && { detail: body.detail }),
      };
    } catch {
      return { ok: false, status: response.status };
    }
  }
  const data: unknown = await response.json();
  const parsed = z
    .object({ computed: z.boolean(), cellCount: z.number().int().min(0) })
    .safeParse(data);
  if (!parsed.success) return { ok: false, status: 500 };
  return { ok: true, data: parsed.data };
}

// ── Week preview ─────────────────────────────────────────────────────────────

export async function fetchAvailabilityPreview(
  accessToken: string,
  from: string,
  days: number,
): Promise<LoadResult<AvailabilityPreviewResponse>> {
  try {
    const url = `${process.env.NEXT_PUBLIC_API_URL}/coach/availability-preview?from=${from}&days=${days}`;
    const response = await fetch(url, { headers: authHeaders(accessToken), cache: "no-store" });
    if (!response.ok) return loadError("server");
    const body: unknown = await response.json();
    const parsed = AvailabilityPreviewResponseSchema.safeParse(body);
    if (!parsed.success) return loadError("schema");
    return loadOk(parsed.data);
  } catch {
    return loadError("network");
  }
}
