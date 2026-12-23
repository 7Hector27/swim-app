import type { CoachSwimmer } from "@swim-app/shared";
import { todayLA } from "@swim-app/shared";

import InlineError from "@/components/InlineError";
import { fetchCoachPendingHomePools } from "@/lib/api/coachHouseholds";
import { fetchCoachSwimmers } from "@/lib/api/coachSwimmers";
import { coachGetPendingLessons, fetchCoachSchedule, fetchCoachStats } from "@/lib/api/lessons";
import BookingRequestsCard from "./BookingRequestsCard";
import PoolRequestsCard from "./PoolRequestsCard";
import SwimmersTable from "./SwimmersTable";
import TodayScheduleCard from "./TodayScheduleCard";

interface Props {
  accessToken: string;
}

export default async function CoachDashboardContent({ accessToken }: Props) {
  const today = todayLA();
  const [
    swimmersResult,
    pendingLessonsResult,
    scheduleItemsResult,
    statsResult,
    pendingPoolsResult,
  ] = await Promise.all([
    fetchCoachSwimmers(accessToken),
    coachGetPendingLessons(accessToken),
    fetchCoachSchedule(accessToken, today),
    fetchCoachStats(accessToken),
    fetchCoachPendingHomePools(accessToken),
  ]);

  // Dashboard is a hub — every card is secondary. A roster outage must not
  // hide today's schedule or the booking-requests card, so we never throw
  // here; each card shows its own InlineError below when its fetch failed.
  const swimmers = swimmersResult.ok ? swimmersResult.data : [];
  const swimmersFailed = !swimmersResult.ok;
  const pendingLessons = pendingLessonsResult.ok ? pendingLessonsResult.data : [];
  const scheduleItems = scheduleItemsResult.ok ? scheduleItemsResult.data : [];
  const stats = statsResult.ok ? statsResult.data : null;
  const statsFailed = !statsResult.ok;
  const pendingLessonsSection = pendingLessonsResult.ok
    ? { ok: true as const, data: pendingLessonsResult.data }
    : { ok: false as const };
  const scheduleSection = scheduleItemsResult.ok
    ? { ok: true as const, data: scheduleItemsResult.data }
    : { ok: false as const };
  const pendingPools = pendingPoolsResult.ok ? pendingPoolsResult.data.items : [];
  const pendingPoolsSection = pendingPoolsResult.ok
    ? { ok: true as const, data: pendingPoolsResult.data.items }
    : { ok: false as const };

  const dateLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(new Date());

  return (
    <div className="flex flex-col flex-1 bg-background">

      <main id="main-content" className="flex-1">
        <div className="mx-auto max-w-content px-page pt-10 pb-20 tablet:pt-14 tablet:pb-32">
          {/* Page header */}
          <div className="mb-8">
            <h1 className="text-3xl tablet:text-4xl text-heading">{dateLabel}</h1>
            {stats !== null ? (
              <p className="mt-2 text-sm text-text-secondary">
                {stats.lessonsToday === 0
                  ? "No lessons today."
                  : `${stats.lessonsToday} lesson${stats.lessonsToday !== 1 ? "s" : ""} today.`}
              </p>
            ) : null}
          </div>

          {/* Stat cards */}
          <div className="grid grid-cols-2 tablet:grid-cols-4 gap-4 mb-8">
            <StatCard label="Lessons today" value={formatStat(stats?.lessonsToday)} />
            <StatCard
              label="Requests to review"
              value={formatStat(stats?.pendingRequests)}
              accent
              href="#coach-dashboard-requests"
            />
            <StatCard label="Active swimmers" value={formatStat(stats?.activeSwimmers)} />
            <StatCard label="Lessons this week" value={formatStat(stats?.lessonsThisWeek)} />
          </div>
          {statsFailed ? (
            <div className="mb-8" data-testid="coach-dashboard-stats-error">
              <InlineError message="Couldn't load dashboard stats." reloadOnRetry />
            </div>
          ) : null}

          {/* Two-column layout */}
          <div className="flex flex-col tablet:flex-row gap-6 desktop:gap-8 tablet:items-start">
            {/* Main column */}
            <div className="w-full tablet:flex-1 min-w-0 flex flex-col gap-6">
              <TodayScheduleCard initialItems={scheduleItems} today={today} initialResult={scheduleSection} />

              {swimmersFailed ? (
                <div
                  className="rounded-card border border-border overflow-hidden"
                  data-testid="coach-dashboard-swimmers-error"
                >
                  <div className="px-5 py-4 border-b border-border">
                    <h2 className="text-xl text-heading">Swimmers</h2>
                  </div>
                  <div className="p-5">
                    <InlineError message="Couldn't load the roster." reloadOnRetry />
                  </div>
                </div>
              ) : (
                <SwimmersSection swimmers={swimmers} />
              )}
            </div>

            {/* Sidebar — scroll target for the Requests to review stat tile.
                Groups the Booking requests and Pool requests cards so one
                anchor serves both surfaces. */}
            <div
              id="coach-dashboard-requests"
              className="w-full tablet:w-[272px] desktop:w-[300px] flex-shrink-0 flex flex-col gap-4 scroll-mt-[calc(var(--header-height)+1rem)]"
            >
              <BookingRequestsCard initialLessons={pendingLessons} initialResult={pendingLessonsSection} />
              <PoolRequestsCard initialItems={pendingPools} initialResult={pendingPoolsSection} />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function formatStat(value: number | undefined): string {
  return value === undefined ? "-" : String(value);
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function StatCard({
  label,
  value,
  accent = false,
  href,
}: {
  label: string;
  value: string;
  accent?: boolean;
  // When present the card renders as an anchor that scrolls to the
  // in-page target. Used by the "Requests to review" tile to jump to
  // the booking + pool requests cards.
  href?: string;
}) {
  const content = (
    <>
      <p className="text-[10px] font-semibold text-text-secondary uppercase tracking-widest mb-2">
        {label}
      </p>
      <p className={`text-4xl font-heading ${accent ? "text-accent" : "text-heading"}`}>
        {value}
      </p>
    </>
  );
  const base = "block rounded-card border border-border p-5";
  if (href) {
    return (
      <a
        href={href}
        data-testid="coach-dashboard-requests-stat-link"
        className={`${base} transition-[transform,background-color] duration-150 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] hover:bg-surface-soft active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)] motion-reduce:transform-none`}
      >
        {content}
      </a>
    );
  }
  return <div className={base}>{content}</div>;
}

function SwimmersSection({ swimmers }: { swimmers: CoachSwimmer[] }) {
  return (
    <div className="rounded-card border border-border overflow-hidden">
      <div className="px-5 py-4 border-b border-border">
        <h2 className="text-xl text-heading">Swimmers</h2>
      </div>

      <SwimmersTable swimmers={swimmers} />

      <div className="px-5 py-4 border-t border-border">
        <a
          href="/coach/swimmers"
          className="text-sm font-semibold text-link hover:text-link-hover transition-colors duration-150"
        >
          View all swimmers
        </a>
      </div>
    </div>
  );
}

