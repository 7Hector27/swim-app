"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  type Course,
  ReplaceMeetEntriesBodySchema,
  SaveSwimmerMeetBodySchema,
  type SaveSwimmerMeetRowError,
  type SwimStroke,
} from "@swim-app/shared";
import { createClient } from "@/lib/supabase/server";
import { apiErrorMessage } from "@/lib/apiErrorMessage";

async function getToken(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export type SaveSwimmerBatchInput = {
  meetId: string;
  swimmerId: string;
  creates: Array<{
    eventDistance: number;
    eventStroke: SwimStroke;
    course: Course;
    timeString: string | undefined;
    isDq: boolean;
  }>;
  patches: Array<{
    swimId: string;
    timeString: string | undefined;
    isDq: boolean;
    eventDistance?: number;
    eventStroke?: SwimStroke;
  }>;
  deletes: string[];
};

export type SaveSwimmerBatchResult =
  | { status: "success" }
  | { status: "error"; message: string };

// Persist one swimmer's edits at a meet atomically. The backing endpoint
// applies creates / patches / deletes inside a single DB transaction so any
// validation failure leaves saved data exactly as it was before the request.
// If the swimmer isn't on the meet's entries list yet, we add them first in
// a separate call — that's idempotent and won't be rolled back by the save
// (acceptable: the roster edit is independent of the per-swim save).
export async function saveSwimmerBatch(
  input: SaveSwimmerBatchInput,
): Promise<SaveSwimmerBatchResult> {
  const token = await getToken();
  if (!token) redirect("/login");

  if (input.creates.length > 0) {
    await ensureEntered(input.meetId, input.swimmerId, token);
  }

  const parsed = SaveSwimmerMeetBodySchema.safeParse({
    deleteSwimIds: input.deletes,
    patches: input.patches.map((patch) => ({
      swimId: patch.swimId,
      ...(patch.timeString !== undefined && { timeString: patch.timeString }),
      isDq: patch.isDq,
      ...(patch.eventDistance !== undefined && { eventDistance: patch.eventDistance }),
      ...(patch.eventStroke !== undefined && { eventStroke: patch.eventStroke }),
    })),
    creates: input.creates.map((row) => ({
      eventDistance: row.eventDistance,
      eventStroke: row.eventStroke,
      course: row.course,
      ...(row.timeString !== undefined && { timeString: row.timeString }),
      isDq: row.isDq,
    })),
  });
  if (!parsed.success) {
    return { status: "error", message: "Some rows are missing required fields." };
  }

  const response = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/coach/meets/${input.meetId}/swimmers/${input.swimmerId}/save`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(parsed.data),
    },
  );

  if (response.status === 401) redirect("/api/signout");

  if (response.status === 422) {
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
      rowErrors?: SaveSwimmerMeetRowError[];
    };
    if (body.error === "save_validation_failed" && Array.isArray(body.rowErrors)) {
      const first = body.rowErrors[0]?.error;
      return { status: "error", message: apiErrorMessage(first) };
    }
    return { status: "error", message: apiErrorMessage(body.error) };
  }

  if (!response.ok) {
    return { status: "error", message: apiErrorMessage(undefined) };
  }

  revalidatePath(`/coach/meets/${input.meetId}/enter`);
  revalidatePath(`/coach/meets/${input.meetId}`);
  return { status: "success" };
}

// Idempotent: adds `swimmerId` to the meet's entries list if not already
// there. Uses the full-replacement PUT endpoint. A failure here is not
// fatal — the UI's save flow still succeeds; the swimmer just won't appear
// on the "who's swimming" progress count until a subsequent request syncs.
async function ensureEntered(meetId: string, swimmerId: string, token: string): Promise<void> {
  const current = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/coach/meets/${meetId}/entries`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!current.ok) return;
  const body = (await current.json().catch(() => ({ entries: [] }))) as {
    entries?: Array<{ swimmerId: string }>;
  };
  const existingIds = (body.entries ?? []).map((row) => row.swimmerId);
  if (existingIds.includes(swimmerId)) return;

  const nextIds = [...existingIds, swimmerId];
  const parsed = ReplaceMeetEntriesBodySchema.safeParse({ swimmerIds: nextIds });
  if (!parsed.success) return;
  await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/meets/${meetId}/entries`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(parsed.data),
  });
}
