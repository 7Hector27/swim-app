import {
  clampSwimmerCount,
  closureCoversDate,
  isParentBookableLength,
  resolveDefaultPool,
  shortestAllowedLength,
  yearlyClosureCoversDate,
  type CoachBookingWarnings,
  type CoachChargeType,
  type CoachHouseholdSearchResult,
  type CoachHouseholdSearchSwimmer,
  type LessonDurationMinutes,
  type LessonLocation,
  type PoolClosure,
  type PoolClosureYearly,
} from "@swim-app/shared";

import {
  formatDateShort,
  formatLessonTime,
  formatWeekdayShort,
  laDateOfIso,
} from "@/components/CoachTimePicker/helpers";

export type BookingStep = "who" | "when" | "done";
export type BookingMode = "single" | "several" | "weekly";

export const MAX_SWIMMERS = 4;

// The owner name and balance behind a family card. Kept to these two fields
// on purpose: contact details never reach the booking page.
export interface FamilyDetails {
  ownerFullName: string | null;
  balanceCents: number;
  // ADR 043 §3: this family pays the 1-swimmer price for every lesson.
  alwaysChargeOneKidRate: boolean;
}

// What the Done step needs, in one shape for every mode.
export interface BookedResult {
  lessonIds: string[];
  dates: { startsAt: string; locationName: string }[];
  durationMinutes: number;
  chargeType: CoachChargeType;
  chargedCents: number;
}

export interface SelectedLocation {
  id: string;
  name: string;
  isHomePool: boolean;
  // ADR 040. When true (home pool only) the resolver picks this id over
  // the shared top-priority pool on this family's booking flow.
  isDefaultHomePool: boolean;
  // Priority sorts shared-pool candidates. Home pools stay at a sentinel
  // priority so they don't win the shared-fallback leg of the resolver.
  priority: number;
}

// Returns the active (non-archived) swimmers from a household search result.
export function activeSwimmers(
  household: CoachHouseholdSearchResult,
): CoachHouseholdSearchSwimmer[] {
  return household.swimmers.filter((swimmer) => !swimmer.isArchived);
}

// The search API includes archived swimmers. Server code runs every family
// through this so their names never reach the browser.
export function withoutArchivedSwimmers(
  household: CoachHouseholdSearchResult,
): CoachHouseholdSearchResult {
  return { ...household, swimmers: activeSwimmers(household) };
}

// Resolves the pre-filled swimmer id from a /coach/book query string
// against a loaded household. Returns an empty array when no household
// is pre-filled, no swimmer is pre-filled, the swimmer doesn't belong
// to the household, or the swimmer is archived. Called from both the
// server page (page.tsx) and the client orchestrator — this lives in a
// no-directive module so the server component can import it without
// pulling the "use client" boundary into a server render.
export function computeInitialSwimmerIds(
  household: CoachHouseholdSearchResult | null,
  prefillSwimmerId: string | undefined,
): string[] {
  if (!household || !prefillSwimmerId) return [];
  const match = activeSwimmers(household).find((swimmer) => swimmer.id === prefillSwimmerId);
  return match ? [match.id] : [];
}

// "Carbajal household" reads as "Carbajal family". Names the family chose
// themselves ("The Smiths") stay as they are.
export function familyLabel(householdName: string): string {
  return householdName.replace(/\s+household$/i, " family");
}

// "Carbajal", for "Book another for Carbajal".
export function familyShortName(householdName: string): string {
  return householdName.replace(/\s+(household|family)$/i, "");
}

// The one active swimmer a search points at, or null. An exact first name
// wins over a partial match, so "Ann" picks Ann and not Anna. A match on the
// last name alone names the whole family, so it picks nobody.
export function matchedSwimmerId(
  household: CoachHouseholdSearchResult,
  query: string,
): string | null {
  const needle = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (needle === "") return null;
  const swimmers = activeSwimmers(household);
  const exact = swimmers.filter((swimmer) => swimmer.firstName.toLowerCase() === needle);
  if (exact.length === 1) return exact[0]?.id ?? null;
  const partial = swimmers.filter((swimmer) => {
    const firstName = swimmer.firstName.toLowerCase();
    const fullName = `${firstName} ${swimmer.lastName.toLowerCase()}`;
    return firstName.includes(needle) || fullName.startsWith(needle);
  });
  return partial.length === 1 ? (partial[0]?.id ?? null) : null;
}

export function swimmerFullName(swimmer: { firstName: string; lastName: string }): string {
  return `${swimmer.firstName} ${swimmer.lastName}`;
}

// Picked swimmers in household order. Archived swimmers never come through.
export function pickedSwimmers(
  household: CoachHouseholdSearchResult,
  swimmerIds: readonly string[],
): CoachHouseholdSearchSwimmer[] {
  return activeSwimmers(household).filter((swimmer) => swimmerIds.includes(swimmer.id));
}

// "Tue, Dec 29 · 4:30 PM"
export function formatDateAndTime(isoUtc: string): string {
  return `${formatDateShort(laDateOfIso(isoUtc))} · ${formatLessonTime(isoUtc)}`;
}

// Label for the one primary button. It always says what a tap will do.
export function bookButtonLabel(
  mode: BookingMode,
  singleStart: string | null,
  lessonCount: number,
): string {
  if (mode === "single") {
    if (singleStart === null) return "Pick a time first";
    const weekday = formatWeekdayShort(laDateOfIso(singleStart));
    return `Book ${weekday} ${formatLessonTime(singleStart)}`;
  }
  if (lessonCount === 0) return "Pick your dates first";
  return `Book ${lessonCount} ${lessonCount === 1 ? "lesson" : "lessons"}`;
}

