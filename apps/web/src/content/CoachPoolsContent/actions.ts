"use server";

import type {
  CreateLocationBody,
  CreatePoolClosureYearlyBody,
  DriveTime,
  LessonLocation,
  PatchLocationBody,
  PatchLocationsOrderBody,
  PatchPoolClosureYearlyBody,
  UpsertManualDriveTimeBody,
} from "@swim-app/shared";

import { createClient } from "@/lib/supabase/server";
import { fetchCoachLocations } from "@/lib/api/coachBooking";
import { loadError, type LoadResult } from "@/lib/loadResult";
import {
  autoMoveLesson,
  createCoachLocation,
  createPoolClosureYearly,
  deleteManualDriveTime,
  deletePoolClosureYearly,
  fetchCoachPoolRoster,
  fetchDriveTimes,
  patchCoachLocationFull,
  patchLocationsOrder,
  patchPoolClosureYearly,
  recalculateDriveTimes,
  upsertManualDriveTime,
  type ApiResult,
  type AutoMoveLessonResponse,
  type PatchLocationResult,
  type PoolClosureYearlyCreateResponse,
  type RecalculateDriveTimesResult,
} from "@/lib/api/coachAvailability";

async function getToken(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

// ── Locations ─────────────────────────────────────────────────────────────────

export async function createCoachLocationAction(
  body: CreateLocationBody,
): Promise<ApiResult<LessonLocation>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return createCoachLocation(token, body);
}

export async function patchCoachLocationAction(
  id: string,
  body: PatchLocationBody,
): Promise<PatchLocationResult> {
  const token = await getToken();
  if (!token) return { ok: false, code: "error", status: 401 };
  return patchCoachLocationFull(token, id, body);
}

export async function patchLocationsOrderAction(
  body: PatchLocationsOrderBody,
): Promise<LoadResult<LessonLocation[]>> {
  const token = await getToken();
  if (!token) return loadError("server");
  const result = await patchLocationsOrder(token, body);
  if (!result.ok) return loadError("server");
  return { ok: true, data: result.data };
}

// ── Yearly closures ───────────────────────────────────────────────────────────

export async function createPoolClosureYearlyAction(
  body: CreatePoolClosureYearlyBody,
): Promise<ApiResult<PoolClosureYearlyCreateResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return createPoolClosureYearly(token, body);
}

export async function patchPoolClosureYearlyAction(
  id: string,
  body: PatchPoolClosureYearlyBody,
): Promise<ApiResult<PoolClosureYearlyCreateResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return patchPoolClosureYearly(token, id, body);
}

export async function deletePoolClosureYearlyAction(
  id: string,
): Promise<ApiResult<Record<string, never>>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return deletePoolClosureYearly(token, id);
}

// ── Drive times (ADR 044) ─────────────────────────────────────────────────────

export async function refreshCoachLocationsAction(): Promise<
  LoadResult<LessonLocation[]>
> {
  const token = await getToken();
  if (!token) return loadError("server");
  return fetchCoachLocations(token);
}

export async function fetchDriveTimesAction(): Promise<LoadResult<DriveTime[]>> {
  const token = await getToken();
  if (!token) return loadError("server");
  return fetchDriveTimes(token);
}

export async function fetchCoachPoolRosterAction(): Promise<
  LoadResult<LessonLocation[]>
> {
  const token = await getToken();
  if (!token) return loadError("server");
  return fetchCoachPoolRoster(token);
}

export async function upsertManualDriveTimeAction(
  fromId: string,
  toId: string,
  body: UpsertManualDriveTimeBody,
): Promise<ApiResult<DriveTime>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return upsertManualDriveTime(token, fromId, toId, body);
}

export async function deleteManualDriveTimeAction(
  fromId: string,
  toId: string,
): Promise<ApiResult<Record<string, never>>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return deleteManualDriveTime(token, fromId, toId);
}

export async function recalculateDriveTimesAction(): Promise<RecalculateDriveTimesResult> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return recalculateDriveTimes(token);
}

// ── Single-lesson auto-move ───────────────────────────────────────────────────

export async function autoMoveLessonAction(
  lessonId: string,
): Promise<ApiResult<AutoMoveLessonResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return autoMoveLesson(token, lessonId);
}
