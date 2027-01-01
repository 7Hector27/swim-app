"use server";

import { createClient } from "@/lib/supabase/server";
import { fetchCoachWeekSchedule, fetchRangeAvailability } from "@/lib/api/lessons";
import {
  WeekAvailabilityResponseSchema,
  type CoachBatchPreviewBody,
  type CoachBatchSubmitBody,
  type CoachCreateLessonBody,
  type CoachHouseholdSearchResponse,
  type LessonLocation,
  type WeekAvailabilityResponse,
} from "@swim-app/shared";
import {
  createCoachLesson,
  fetchCoachHouseholds,
  previewCoachBatch,
  submitCoachBatch,
  type CoachBatchPreviewResult,
  type CoachBatchSubmitResult,
  type CoachCreateLessonResult,
} from "@/lib/api/coachBooking";
import {
  fetchCoachFamilyHomePools,
  fetchCoachFamilySummary,
} from "@/lib/api/coachHouseholds";
import { loadError, type LoadResult } from "@/lib/loadResult";
import type { CoachWeekLesson } from "@/components/CoachTimePicker/helpers";
import { withoutArchivedSwimmers, type FamilyDetails } from "./helpers";

async function getAccessToken(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

// Return LoadResult through the action boundary so the picker can show an
// InlineError on load failure instead of "no results." Unwrapping to null
// collapsed 5xx and "truly no results" into one indistinguishable state;
// per the audit, a failed search must be visibly different from an empty one.
export async function searchHouseholdsAction(
  q: string,
): Promise<LoadResult<CoachHouseholdSearchResponse>> {
  const token = await getAccessToken();
  if (!token) return loadError("server");
  const result = await fetchCoachHouseholds(token, { q });
  return result.ok ? { ...result, data: result.data.map(withoutArchivedSwimmers) } : result;
}

export async function fetchCoachRangeAction(params: {
  date: string;
  durationMinutes: 30 | 45 | 60;
  locationId: string;
}): Promise<WeekAvailabilityResponse | null> {
  const token = await getAccessToken();
  if (!token) return null;
  // Coach booking has no 16-hour notice rule; ask the server to skip it.
  const result = await fetchRangeAvailability(token, {
    view: "week",
    ...params,
    coachBypassNotice: true,
  });
  if (result === null) return null;
  const parsed = WeekAvailabilityResponseSchema.safeParse(result);
  return parsed.success ? parsed.data : null;
}

// Returns every pending or approved lesson in the given LA Monday-anchored
// week, flattened to {startsAtUtc, durationMinutes, locationName}. Used by
// the custom time panel to run a client-side overlap check across ALL pools (the
// server's hard-reject rule — ADR 029). Empty array on error so the UI can
// still render; the server has the authoritative check.
export async function fetchCoachWeekLessonsAction(
  mondayStr: string,
): Promise<CoachWeekLesson[]> {
  const token = await getAccessToken();
  if (!token) return [];
  const result = await fetchCoachWeekSchedule(token, mondayStr);
  if (!result.ok) return [];
  const flat: CoachWeekLesson[] = [];
  for (const day of result.data.days) {
    for (const item of day.items) {
      flat.push({
        startsAtUtc: item.lesson.startsAt,
        durationMinutes: item.lesson.durationMinutes,
        locationName: item.locationName,
      });
    }
  }
  return flat;
}

export async function submitCoachBookingAction(
  body: CoachCreateLessonBody,
): Promise<CoachCreateLessonResult> {
  const token = await getAccessToken();
  if (!token) {
    return { kind: "error", message: "Session expired. Please sign in again." };
  }
  return createCoachLesson(token, body);
}

const FAMILY_DETAILS_MAX = 20;

// Owner name and balance for the family cards. GET /coach/households
// carries neither, so this reads each family's existing summary. The summary
// also holds the owner's email and phone; only the fields the page shows
// or prices with leave the server. A family whose summary fails is left out, and the card
// renders without those two lines.
export async function fetchFamilyDetailsAction(
  householdIds: string[],
): Promise<Record<string, FamilyDetails>> {
  const token = await getAccessToken();
  if (!token) return {};
  const entries = await Promise.all(
    householdIds.slice(0, FAMILY_DETAILS_MAX).map(async (householdId) => {
      const result = await fetchCoachFamilySummary(token, householdId);
      if ("kind" in result || !result.ok) return null;
      const { ownerFullName, balanceCents, alwaysChargeOneKidRate } = result.data;
      return [householdId, { ownerFullName, balanceCents, alwaysChargeOneKidRate }] as const;
    }),
  );
  return Object.fromEntries(entries.filter((entry) => entry !== null));
}

// ADR 040 — fetch the selected family's home pools (active + hidden) so
// the booking picker can list them alongside shared pools. Called from
// the client whenever the selected household changes.
export async function fetchFamilyHomePoolsAction(
  householdId: string,
): Promise<LessonLocation[]> {
  const token = await getAccessToken();
  if (!token) return [];
  const result = await fetchCoachFamilyHomePools(token, householdId);
  if ("kind" in result && result.kind === "not_found") return [];
  if (!("ok" in result) || !result.ok) return [];
  return result.data;
}

// ── Coach batch booking (preview + submit) ────────────────────────────────

export async function previewCoachBatchAction(
  body: CoachBatchPreviewBody,
): Promise<CoachBatchPreviewResult> {
  const token = await getAccessToken();
  if (!token) {
    return { kind: "error", message: "Session expired. Please sign in again." };
  }
  return previewCoachBatch(token, body);
}

export async function submitCoachBatchAction(
  body: CoachBatchSubmitBody,
): Promise<CoachBatchSubmitResult> {
  const token = await getAccessToken();
  if (!token) {
    return { kind: "error", message: "Session expired. Please sign in again." };
  }
  return submitCoachBatch(token, body);
}