// The API answers with a short code ("start_in_past") on most failures.
// Codes never reach the screen.
export function submitErrorCopy(message: string): string {
  if (message === "start_in_past") return "That time has already passed. Pick another one.";
  if (message === "home_pool_not_approved") {
    return "This home pool isn't approved. Pick another pool.";
  }
  if (message === "pool_unavailable") {
    return "This pool isn't available anymore. Pick another pool.";
  }
  if (message === "swimmer_removed" || message === "swimmers_not_in_household") {
    return "One of these swimmers isn't on this family's account anymore. Pick who's swimming again.";
  }
  return /^[a-z0-9_]+$/.test(message) ? "That didn't go through. Try again." : message;
}

// Human copy for each warning, shown beside its checkbox in the summary.
// Takes `bookingMaxAdvanceWeeks` from the server config so the max-advance
// line stays in sync if the limit changes.
export function warningCopy(bookingMaxAdvanceWeeks: number): Record<keyof CoachBookingWarnings, string> {
  return {
    outsideHours: "Outside your teaching hours.",
    maxAdvanceExceeded: `More than ${bookingMaxAdvanceWeeks} weeks away.`,
    travelBufferViolated: "Travel buffer with another lesson is too tight.",
    dailyCapExceeded: "This day will exceed your daily lesson cap.",
    blockedTimeOverlap: "Overlaps a blocked time on your schedule.",
  };
}

// Returns the subset of warning keys that are TRUE.
export function activeWarningKeys(
  warnings: CoachBookingWarnings,
): Array<keyof CoachBookingWarnings> {
  return (Object.keys(warnings) as Array<keyof CoachBookingWarnings>).filter(
    (key) => warnings[key],
  );
}

// Zero-filled warnings object (used when no warnings fired).
export function emptyWarnings(): CoachBookingWarnings {
  return {
    outsideHours: false,
    maxAdvanceExceeded: false,
    travelBufferViolated: false,
    dailyCapExceeded: false,
    blockedTimeOverlap: false,
  };
}

// Builds the Pool chips. Family's active, approved
// home pools come first (ADR 040 — any number, each with its own name
// and default flag), then every active named pool. The API refuses
// bookings at a home pool the coach hasn't approved (ADR 044).
export function buildLocationOptions(
  household: CoachHouseholdSearchResult | null,
  namedPools: LessonLocation[],
  homePools: LessonLocation[] = [],
): SelectedLocation[] {
  const options: SelectedLocation[] = [];
  if (household) {
    for (const pool of homePools) {
      if (!pool.isActive || pool.approvalStatus !== "approved") continue;
      options.push({
        id: pool.id,
        name: pool.name,
        isHomePool: true,
        isDefaultHomePool: pool.isDefaultHomePool,
        priority: pool.priority,
      });
    }
  }
  for (const pool of namedPools) {
    if (!pool.isHomePool) {
      options.push({
        id: pool.id,
        name: pool.name,
        isHomePool: false,
        isDefaultHomePool: false,
        priority: pool.priority,
      });
    }
  }
  return options;
}

interface ClosureData {
  oneOff: readonly PoolClosure[];
  yearly: readonly PoolClosureYearly[];
}

// The pool to preselect for a date. The family's default home pool wins,
// then the first shared pool that isn't closed that day.
export function defaultPoolFor(
  options: readonly SelectedLocation[],
  closures: ClosureData,
  date: string,
): string | null {
  const resolved = resolveDefaultPool({
    pools: options.map((option) => ({ ...option, isActive: true })),
    oneOffClosures: closures.oneOff,
    yearlyClosures: closures.yearly,
    forDateLA: date,
  });
  return resolved ?? options[0]?.id ?? null;
}

export function closedPoolIds(closures: ClosureData, date: string): Set<string> {
  return new Set([
    ...closures.oneOff
      .filter((closure) => closureCoversDate(closure, date))
      .map((closure) => closure.locationId),
    ...closures.yearly
      .filter((closure) => yearlyClosureCoversDate(closure, date))
      .map((closure) => closure.locationId),
  ]);
}

// One lesson and Weekly let the coach book any length. The Several dates
// endpoint holds every pick to the family rule (ADR 043).
export function isLengthAllowed(
  mode: BookingMode,
  durationMinutes: LessonDurationMinutes,
  swimmerCount: number,
): boolean {
  return (
    mode !== "several" || isParentBookableLength(durationMinutes, clampSwimmerCount(swimmerCount))
  );
}

export function effectiveLength(
  mode: BookingMode,
  durationMinutes: LessonDurationMinutes,
  swimmerCount: number,
): LessonDurationMinutes {
  return isLengthAllowed(mode, durationMinutes, swimmerCount)
    ? durationMinutes
    : shortestAllowedLength(clampSwimmerCount(swimmerCount));
}

// One pick per day. The same time again removes it, another time that day
// replaces it.
export function togglePick(picks: readonly string[], startsAt: string): string[] {
  if (picks.includes(startsAt)) return picks.filter((pick) => pick !== startsAt);
  const date = laDateOfIso(startsAt);
  return [...picks.filter((pick) => laDateOfIso(pick) !== date), startsAt].sort();
}
