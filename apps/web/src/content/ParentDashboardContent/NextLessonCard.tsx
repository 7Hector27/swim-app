import type { UpcomingLesson } from "@swim-app/shared";

import NextLessonHero from "@/components/NextLessonHero";

const LA = "America/Los_Angeles";

interface Props {
  lesson: UpcomingLesson;
  nowIso: string;
}

// Hero card that anchors the parent dashboard with the next upcoming lesson.
// Layout and palette match docs/mocks/dashboard/dashboard-phone.html and
// dashboard-desktop.html; the dark variant inherits via tokens and the
// explicit box-shadow highlight on dark mode.
export default function NextLessonCard({ lesson, nowIso }: Props) {
  const startsAt = new Date(lesson.startsAt);
  const endsAt = new Date(startsAt.getTime() + lesson.durationMinutes * 60 * 1000);
  const now = new Date(nowIso);
  const relativeChip = relativeDayChip(startsAt, now);
  const dateLine = formatDateLine(startsAt);
  const timeRange = formatTimeRange(startsAt, endsAt);
  const statusLine = statusSubtitle(lesson.status);
  const swimmerNames = lesson.swimmers.map((swimmer) => swimmer.firstName).join(", ");
  const addressParts = [lesson.locationAddress, lesson.locationCity].filter(
    (part): part is string => !!part && part.length > 0,
  );
  const address = addressParts.join(", ");
  const directionsHref = buildDirectionsHref(lesson.locationName, address);

  return (
    <NextLessonHero>
      <div className="relative flex flex-col min-[1024px]:flex-row min-[1024px]:items-start min-[1024px]:gap-7">
        <div className="flex-1 min-w-0">
          <div className="flex gap-2">
            <span className="inline-flex items-center h-[26px] px-2.5 rounded-full bg-white/20 text-xs font-bold tracking-wider">
              NEXT LESSON
            </span>
            {relativeChip && (
              <span className="inline-flex items-center h-[26px] px-2.5 rounded-full bg-hero-chip-background text-hero-chip-text text-xs font-bold">
                {relativeChip}
              </span>
            )}
          </div>

          <p className="mt-3.5 font-heading font-bold text-2xl leading-[1.05] min-[1024px]:text-4xl">
            {dateLine}
          </p>
          <p className="mt-1.5 text-xl font-bold">{timeRange}</p>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-hero-text-secondary">
            <CheckIcon />
            {statusLine}
          </p>

          <div className="mt-3.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-hero-text-body">
            {swimmerNames && (
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <PersonIcon />
                {swimmerNames}
              </span>
            )}
            <span className="inline-flex items-start gap-1.5">
              <span className="mt-0.5">
                <PinIcon />
              </span>
              <span className="min-w-0">
                {lesson.locationName}
                {address && (
                  <>
                    <br className="min-[1024px]:hidden" />
                    <span className="text-hero-text-muted min-[1024px]:ml-1">
                      <span className="hidden min-[1024px]:inline">· </span>
                      {address}
                    </span>
                  </>
                )}
              </span>
            </span>
          </div>
        </div>

        <div className="relative mt-4 min-[1024px]:mt-0 min-[1024px]:w-[220px] min-[1024px]:flex-none">
          <div className="grid grid-cols-3 gap-2 min-[1024px]:grid-cols-1">
            {directionsHref && (
              <ActionTile
                href={directionsHref}
                label="Directions"
                icon={<NavArrowIcon />}
                external
              />
            )}
            <ActionTile
              href={`/api/lessons/${lesson.id}/calendar.ics`}
              label="Add to calendar"
              icon={<CalendarIcon />}
              external
              compactLabel="Calendar"
            />
            <ActionTile
              href={`/dashboard/lessons/${lesson.id}/reschedule`}
              label="Reschedule"
              icon={<RepeatIcon />}
            />
          </div>
        </div>
      </div>
    </NextLessonHero>
  );
}

function ActionTile({
  href,
  label,
  compactLabel,
  icon,
  external,
}: {
  href: string;
  label: string;
  icon: React.ReactNode;
  compactLabel?: string;
  external?: boolean;
}) {
  const extraProps = external
    ? { target: "_blank", rel: "noopener noreferrer" }
    : {};
  return (
    <a
      href={href}
      {...extraProps}
      className="flex flex-col items-center justify-center gap-1 h-[60px] rounded-2xl bg-white/10 text-white text-sm font-semibold transition-colors hover:bg-white/20
        min-[1024px]:flex-row min-[1024px]:gap-2.5 min-[1024px]:h-[46px] min-[1024px]:justify-start min-[1024px]:px-4"
    >
      {icon}
      <span className="min-[1024px]:hidden">{compactLabel ?? label}</span>
      <span className="hidden min-[1024px]:inline">{label}</span>
    </a>
  );
}

function statusSubtitle(status: UpcomingLesson["status"]): string {
  switch (status) {
    case "approved":
      return "Confirmed";
    case "pending":
      return "Waiting for Jason";
    case "declined":
      return "Declined";
    case "expired":
      return "Expired";
    case "canceled":
      return "Canceled";
    case "no_show":
      return "Missed";
    case "completed":
      return "Completed";
    default:
      return "";
  }
}

function formatDateLine(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).formatToParts(date);
  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${weekday}, ${month} ${day}`;
}

function formatTimeRange(start: Date, end: Date): string {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const startParts = fmt.formatToParts(start);
  const endParts = fmt.formatToParts(end);
  const startPeriod = startParts.find((part) => part.type === "dayPeriod")?.value;
  const endPeriod = endParts.find((part) => part.type === "dayPeriod")?.value;
  const endStr = fmt.format(end);
  if (startPeriod !== undefined && startPeriod === endPeriod) {
    const startShort = startParts
      .filter((part) => part.type !== "dayPeriod")
      .map((part) => part.value)
      .join("")
      .trimEnd();
    return `${startShort} to ${endStr}`;
  }
  return `${fmt.format(start)} to ${endStr}`;
}

function laCalendarKey(instant: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: LA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function relativeDayChip(start: Date, now: Date): string | null {
  const startKey = laCalendarKey(start);
  const todayKey = laCalendarKey(now);
  const [y, m, d] = startKey.split("-").map(Number);
  const [ty, tm, td] = todayKey.split("-").map(Number);
  if (y === undefined || m === undefined || d === undefined) return null;
  if (ty === undefined || tm === undefined || td === undefined) return null;
  const diffDays = Math.round(
    (Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86_400_000,
  );
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Tomorrow";
  if (diffDays < 7) return `In ${diffDays} days`;
  return null;
}

function buildDirectionsHref(name: string, address: string): string | null {
  const query = address ? `${name}, ${address}` : name;
  if (!query) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}`;
}

function PersonIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--color-hero-check)"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function NavArrowIcon() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 11l18-8-8 18-2-8-8-2z" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" />
    </svg>
  );
}

function RepeatIcon() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 11a8 8 0 1 0-2.3 5.7" />
      <path d="M20 4v7h-7" />
    </svg>
  );
}
