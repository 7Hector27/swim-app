import type { CoachScheduleLessonItem, MeResponse } from "@swim-app/shared";
import { todayLA } from "@swim-app/shared";

import CoachPageHeader from "@/components/CoachPageHeader";
import { fetchCoachEvaluationsToFinish } from "@/lib/api/coachEvaluationsToFinish";
import { fetchCoachPendingHomePools } from "@/lib/api/coachHouseholds";
import { fetchCoachSwimmers } from "@/lib/api/coachSwimmers";
import {
  coachGetPendingLessons,
  fetchCoachSchedule,
  fetchCoachWeekSchedule,
} from "@/lib/api/lessons";
import FindSwimmerCard from "./FindSwimmerCard";
import NextLessonCard from "./NextLessonCard";
import ThisWeekCard from "./ThisWeekCard";
import TodayCard from "./TodayCard";
import WaitingOnYouCard from "./WaitingOnYouCard";
import { dateEyebrow, greetingFor } from "./helpers";

interface Props {
  accessToken: string;
  profile: MeResponse;
}

// Monday-first week start for the LA calendar day passed in.
// Sunday (JS getUTCDay=0) maps to the preceding Monday (-6);
// Monday (1) stays put; Tuesday (2) goes back one day; etc.
function mondayOfWeek(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number) as [number, number, number];
  const utc = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = utc.getUTCDay();
  const offset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  utc.setUTCDate(utc.getUTCDate() + offset);
  return utc.toISOString().slice(0, 10);
}

// Advance an LA calendar date ("YYYY-MM-DD") by N days without crossing
// through a Date object's local timezone (which would shift relative to
// UTC on DST days).
function addDaysISO(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.split("-").map(Number) as [number, number, number];
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return utc.toISOString().slice(0, 10);
}

