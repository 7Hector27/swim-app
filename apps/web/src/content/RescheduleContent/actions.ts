"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { apiErrorMessage } from "@/lib/apiErrorMessage";

// The parent reschedule action surfaces a typed shortfall so
// RescheduleContent can render the inline "Buy lessons" affordance
// instead of a generic error. The API response for 422
// insufficient_balance (apps/api/src/routes/lessons.ts:2340-2347)
// carries balanceCents (available after refund), priceCents (the new
// charge), and shortfallCents (price minus balance). See coachBooking.ts
// for the same pattern on the coach booking surface.
export type RescheduleState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | {
      status: "insufficient_balance";
      balanceCents: number;
      priceCents: number;
      shortfallCents: number;
    };

function readInsufficientBalance(
  body: unknown,
):
  | { balanceCents: number; priceCents: number; shortfallCents: number }
  | null {
  if (typeof body !== "object" || body === null) return null;
  const record = body as Record<string, unknown>;
  if (record.error !== "insufficient_balance") return null;
  if (
    typeof record.balanceCents !== "number" ||
    typeof record.priceCents !== "number" ||
    typeof record.shortfallCents !== "number"
  ) {
    return null;
  }
  return {
    balanceCents: record.balanceCents,
    priceCents: record.priceCents,
    shortfallCents: record.shortfallCents,
  };
}

export async function rescheduleLessonAction(
  _prev: RescheduleState,
  formData: FormData,
): Promise<RescheduleState> {
  const lessonId = formData.get("lessonId");
  const oldStartsAt = formData.get("oldStartsAt");
  const newStartsAt = formData.get("newStartsAt");
  const durationMinutes = formData.get("durationMinutes");
  const locationId = formData.get("locationId");

  if (
    typeof lessonId !== "string" ||
    typeof oldStartsAt !== "string" ||
    typeof newStartsAt !== "string" ||
    !newStartsAt
  ) {
    return { status: "error", message: "Missing required fields." };
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { status: "error", message: "Session expired. Please sign in again." };

  const patchBody: Record<string, unknown> = { startsAt: newStartsAt };
  if (typeof durationMinutes === "string" && durationMinutes) {
    patchBody.durationMinutes = Number(durationMinutes);
  }
  if (typeof locationId === "string" && locationId) {
    patchBody.locationId = locationId;
  }

  let responseStatus: number;
  let responseBody: unknown = null;
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/lessons/${lessonId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(patchBody),
    });
    responseStatus = response.status;
    try {
      responseBody = await response.json();
    } catch {
      // non-JSON body
    }
  } catch {
    return { status: "error", message: "Could not reach the server. Please try again." };
  }

  if (responseStatus >= 200 && responseStatus < 300) {
    redirect(`/dashboard?rescheduled=${lessonId}&from=${encodeURIComponent(oldStartsAt)}`);
  }

  const code = (responseBody as { error?: string } | null)?.error;
  if (responseStatus === 403)
    return { status: "error", message: "You don't have permission to reschedule this lesson." };
  if (responseStatus === 422 && code === "insufficient_balance") {
    const shortfall = readInsufficientBalance(responseBody);
    if (shortfall) {
      return {
        status: "insufficient_balance",
        balanceCents: shortfall.balanceCents,
        priceCents: shortfall.priceCents,
        shortfallCents: shortfall.shortfallCents,
      };
    }
    // Body shape was unexpected; fall back to a plain message so the
    // parent still sees something actionable instead of a silent fail.
    return { status: "error", message: apiErrorMessage("insufficient_balance") };
  }
  if (code) return { status: "error", message: apiErrorMessage(code) };
  return { status: "error", message: apiErrorMessage(undefined) };
}

export async function cancelLessonAction(
  _prev: RescheduleState,
  formData: FormData,
): Promise<RescheduleState> {
  const lessonId = formData.get("lessonId");
  if (typeof lessonId !== "string") return { status: "error", message: "Missing lesson ID." };

  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { status: "error", message: "Session expired. Please sign in again." };

  let responseStatus: number;
  let responseBody: unknown = null;
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/lessons/${lessonId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    responseStatus = response.status;
    try {
      responseBody = await response.json();
    } catch {
      // non-JSON body
    }
  } catch {
    return { status: "error", message: "Could not reach the server. Please try again." };
  }

  if (responseStatus >= 200 && responseStatus < 300) redirect("/dashboard");

  const code = (responseBody as { error?: string } | null)?.error;
  if (code === "lesson_not_active")
    return { status: "error", message: apiErrorMessage("lesson_not_active") };
  return { status: "error", message: "Could not cancel this lesson. Please try again." };
}
