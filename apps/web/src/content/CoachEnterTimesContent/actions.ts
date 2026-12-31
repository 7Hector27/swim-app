"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  type Course,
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
// The server also adds the swimmer to the meet's entries roster inside the
// same transaction (idempotent via the unique index), so a per-swimmer save
// never has to touch the full-roster PUT — the two stopped racing each
// other that way.
export async function saveSwimmerBatch(
  input: SaveSwimmerBatchInput,
): Promise<SaveSwimmerBatchResult> {
  const token = await getToken();
  if (!token) redirect("/login");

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

  revalidatePath("/coach/meets");
  revalidatePath(`/coach/meets/${input.meetId}/enter`);
  revalidatePath(`/coach/meets/${input.meetId}`);
  return { status: "success" };
}

export type SkipSwimmerResult = { status: "success" } | { status: "error"; message: string };

// "Skip, didn't swim" takes the swimmer off the meet. The server refuses when
// they already have a swim there.
export async function skipSwimmer(meetId: string, swimmerId: string): Promise<SkipSwimmerResult> {
  const token = await getToken();
  if (!token) redirect("/login");

  const response = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/coach/meets/${meetId}/entries/${swimmerId}`,
    { method: "DELETE", headers: { Authorization: `Bearer ${token}` } },
  );
  if (response.status === 401) redirect("/api/signout");
  if (response.status === 409) {
    return {
      status: "error",
      message: "This swimmer already has times at this meet. Remove them first.",
    };
  }
  // 404 means they were never on the list, which is what Skip asks for.
  if (!response.ok && response.status !== 404) {
    return { status: "error", message: apiErrorMessage(undefined) };
  }

  revalidatePath("/coach/meets");
  revalidatePath(`/coach/meets/${meetId}/enter`);
  revalidatePath(`/coach/meets/${meetId}`);
  return { status: "success" };
}
