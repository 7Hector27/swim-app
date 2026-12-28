"use server";

import { redirect } from "next/navigation";
import {
  CreateSessionBodySchema,
  PatchSessionBodySchema,
  isSafeReturnTo,
} from "@swim-app/shared";
import type { SaveDraftBody } from "@swim-app/shared";
import { createClient } from "@/lib/supabase/server";
import { publicEnv } from "@/lib/env";
import type { EvaluateState } from "./helpers";
import { mapSubmitResponse, mapZodIssuesToFieldIssues } from "./helpers";

export async function submitEvaluation(
  swimmerId: string,
  _prev: EvaluateState,
  formData: FormData,
): Promise<EvaluateState> {
  const supabase = await createClient();
  // getSession() is used only to extract the raw token for forwarding to the API.
  // The API's requireUser middleware calls getUser() server-to-server to verify it.
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) redirect("/login");

  const rawJson = formData.get("bodyJson");
  if (typeof rawJson !== "string") {
    return { status: "error", message: "Something went wrong. Please try again." };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(rawJson);
  } catch {
    return { status: "error", message: "Something went wrong. Please try again." };
  }

  const parsed = CreateSessionBodySchema.safeParse(raw);
  if (!parsed.success) {
    const issues = mapZodIssuesToFieldIssues(parsed.error.issues);
    return {
      status: "error",
      message: "Some inputs are invalid. Please check and retry.",
      issues,
    };
  }

  const response = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${swimmerId}/sessions`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(parsed.data),
    },
  );

  if (response.status === 401) redirect("/api/signout");
  const body: unknown = await response.json().catch(() => null);

  // Silent lesson-link fallback (ADR 022 addendum). The server rejects
  // the POST with a 400 when the deep-linked lesson is in a bad state
  // (canceled, declined, swimmer not on it, not started yet). The
  // coach's evaluation itself is still valid — strip the link and
  // retry once, so a stale URL never costs the coach their work.
  const isLessonError =
    response.status === 400 &&
    parsed.data.lessonId !== undefined &&
    body !== null &&
    typeof body === "object" &&
    typeof (body as { error?: unknown }).error === "string" &&
    ((body as { error: string }).error).toLowerCase().includes("lesson");
  if (isLessonError) {
    const { lessonId: _stripped, ...rest } = parsed.data;
    const retry = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${swimmerId}/sessions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(rest),
      },
    );
    if (retry.status === 401) redirect("/api/signout");
    const retryBody: unknown = await retry.json().catch(() => null);
    return mapSubmitResponse(retry.status, retryBody);
  }

  return mapSubmitResponse(response.status, body);
}

export async function saveDraft(
  swimmerId: string,
  screenSlug: string,
  draftBody: SaveDraftBody,
): Promise<{ status: "saved"; id: string } | { status: "error"; message: string }> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) redirect("/login");

  const response = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${swimmerId}/drafts/${screenSlug}`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(draftBody),
    },
  );

  if (response.status === 401) redirect("/api/signout");
  if (response.status === 200) {
    const data = await response.json().catch(() => null) as { id?: string } | null;
    if (data?.id) return { status: "saved", id: data.id };
  }
  return { status: "error", message: "Could not save draft." };
}

// Awaitable so callers (Discard draft, undo-discard) can toast on failure
// instead of leaving the draft in the list while telling the user it was
// deleted. 401 → signed-out → caller treats as a success from the user's POV
// (the draft is unreachable). Any other non-2xx → { ok: false } with the
// status so the caller can decide whether to retry.
export async function deleteDraft(
  draftId: string,
): Promise<{ ok: true } | { ok: false; status: number }> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { ok: false, status: 401 };
  const response = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/coach/drafts/${draftId}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${session.access_token}` },
    },
  ).catch(() => null);
  if (response === null) return { ok: false, status: 0 };
  if (response.ok) return { ok: true };
  return { ok: false, status: response.status };
}

export async function fetchDependencyMapAction(
  swimmerId: string,
  screenSlug: string,
): Promise<{ ok: true; chain: Array<{ slug: string; grade: unknown; sortOrder: number }> | null } | { ok: false }> {
  const supabase = await createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { ok: false };
  const response = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${swimmerId}/sessions/dependency-map?screenSlug=${encodeURIComponent(screenSlug)}`,
    { headers: { Authorization: `Bearer ${session.access_token}` } },
  ).catch(() => null);
  if (!response?.ok) return { ok: false };
  const data: unknown = await response.json().catch(() => null);
  const chain = (data as { suggestion?: Array<{ slug: string; grade: unknown; sortOrder: number }> | null } | null)?.suggestion ?? null;
  return { ok: true, chain };
}

// PATCH /coach/sessions/:id as a server action (ADR 032). Mirrors
// submitEvaluation: reads bodyJson out of the FormData, forwards the auth
// token server-to-server, and returns an EvaluateState so useActionState can
// drive the submit button. On success, redirects to a sanitized returnTo.
// On 409 (stale ratingId), returns a dedicated status the client uses to
// show the "edited elsewhere" banner and refetch.
export async function patchSessionAction(
  sessionId: string,
  returnTo: string,
  _prev: EvaluateState,
  formData: FormData,
): Promise<EvaluateState> {
  const supabase = await createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) redirect("/login");

  const rawJson = formData.get("bodyJson");
  if (typeof rawJson !== "string") {
    return { status: "error", message: "Something went wrong. Please try again." };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(rawJson);
  } catch {
    return { status: "error", message: "Something went wrong. Please try again." };
  }

  const parsed = PatchSessionBodySchema.safeParse(raw);
  if (!parsed.success) {
    const issues = mapZodIssuesToFieldIssues(parsed.error.issues);
    return {
      status: "error",
      message: "Some inputs are invalid. Please check and retry.",
      issues,
    };
  }

  const response = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/coach/sessions/${sessionId}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(parsed.data),
    },
  );

  if (response.status === 401) redirect("/api/signout");

  // 409 means one of the submitted ratingIds was already superseded by
  // another tab since the GET. The client refetches and shows a banner.
  if (response.status === 409) {
    return { status: "stale" };
  }

  if (response.status === 200) {
    const safe = isSafeReturnTo(returnTo, publicEnv.siteUrl) ? returnTo : null;
    redirect(safe ?? "/dashboard");
  }

  const body: unknown = await response.json().catch(() => null);
  return mapSubmitResponse(response.status, body);
}

export async function fetchServerDraftsAction(swimmerId: string): Promise<import("@swim-app/shared").EvaluationDraft[]> {
  const supabase = await createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return [];
  const response = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${swimmerId}/drafts`,
    { headers: { Authorization: `Bearer ${session.access_token}` } },
  ).catch(() => null);
  if (!response?.ok) return [];
  const data: unknown = await response.json().catch(() => null);
  return (data as { drafts: import("@swim-app/shared").EvaluationDraft[] } | null)?.drafts ?? [];
}

export async function deleteSessionAction(sessionId: string): Promise<{ ok: boolean }> {
  const supabase = await createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return { ok: false };
  const response = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/coach/sessions/${sessionId}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${session.access_token}` },
    },
  ).catch(() => null);
  return { ok: response?.ok ?? false };
}
