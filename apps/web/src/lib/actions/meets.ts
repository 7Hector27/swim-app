"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  PatchMeetBodySchema,
  ReplaceMeetEntriesBodySchema,
  type MeetGroup,
  type PatchMeetBody,
} from "@swim-app/shared";
import { createClient } from "@/lib/supabase/server";
import { toPickerSwimmer, type PickerSwimmer } from "@/components/SwimmerPicker/helpers";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import { fetchCoachSwimmers } from "@/lib/api/coachSwimmers";
import { fetchMeetEntries, fetchMeetGroups } from "@/lib/api/meets";

async function getToken(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

// ── Who's swimming ───────────────────────────────────────────────────────────

export interface MeetRoster {
  swimmers: PickerSwimmer[];
  groups: MeetGroup[];
  // Everyone on the meet: its list, plus anyone with a saved swim.
  rosterIds: string[];
  idsWithTimes: string[];
}

// Everything the edit dialog needs to change who's swimming. Null when it
// couldn't be loaded.
export async function loadMeetRoster(meetId: string): Promise<MeetRoster | null> {
  const token = await getToken();
  if (!token) redirect("/login");

  const [swimmers, groups, entries] = await Promise.all([
    fetchCoachSwimmers(token),
    fetchMeetGroups(token),
    fetchMeetEntries(meetId, token),
  ]);
  if (!swimmers.ok || !entries.ok) return null;

  const idsWithTimes = entries.data.swimmerIdsWithTimes;
  return {
    swimmers: swimmers.data.map(toPickerSwimmer),
    // Without the groups the coach can still pick swimmers one by one.
    groups: groups.ok ? groups.groups : [],
    rosterIds: [
      ...new Set([...idsWithTimes, ...entries.data.entries.map((entry) => entry.swimmerId)]),
    ],
    idsWithTimes,
  };
}

// ── Edit header + standard set ───────────────────────────────────────────────

export type PatchMeetResult =
  | { status: "success" }
  | { status: "error"; message: string };

export async function patchMeetHeader(
  meetId: string,
  body: PatchMeetBody,
): Promise<PatchMeetResult> {
  const token = await getToken();
  if (!token) redirect("/login");

  const parsed = PatchMeetBodySchema.safeParse(body);
  if (!parsed.success) {
    return { status: "error", message: "Nothing to update." };
  }

  const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/meets/${meetId}`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(parsed.data),
  });
  if (response.status === 401) redirect("/api/signout");
  if (response.status === 422) {
    const errBody = (await response.json().catch(() => ({}))) as { error?: string };
    if (errBody.error === "meet_date_after_existing_swim") {
      return {
        status: "error",
        message:
          "This date is after an already-recorded result. Fix the result first, or pick an earlier date.",
      };
    }
    if (errBody.error === "meet_date_before_existing_swim") {
      return {
        status: "error",
        message:
          "This date is before an already-recorded result. Fix the result first, or pick a later date.",
      };
    }
    if (errBody.error === "course_locked_with_swims") {
      return {
        status: "error",
        message:
          "The course can't change once the meet has times. Each saved swim is tagged with the meet's course.",
      };
    }
    if (errBody.error === "invalid_standard_set") {
      return { status: "error", message: "That standards set doesn't exist." };
    }
    return { status: "error", message: apiErrorMessage(errBody.error) };
  }
  if (!response.ok) return { status: "error", message: apiErrorMessage(undefined) };
  revalidatePath(`/coach/meets/${meetId}`);
  return { status: "success" };
}

// ── Replace entries roster ───────────────────────────────────────────────────

export async function replaceMeetEntries(
  meetId: string,
  swimmerIds: string[],
): Promise<PatchMeetResult> {
  const token = await getToken();
  if (!token) redirect("/login");

  const parsed = ReplaceMeetEntriesBodySchema.safeParse({ swimmerIds });
  if (!parsed.success) {
    return { status: "error", message: "Couldn't update who's swimming." };
  }
  const response = await fetch(
    `${process.env.NEXT_PUBLIC_API_URL}/coach/meets/${meetId}/entries`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(parsed.data),
    },
  );
  if (response.status === 401) redirect("/api/signout");
  if (!response.ok) {
    const errBody = (await response.json().catch(() => ({}))) as { error?: string };
    if (errBody.error === "swimmer_has_swims") {
      return {
        status: "error",
        message:
          "Someone you took off has times at this meet now. Close this and open it again to see the latest list.",
      };
    }
    return { status: "error", message: apiErrorMessage(errBody.error) };
  }
  revalidatePath(`/coach/meets/${meetId}`);
  return { status: "success" };
}

// ── Delete the meet ──────────────────────────────────────────────────────────

export type DeleteMeetResult =
  | { status: "success" }
  | { status: "error"; message: string };

export async function deleteMeet(meetId: string): Promise<DeleteMeetResult> {
  const token = await getToken();
  if (!token) redirect("/login");

  const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/meets/${meetId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status === 401) redirect("/api/signout");
  if (!response.ok) {
    return { status: "error", message: apiErrorMessage(undefined) };
  }
  revalidatePath("/coach/meets");
  return { status: "success" };
}
