import { cache } from "react";

import {
  HomePoolHideBlockedBodySchema,
  HouseholdResponseSchema,
  LessonLocationSchema,
  ListInviteResponseSchema,
  ParentHomePoolCreateResponseSchema,
  type CreateParentHomePoolBody,
  type HomePoolHideBlockedBody,
  type HouseholdResponse,
  type LessonLocation,
  type ParentHomePoolCreateResponse,
  type PatchParentHomePoolBody,
  type PendingInvite,
} from "@swim-app/shared";

import { loadError, loadOk, type LoadResult } from "@/lib/loadResult";

// Discriminates "parent has no household yet" (403 from the API, which is
// how `requireHouseholdMember` signals unenrolled parents) from a load
// failure. Callers that redirect-to-onboarding must only do so for
// household === null — a load failure must surface through the error path.
export type FetchHouseholdResult =
  | { ok: true; household: HouseholdResponse | null }
  | { ok: false; status: number };

export const fetchHousehold = cache(async function fetchHousehold(
  accessToken: string,
): Promise<FetchHouseholdResult> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/households/mine`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    // 403 = unenrolled parent (legitimate "no household" state).
    // 404 = household record missing — treated the same (no household to show).
    if (response.status === 403 || response.status === 404) {
      return { ok: true, household: null };
    }
    if (!response.ok) return { ok: false, status: response.status };
    const body: unknown = await response.json();
    const parsed = HouseholdResponseSchema.safeParse(body);
    if (!parsed.success) return { ok: false, status: 500 };
    return { ok: true, household: parsed.data };
  } catch {
    return { ok: false, status: 0 };
  }
});

export async function fetchParentHomePools(
  accessToken: string,
): Promise<LoadResult<LessonLocation[]>> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/households/me/home-pools`,
      { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" },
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

const POOL_ROLE_MESSAGE = "Only household owners and managers can change home pools.";

export type CreateParentHomePoolResult =
  | { kind: "ok"; data: ParentHomePoolCreateResponse }
  | { kind: "not_routable" }
  | { kind: "error"; message: string };

export async function createParentHomePool(
  accessToken: string,
  body: CreateParentHomePoolBody,
): Promise<CreateParentHomePoolResult> {
  let response: Response;
  try {
    response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/households/me/home-pools`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
      },
    );
  } catch {
    return { kind: "error", message: "Could not reach the server. Please try again." };
  }
  if (response.status === 201) {
    const parsed = ParentHomePoolCreateResponseSchema.safeParse(
      await response.json().catch(() => null),
    );
    if (!parsed.success) return { kind: "error", message: "Unexpected response shape." };
    return { kind: "ok", data: parsed.data };
  }
  if (response.status === 422) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    if (body?.error === "address_not_routable") return { kind: "not_routable" };
  }
  if (response.status === 403) return { kind: "error", message: POOL_ROLE_MESSAGE };
  return { kind: "error", message: "Could not add the pool. Please try again." };
}

export type PatchParentHomePoolResult =
  | { kind: "ok"; data: LessonLocation }
  | { kind: "not_routable" }
  | { kind: "blocked_by_lessons"; blocked: HomePoolHideBlockedBody }
  | { kind: "not_found" }
  | { kind: "error"; message: string };

export async function patchParentHomePool(
  accessToken: string,
  poolId: string,
  body: PatchParentHomePoolBody,
): Promise<PatchParentHomePoolResult> {
  let response: Response;
  try {
    response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/households/me/home-pools/${poolId}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
      },
    );
  } catch {
    return { kind: "error", message: "Could not reach the server. Please try again." };
  }
  if (response.status === 200) {
    const parsed = LessonLocationSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) return { kind: "error", message: "Unexpected response shape." };
    return { kind: "ok", data: parsed.data };
  }
  if (response.status === 404) return { kind: "not_found" };
  if (response.status === 409) {
    // Both the hide 409 and the address-change 409 ship the same
    // {error, lessons[]} envelope; the error code differs. Read the
    // body once (Response.json() can only be consumed once), then
    // accept either code.
    const raw = (await response.json().catch(() => null)) as
      | { error?: string; lessons?: unknown }
      | null;
    if (
      raw !== null &&
      (raw.error === "home_pool_hide_blocked" ||
        raw.error === "home_pool_address_change_blocked")
    ) {
      const parsed = HomePoolHideBlockedBodySchema.safeParse({
        error: "home_pool_hide_blocked",
        lessons: raw.lessons,
      });
      if (parsed.success) return { kind: "blocked_by_lessons", blocked: parsed.data };
    }
    return { kind: "error", message: "This pool has upcoming lessons. Reschedule or cancel them first, or ask Coach Jason." };
  }
  if (response.status === 422) {
    const raw = (await response.json().catch(() => null)) as { error?: string } | null;
    if (raw?.error === "address_not_routable") return { kind: "not_routable" };
  }
  if (response.status === 403) return { kind: "error", message: POOL_ROLE_MESSAGE };
  return { kind: "error", message: "Could not save the change. Please try again." };
}

export type DeleteParentHomePoolResult =
  | { kind: "ok" }
  | { kind: "blocked_by_lessons"; blocked: HomePoolHideBlockedBody }
  | { kind: "not_found" }
  | { kind: "error"; message: string };

export async function deleteParentHomePool(
  accessToken: string,
  poolId: string,
): Promise<DeleteParentHomePoolResult> {
  let response: Response;
  try {
    response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/households/me/home-pools/${poolId}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
  } catch {
    return { kind: "error", message: "Could not reach the server. Please try again." };
  }
  if (response.status === 204) return { kind: "ok" };
  if (response.status === 403) return { kind: "error", message: POOL_ROLE_MESSAGE };
  if (response.status === 404) return { kind: "not_found" };
  if (response.status === 409) {
    // Parent DELETE returns `home_pool_delete_blocked` (docs/plans/
    // pool-delete.md); older coach-side hides still return
    // `home_pool_hide_blocked`. Both ship the same { error, lessons }
    // envelope — accept either and normalize into the shared
    // HomePoolHideBlockedBody shape the UI knows how to render.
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
      if (parsed.success) return { kind: "blocked_by_lessons", blocked: parsed.data };
    }
    return { kind: "error", message: "This pool has upcoming lessons. Reschedule or cancel them first, or ask Coach Jason." };
  }
  return { kind: "error", message: "Could not delete the pool. Please try again." };
}

export async function fetchPendingInvite(accessToken: string): Promise<PendingInvite | null> {
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/households/mine/invites`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const parsed = ListInviteResponseSchema.safeParse(body);
    return parsed.success ? parsed.data.invite : null;
  } catch {
    return null;
  }
}