function buildDirectionsHref(item: CoachScheduleLessonItem): string | null {
  const streetParts = [
    item.locationAddress,
    item.locationCity,
    item.locationState,
    item.locationZip,
  ].filter((part): part is string => part !== null && part !== "");
  if (streetParts.length < 2) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(streetParts.join(", "))}`;
}

export default async function CoachDashboardContent({ accessToken, profile }: Props) {
  const now = new Date();
  const today = todayLA();
  const weekStart = mondayOfWeek(today);

  const [
    pendingLessonsResult,
    scheduleItemsResult,
    pendingPoolsResult,
    weekScheduleResult,
    swimmersResult,
    evaluationsToFinishResult,
  ] = await Promise.all([
    coachGetPendingLessons(accessToken),
    fetchCoachSchedule(accessToken, today),
    fetchCoachPendingHomePools(accessToken),
    fetchCoachWeekSchedule(accessToken, weekStart),
    fetchCoachSwimmers(accessToken),
    fetchCoachEvaluationsToFinish(accessToken),
  ]);

  const pendingLessons = pendingLessonsResult.ok ? pendingLessonsResult.data : [];
  const pendingLessonsSection = pendingLessonsResult.ok
    ? { ok: true as const, data: pendingLessonsResult.data }
    : { ok: false as const };
  const scheduleItems = scheduleItemsResult.ok ? scheduleItemsResult.data : [];
  const scheduleSection = scheduleItemsResult.ok
    ? { ok: true as const, data: scheduleItemsResult.data }
    : { ok: false as const };
  const pendingPools = pendingPoolsResult.ok ? pendingPoolsResult.data.items : [];
  const pendingPoolsSection = pendingPoolsResult.ok
    ? { ok: true as const, data: pendingPoolsResult.data.items }
    : { ok: false as const };
  const weekSection = weekScheduleResult.ok
    ? { ok: true as const, data: weekScheduleResult.data.days }
    : { ok: false as const };
  const swimmersSection = swimmersResult.ok
    ? { ok: true as const, data: swimmersResult.data }
    : { ok: false as const };
  const evaluationsToFinish = evaluationsToFinishResult.ok
    ? evaluationsToFinishResult.data.items
    : [];
  const evaluationsToFinishSection = evaluationsToFinishResult.ok
    ? { ok: true as const, data: evaluationsToFinishResult.data.items }
    : { ok: false as const };

  // "Requested by the <family> household" line. We don't have the
  // parent's display name on /coach/lessons responses, so we fall back
  // to the first swimmer's last name — same shape the pool-requests
  // card uses ("Added by the Ramirez household").
  const householdNames: Record<string, string> = {};
  for (const lesson of pendingLessons) {
    const first = lesson.swimmers[0];
    householdNames[lesson.id] = first ? `the ${first.lastName} household` : "a household";
  }

  // Count of items the coach has to touch. Pending bookings +
  // pool-approval requests + evaluations still owed. Keep in sync with
  // WaitingOnYouCard's total pill — both come from the same three
  // sections.
  const waitingCount =
    pendingLessons.length + pendingPools.length + evaluationsToFinish.length;
  const todaysLessonCount = scheduleItems.filter((item) => item.type === "lesson").length;

  // "Next lesson" = next approved lesson starting at or after now in the
  // next 7 days. Today uses the LA day's schedule; days 2-7 use the
  // week schedule. The hero's card hides only when no approved lesson
  // exists in the whole window.
  const nowMs = now.getTime();
  const todayKey = today;
  const weekItems = weekScheduleResult.ok ? weekScheduleResult.data.days.flatMap((day) => day.items) : [];
  const nextWeekItems = weekItems
    .filter((item) => item.lesson.status === "approved")
    .filter((item) => item.lesson.startsAt.slice(0, 10) !== todayKey)
    .sort((a, b) => a.lesson.startsAt.localeCompare(b.lesson.startsAt));
  const todaysApproved = scheduleItems
    .flatMap((item) => (item.type === "lesson" ? [item] : []))
    .filter((item) => item.lesson.status === "approved")
    .sort((a, b) => a.lesson.startsAt.localeCompare(b.lesson.startsAt));
  const todaysNext =
    todaysApproved.find((item) => Date.parse(item.lesson.startsAt) >= nowMs) ?? null;
  const nextLessonItem = todaysNext ?? nextWeekItems[0] ?? null;

  // "Tomorrow at 4:00 PM" / "Fri at 4:00 PM" prefix when the next
  // lesson isn't today. Null for today-of so the card reads as just
  // "4:00 PM" with the "starts in …" pill carrying the recency cue.
  const nextLessonDayPrefix =
    nextLessonItem === null
      ? null
      : (() => {
          const laDate = nextLessonItem.lesson.startsAt.slice(0, 10);
          if (laDate === todayKey) return null;
          if (laDate === addDaysISO(todayKey, 1)) return "Tomorrow";
          return new Intl.DateTimeFormat("en-US", {
            timeZone: "America/Los_Angeles",
            weekday: "short",
          }).format(new Date(nextLessonItem.lesson.startsAt));
        })();

  // First whitespace-separated token of fullName. Null / empty fullName
  // drops the name entirely so the greeting still reads naturally
  // ("Good afternoon.").
  const firstName = profile.fullName?.trim().split(/\s+/)[0] ?? null;
  const greetingTime = greetingFor(now);
  const greeting = firstName ? `${greetingTime}, ${firstName}.` : `${greetingTime}.`;
  const eyebrow = dateEyebrow(now);

  const todaysLessonsPhrase =
    todaysLessonCount === 0
      ? "No lessons today."
      : `${todaysLessonCount} ${todaysLessonCount === 1 ? "lesson" : "lessons"} today.`;
  const meta =
    waitingCount === 0 ? (
      `Nothing waiting on you. ${todaysLessonsPhrase}`
    ) : (
      <>
        <strong className="text-text-on-section">
          {waitingCount} {waitingCount === 1 ? "thing" : "things"} waiting on you
        </strong>{" "}
        and {todaysLessonsPhrase.charAt(0).toLowerCase() + todaysLessonsPhrase.slice(1)}
      </>
    );

  const action = (
    <a
      href="/coach/schedule"
      className="inline-flex h-11 items-center rounded-button border-[1.5px] border-divider-section px-5 text-sm font-bold text-text-on-section transition-colors duration-150 hover:border-text-on-section"
    >
      Full schedule
    </a>
  );

  const rightSlot =
    nextLessonItem !== null
      ? (
          <NextLessonCard
            startsAt={nextLessonItem.lesson.startsAt}
            durationMinutes={nextLessonItem.lesson.durationMinutes}
            swimmerNames={nextLessonItem.lesson.swimmers.map((swimmer) => swimmer.firstName).join(" & ")}
            poolName={nextLessonItem.locationName}
            city={nextLessonItem.locationCity}
            directionsHref={buildDirectionsHref(nextLessonItem)}
            dayPrefix={nextLessonDayPrefix}
            nowIso={now.toISOString()}
          />
        )
      : undefined;

  return (
    <div className="flex flex-1 flex-col bg-background">
      <CoachPageHeader
        eyebrow={eyebrow}
        title={greeting}
        meta={meta}
        action={action}
        {...(rightSlot !== undefined ? { rightSlot } : {})}
      />
      <main id="main-content" className="flex-1">
        <div className="mx-auto max-w-content px-page pb-20 tablet:pb-24">
          {/* Pull the first row of cards up on top of the wave divider.
              The negative margin uses the same height the wave occupies
              so the first card lands near the wave crest. */}
          <div className="relative z-[2] -mt-14 flex flex-col gap-5 tablet:-mt-24 tablet:flex-row tablet:items-start tablet:gap-5 desktop:-mt-28">
            <div className="flex w-full min-w-0 flex-1 flex-col gap-5">
              <WaitingOnYouCard
                initialBookings={pendingLessons}
                initialPools={pendingPools}
                initialEvaluations={evaluationsToFinish}
                householdNames={householdNames}
                bookingsResult={pendingLessonsSection}
                poolsResult={pendingPoolsSection}
                evaluationsResult={evaluationsToFinishSection}
                nowIso={now.toISOString()}
              />
              <TodayCard
                initialItems={scheduleItems}
                today={today}
                initialResult={scheduleSection}
              />
            </div>
            <div className="flex w-full flex-col gap-5 tablet:w-[340px] tablet:flex-none">
              <ThisWeekCard
                initialResult={weekSection}
                todayDate={today}
                weekStartDate={weekStart}
              />
              <FindSwimmerCard initialResult={swimmersSection} />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
