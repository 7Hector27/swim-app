import type { LessonLocation, LessonStatus } from "@swim-app/shared";

const LA_TIMEZONE = "America/Los_Angeles";

export function formatShortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA_TIMEZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

export function formatBookedOn(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA_TIMEZONE,
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(iso));
}

export function formatTime(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA_TIMEZONE,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function formatLongDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA_TIMEZONE,
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date(iso));
}

// Return LA calendar day as YYYY-MM-DD so day math ignores UTC offset and DST.
function laYmd(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: LA_TIMEZONE }).format(new Date(iso));
}

function daysBetweenYmd(fromYmd: string, toYmd: string): number {
  const fromUtc = Date.UTC(
    Number(fromYmd.slice(0, 4)),
    Number(fromYmd.slice(5, 7)) - 1,
    Number(fromYmd.slice(8, 10)),
  );
  const toUtc = Date.UTC(
    Number(toYmd.slice(0, 4)),
    Number(toYmd.slice(5, 7)) - 1,
    Number(toYmd.slice(8, 10)),
  );
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

export function formatCountdown(startsAtIso: string, nowIso: string): string {
  const diff = daysBetweenYmd(laYmd(nowIso), laYmd(startsAtIso));
  if (diff === 0) return "TODAY";
  if (diff === 1) return "TOMORROW";
  if (diff > 1) return `IN ${diff} DAYS`;
  if (diff === -1) return "1 DAY AGO";
  return `${-diff} DAYS AGO`;
}

export function initialFor(firstName: string): string {
  const trimmed = firstName.trim();
  return trimmed.length > 0 ? trimmed.charAt(0).toUpperCase() : "?";
}

export interface SwimmerRowInfo {
  colorIndex: number;
  age: number | null;
}

// Map a swimmer id to its color index (order within the household) and
// current age. Swimmers not in the household list (e.g. removed after
// the lesson was booked) fall back to colorIndex 0 and no age.
export function swimmerRowInfo(
  swimmerId: string,
  householdSwimmers: ReadonlyArray<{ id: string; ageYears: number | null }>,
): SwimmerRowInfo {
  const index = householdSwimmers.findIndex((candidate) => candidate.id === swimmerId);
  if (index === -1) return { colorIndex: 0, age: null };
  return { colorIndex: index, age: householdSwimmers[index]?.ageYears ?? null };
}

// Build a Google Maps search URL for a lesson. Empty address = scrubbed
// stub (docs/plans/pool-delete.md); fall back to the pool name so the
// map link still resolves. Returns null for a stub pool with no address
// at all — the caller hides the Directions pill.
export function buildMapHref(
  location: LessonLocation | null,
  locationName: string,
): string | null {
  if (location === null) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(locationName)}`;
  }
  if (location.address === "") return null;
  const query = `${location.address}, ${location.city}, ${location.state} ${location.zip}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function fullAddressLine(location: LessonLocation): string {
  return `${location.address}, ${location.city}, ${location.state} ${location.zip}`;
}

// Status presentation on the navy hero. Icon + text guarantees status is
// never signaled by color alone. Reasons for each mapping:
//   approved  → green  (success)
//   pending   → amber  (needs attention; matches lesson3-* mocks)
//   completed → muted  (archival; no action)
//   canceled  → muted  (archival; no action)
//   declined  → danger (coach rejection; matches LessonStatusBadge)
//   no_show   → danger (parents see "Missed"; matches LessonStatusBadge)
//   expired   → muted  (never confirmed in time; archival)
export type HeroStatusTone = "success" | "warning" | "muted" | "danger";

export interface HeroStatusPresentation {
  label: string;
  tone: HeroStatusTone;
  icon: "check" | "clock" | "ban" | "x" | "alert";
}

export function heroStatusPresentation(status: LessonStatus): HeroStatusPresentation {
  if (status === "approved") return { label: "Confirmed", tone: "success", icon: "check" };
  if (status === "pending") {
    return { label: "Waiting for Coach Jason", tone: "warning", icon: "clock" };
  }
  if (status === "completed") return { label: "Completed", tone: "muted", icon: "check" };
  if (status === "canceled") return { label: "Canceled", tone: "muted", icon: "ban" };
  if (status === "declined") return { label: "Declined", tone: "danger", icon: "x" };
  if (status === "no_show") return { label: "Missed", tone: "danger", icon: "alert" };
  return { label: "Expired", tone: "muted", icon: "clock" };
}
