"use server";

import { createClient } from "@/lib/supabase/server";
import type {
  AvailabilityConfig,
  AvailabilityPreviewResponse,
  CreateOverrideBody,
  CreatePoolClosureBody,
  CreateSeasonBody,
  CopyNextYearResponse,
  LessonLocation,
  OverrideDeleteResponse,
  OverrideMutationResponse,
  PatchAvailabilityConfigBody,
  PatchOverrideBody,
  PatchPoolClosureBody,
  PatchSeasonBody,
  PoolClosureDeleteResponse,
  PoolClosureImpactPreviewBody,
  PoolClosureImpactResponse,
  PoolClosureMutationResponse,
  SeasonDeleteResponse,
  SeasonMutationResponse,
  SeasonWithIsCurrent,
} from "@swim-app/shared";
import type { ApiResult } from "@/lib/api/coachAvailability";
import { loadError, type LoadResult } from "@/lib/loadResult";
import {
  copyNextYear,
  createOverride,
  createPoolClosure,
  createSeason,
  deleteOverride,
  deletePoolClosure,
  deleteSeason,
  fetchAvailabilityPreview,
  fetchPoolClosureImpact,
  previewPoolClosureImpact,
  fetchSeasonDeleteImpact,
  fetchSeasons,
  patchAvailabilityConfig,
  patchOverride,
  patchPoolClosure,
  patchSeason,
} from "@/lib/api/coachAvailability";
import { patchCoachLocation } from "@/lib/api/coachBooking";

async function getToken(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function fetchSeasonsAction(): Promise<
  LoadResult<SeasonWithIsCurrent[]>
> {
  const token = await getToken();
  if (!token) return loadError("server");
  return fetchSeasons(token);
}

export async function createSeasonAction(
  body: CreateSeasonBody,
): Promise<ApiResult<SeasonMutationResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return createSeason(token, body);
}

export async function patchSeasonAction(
  id: string,
  body: PatchSeasonBody,
): Promise<ApiResult<SeasonMutationResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return patchSeason(token, id, body);
}

export async function deleteSeasonAction(
  id: string,
): Promise<ApiResult<SeasonDeleteResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return deleteSeason(token, id);
}

export async function fetchSeasonDeleteImpactAction(
  id: string,
): Promise<ApiResult<SeasonDeleteResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return fetchSeasonDeleteImpact(token, id);
}

export async function copyNextYearAction(): Promise<ApiResult<CopyNextYearResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return copyNextYear(token);
}

export async function createOverrideAction(
  body: CreateOverrideBody,
): Promise<ApiResult<OverrideMutationResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return createOverride(token, body);
}

export async function patchOverrideAction(
  id: string,
  body: PatchOverrideBody,
): Promise<ApiResult<OverrideMutationResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return patchOverride(token, id, body);
}

export async function deleteOverrideAction(
  id: string,
): Promise<ApiResult<OverrideDeleteResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return deleteOverride(token, id);
}

export async function fetchAvailabilityPreviewAction(
  from: string,
  days: number,
): Promise<LoadResult<AvailabilityPreviewResponse>> {
  const token = await getToken();
  if (!token) return loadError("server");
  return fetchAvailabilityPreview(token, from, days);
}

export async function patchAvailabilityConfigAction(
  body: PatchAvailabilityConfigBody,
): Promise<ApiResult<AvailabilityConfig>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return patchAvailabilityConfig(token, body);
}

export async function setDefaultPoolAction(
  locationId: string,
): Promise<LoadResult<LessonLocation>> {
  const token = await getToken();
  if (!token) return loadError("server");
  return patchCoachLocation(token, locationId, { isDefault: true });
}

// ── Pool closures ────────────────────────────────────────────────────────────

export async function fetchPoolClosureImpactAction(
  id: string,
): Promise<ApiResult<PoolClosureImpactResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return fetchPoolClosureImpact(token, id);
}

export async function previewPoolClosureImpactAction(
  body: PoolClosureImpactPreviewBody,
): Promise<ApiResult<PoolClosureImpactResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return previewPoolClosureImpact(token, body);
}

export async function createPoolClosureAction(
  body: CreatePoolClosureBody,
): Promise<ApiResult<PoolClosureMutationResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return createPoolClosure(token, body);
}

export async function patchPoolClosureAction(
  id: string,
  body: PatchPoolClosureBody,
): Promise<ApiResult<PoolClosureMutationResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return patchPoolClosure(token, id, body);
}

export async function deletePoolClosureAction(
  id: string,
): Promise<ApiResult<PoolClosureDeleteResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return deletePoolClosure(token, id);
}
