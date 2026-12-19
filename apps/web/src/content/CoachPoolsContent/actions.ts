"use server";

import type {
  CreateLocationBody,
  CreatePoolClosureYearlyBody,
  LessonLocation,
  PatchLocationBody,
  PatchLocationsOrderBody,
  PatchPoolClosureYearlyBody,
  PoolClosureYearlyMutationResponse,
} from "@swim-app/shared";

import { createClient } from "@/lib/supabase/server";
import { loadError, type LoadResult } from "@/lib/loadResult";
import {
  autoMoveLesson,
  createCoachLocation,
  createPoolClosureYearly,
  deletePoolClosureYearly,
  patchCoachLocationFull,
  patchLocationsOrder,
  patchPoolClosureYearly,
  type ApiResult,
  type AutoMoveLessonResponse,
  type PatchLocationResult,
  type PoolClosureYearlyCreateResponse,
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
): Promise<ApiResult<PoolClosureYearlyMutationResponse>> {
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

// ── Single-lesson auto-move ───────────────────────────────────────────────────

export async function autoMoveLessonAction(
  lessonId: string,
): Promise<ApiResult<AutoMoveLessonResponse>> {
  const token = await getToken();
  if (!token) return { ok: false, status: 401, code: "session_expired" };
  return autoMoveLesson(token, lessonId);
}
