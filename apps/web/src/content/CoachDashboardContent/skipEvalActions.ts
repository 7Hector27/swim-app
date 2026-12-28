"use server";

import { createClient } from "@/lib/supabase/server";

// Dashboard-local wrappers for the skip / undo-skip POSTs on
// lesson_swimmers. The endpoints are coach-only; a 403 bubbles up as
// an error for the client to retry. Matches the pattern used by the
// pool-request actions in this folder.

export type SkipEvalResult =
  | { kind: "ok" }
  | { kind: "error"; message: string };

async function getAccessToken(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

async function postSkip(
  path: string,
  accessToken: string,
): Promise<SkipEvalResult> {
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}${path}`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
    if (response.status === 204) return { kind: "ok" };
    if (response.status === 404) {
      return { kind: "error", message: "Couldn't find that lesson." };
    }
    return { kind: "error", message: "Something went wrong. Please try again." };
  } catch {
    return { kind: "error", message: "Couldn't reach the server. Please try again." };
  }
}

export async function skipEvalAction(
  lessonId: string,
  swimmerId: string,
): Promise<SkipEvalResult> {
  const accessToken = await getAccessToken();
  if (!accessToken) return { kind: "error", message: "Please sign in and try again." };
  return postSkip(
    `/coach/lessons/${lessonId}/swimmers/${swimmerId}/skip-eval`,
    accessToken,
  );
}

export async function undoSkipEvalAction(
  lessonId: string,
  swimmerId: string,
): Promise<SkipEvalResult> {
  const accessToken = await getAccessToken();
  if (!accessToken) return { kind: "error", message: "Please sign in and try again." };
  return postSkip(
    `/coach/lessons/${lessonId}/swimmers/${swimmerId}/undo-skip-eval`,
    accessToken,
  );
}
