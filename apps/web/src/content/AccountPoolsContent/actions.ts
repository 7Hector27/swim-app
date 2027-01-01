"use server";

import type {
  CreateParentHomePoolBody,
  LessonLocation,
  PatchParentHomePoolBody,
} from "@swim-app/shared";

import { SESSION_EXPIRED_MESSAGE } from "@/lib/sessionExpired";
import {
  createParentHomePool,
  deleteParentHomePool,
  fetchParentHomePools,
  patchParentHomePool,
  type CreateParentHomePoolResult,
  type DeleteParentHomePoolResult,
  type PatchParentHomePoolResult,
} from "@/lib/api/households";
import { createClient } from "@/lib/supabase/server";
import { loadError, type LoadResult } from "@/lib/loadResult";

async function getToken(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function fetchParentHomePoolsAction(): Promise<
  LoadResult<LessonLocation[]>
> {
  const token = await getToken();
  if (!token) return loadError("server");
  return fetchParentHomePools(token);
}

export async function createParentHomePoolAction(
  body: CreateParentHomePoolBody,
): Promise<CreateParentHomePoolResult> {
  const token = await getToken();
  if (!token) return { kind: "error", message: SESSION_EXPIRED_MESSAGE };
  return createParentHomePool(token, body);
}

export async function patchParentHomePoolAction(
  poolId: string,
  body: PatchParentHomePoolBody,
): Promise<PatchParentHomePoolResult> {
  const token = await getToken();
  if (!token) return { kind: "error", message: SESSION_EXPIRED_MESSAGE };
  return patchParentHomePool(token, poolId, body);
}

export async function deleteParentHomePoolAction(
  poolId: string,
): Promise<DeleteParentHomePoolResult> {
  const token = await getToken();
  if (!token) return { kind: "error", message: SESSION_EXPIRED_MESSAGE };
  return deleteParentHomePool(token, poolId);
}
