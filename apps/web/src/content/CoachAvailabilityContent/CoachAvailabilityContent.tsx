"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type {
  AvailabilityConfig,
  AvailabilityOverride,
  AvailabilityPreviewResponse,
  BlockedTime,
  LessonLocation,
  PoolClosure,
  PoolClosureYearly,
  SeasonWithIsCurrent,
} from "@swim-app/shared";
import { resolveDefaultPool } from "@swim-app/shared";

import CoachPageHeader from "@/components/CoachPageHeader";

import { withIsCurrent } from "./availabilityFormat";
import HoursTab from "./HoursTab";
import PoolsTab from "./PoolsTab";

interface Props {
  initialSeasons: SeasonWithIsCurrent[];
  initialOverrides: AvailabilityOverride[];
  initialBlockedTimes: BlockedTime[];
  initialPreview: AvailabilityPreviewResponse;
  initialWeekStart: string;
  initialConfig: AvailabilityConfig;
  initialLocations?: LessonLocation[];
  initialPoolClosures?: PoolClosure[];
  initialYearlyClosures?: PoolClosureYearly[];
  today: string;
}

type TabKey = "hours" | "pools";

const TABS: readonly { key: TabKey; label: string }[] = [
  { key: "hours", label: "Hours" },
  { key: "pools", label: "Pools" },
] as const;

function readTab(raw: string | null): TabKey {
  return raw === "pools" ? "pools" : "hours";
}

function tabId(key: TabKey) {
  return `availability-tab-${key}`;
}
function panelId(key: TabKey) {
  return `availability-panel-${key}`;
}

export default function CoachAvailabilityContent({
  initialSeasons,
  initialOverrides,
  initialBlockedTimes,
  initialPreview,
  initialWeekStart,
  initialConfig,
  initialLocations = [],
  initialPoolClosures = [],
  initialYearlyClosures = [],
  today,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activeTab = readTab(searchParams?.get("tab") ?? null);

  // Lazy mount: once a tab has been active, keep it mounted so modal
  // state and form drafts survive a quick tab switch.
  const [mounted, setMounted] = useState<Set<TabKey>>(
    () => new Set<TabKey>([activeTab]),
  );
  useEffect(() => {
    setMounted((current) => {
      if (current.has(activeTab)) return current;
      const next = new Set(current);
      next.add(activeTab);
      return next;
    });
  }, [activeTab]);

  const tabRefs = useRef<Record<TabKey, HTMLButtonElement | null>>({
    hours: null,
    pools: null,
  });

  const selectTab = useCallback(
    (next: TabKey) => {
      if (next === activeTab) return;
      const params = new URLSearchParams(searchParams?.toString() ?? "");
      if (next === "hours") params.delete("tab");
      else params.set("tab", next);
      const query = params.toString();
      const target = query.length > 0 ? `${pathname}?${query}` : pathname;
      router.replace(target, { scroll: false });
    },
    [activeTab, pathname, router, searchParams],
  );

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    const currentIndex = TABS.findIndex((tab) => tab.key === activeTab);
    if (currentIndex < 0) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % TABS.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextKey = TABS[nextIndex]!.key;
    selectTab(nextKey);
    requestAnimationFrame(() => tabRefs.current[nextKey]?.focus());
  }

  // Header "+ Add" uses a nonce: each click bumps the counter, and the
  // active tab's effect listens and opens its own add modal. This keeps
  // the modal state inside the tab (where the mutation handler lives)
  // without hoisting the whole form shell to the page level.
  const [addTimeOffRequest, setAddTimeOffRequest] = useState(0);
  const [addPoolRequest, setAddPoolRequest] = useState(0);

  const activePoolsCount = useMemo(
    () => initialLocations.filter((pool) => pool.isActive).length,
    [initialLocations],
  );
  const defaultForTodayId = useMemo(
    () =>
      resolveDefaultPool({
        pools: initialLocations,
        oneOffClosures: initialPoolClosures,
        yearlyClosures: initialYearlyClosures,
        forDateLA: today,
      }),
    [initialLocations, initialPoolClosures, initialYearlyClosures, today],
  );
  const defaultPoolName = useMemo(() => {
    if (defaultForTodayId === null) return null;
    return (
      initialLocations.find((pool) => pool.id === defaultForTodayId)?.name ?? null
    );
  }, [defaultForTodayId, initialLocations]);
  const closedTodayCount = useMemo(() => {
    let count = 0;
    for (const pool of initialLocations) {
      if (!pool.isActive) continue;
      const hasOneOff = initialPoolClosures.some(
        (closure) =>
          closure.locationId === pool.id &&
          closure.startDate <= today &&
          closure.endDate >= today,
      );
      if (hasOneOff) {
        count += 1;
        continue;
      }
      const [, monthStr, dayStr] = today.split("-") as [string, string, string];
      const month = Number(monthStr);
      const day = Number(dayStr);
      const hasYearly = initialYearlyClosures.some((closure) => {
        if (closure.locationId !== pool.id) return false;
        return inYearlyRange(closure, month, day);
      });
      if (hasYearly) count += 1;
    }
    return count;
  }, [initialLocations, initialPoolClosures, initialYearlyClosures, today]);

  // Recompute isCurrent on the client so the hero meta reflects today's
  // local date. The server populates isCurrent against its own todayLA
  // when the page was built, but the content may still be cached when
  // the coach opens it hours later — withIsCurrent re-derives from
  // startDate/endDate using the same shared rule the API uses.
  const seasonsForMeta = useMemo(
    () => withIsCurrent(initialSeasons, today),
    [initialSeasons, today],
  );
  const hoursMeta = useMemo(
    () => buildHoursMeta(seasonsForMeta, initialPreview, initialOverrides, today),
    [seasonsForMeta, initialPreview, initialOverrides, today],
  );
  const poolsMeta = useMemo(
    () =>
      buildPoolsMeta({
        activePoolsCount,
        defaultPoolName,
        closedTodayCount,
      }),
    [activePoolsCount, defaultPoolName, closedTodayCount],
  );

  const meta = activeTab === "hours" ? hoursMeta : poolsMeta;

  // The hero button lives in rightSlot so it bottom-aligns to the right of
  // the title on desktop and stacks under the meta on phone — matching the
  // dashboard and the avail/pools mocks.
  const rightSlot = (
    <div className="flex tablet:justify-end">
      <button
        type="button"
        onClick={() => {
          if (activeTab === "hours") setAddTimeOffRequest((value) => value + 1);
          else setAddPoolRequest((value) => value + 1);
        }}
        className="inline-flex items-center gap-2 h-12 px-6 rounded-button bg-accent-on-section text-section font-extrabold text-sm transition-opacity duration-150 hover:opacity-90 active:scale-[0.97] cursor-pointer"
      >
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
        {activeTab === "hours" ? "Add time off" : "Add pool"}
      </button>
    </div>
  );

  return (
    <main id="main-content" className="flex-1 pb-tab-safe">
      <CoachPageHeader
        eyebrow="WHEN YOU TEACH"
        title="Availability"
        meta={<MetaLine items={meta} />}
        rightSlot={rightSlot}
      />

      <div className="relative mx-auto max-w-content px-page -mt-14 tablet:-mt-24 desktop:-mt-28 pb-16 tablet:pb-24 flex flex-col gap-5">
        {/* Pill tabs card */}
        <div className="relative z-[2] rounded-card border border-border bg-surface-raised p-2.5 tablet:p-3">
          <div
            role="tablist"
            aria-label="Availability sections"
            className="inline-flex p-1 rounded-button bg-surface-soft w-full tablet:w-auto"
          >
            {TABS.map((tab) => {
              const isActive = tab.key === activeTab;
              return (
                <button
                  key={tab.key}
                  ref={(node) => {
                    tabRefs.current[tab.key] = node;
                  }}
                  role="tab"
                  type="button"
                  id={tabId(tab.key)}
                  aria-selected={isActive}
                  aria-controls={panelId(tab.key)}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => selectTab(tab.key)}
                  onKeyDown={handleTabKeyDown}
                  className={`flex-1 tablet:flex-none tablet:px-6 h-11 px-4 rounded-button text-sm font-extrabold transition-colors duration-150 cursor-pointer ${
                    isActive
                      ? "bg-section text-text-on-section"
                      : "text-text-secondary hover:text-text"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {TABS.map((tab) => {
          if (!mounted.has(tab.key)) return null;
          const isActive = tab.key === activeTab;
          return (
            <div
              key={tab.key}
              role="tabpanel"
              id={panelId(tab.key)}
              aria-labelledby={tabId(tab.key)}
              tabIndex={0}
              hidden={!isActive}
            >
              {tab.key === "hours" ? (
                <HoursTab
                  initialSeasons={initialSeasons}
                  initialOverrides={initialOverrides}
                  initialBlockedTimes={initialBlockedTimes}
                  initialPreview={initialPreview}
                  initialWeekStart={initialWeekStart}
                  initialConfig={initialConfig}
                  today={today}
                  openAddTimeOffNonce={addTimeOffRequest}
                />
              ) : (
                <PoolsTab
                  initialLocations={initialLocations}
                  initialPoolClosures={initialPoolClosures}
                  initialYearlyClosures={initialYearlyClosures}
                  today={today}
                  initialMaxFamilyPoolDriveMinutes={
                    initialConfig.maxFamilyPoolDriveMinutes
                  }
                  initialDriveTimeBufferMinutes={
                    initialConfig.driveTimeBufferMinutes
                  }
                  openAddPoolNonce={addPoolRequest}
                />
              )}
            </div>
          );
        })}
      </div>
    </main>
  );
}

function MetaLine({ items }: { items: string[] }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1">
      {items.map((item, index) => (
        <span key={item} className="inline-flex items-center gap-3">
          {index > 0 && (
            <span aria-hidden="true" className="text-text-secondary-on-section">
              ·
            </span>
          )}
          <span>{item}</span>
        </span>
      ))}
    </div>
  );
}

function buildHoursMeta(
  seasons: readonly SeasonWithIsCurrent[],
  preview: AvailabilityPreviewResponse,
  overrides: readonly AvailabilityOverride[],
  today: string,
): string[] {
  const current = seasons.find((season) => season.isCurrent);
  const statusLine = current
    ? `${current.name} in effect`
    : "Default hours in effect";

  let openHours = 0;
  for (const day of preview.days) {
    for (const window of day.windows) {
      openHours += durationHours(window.start, window.end);
    }
  }
  const roundedHours = Math.round(openHours);
  const hoursLine =
    roundedHours === 0
      ? "No open hours this week"
      : `${roundedHours} open hrs this week`;

  const upcomingDaysOff = overrides
    .filter((row) => row.kind === "day_off" && row.endDate >= today)
    .reduce((sum, row) => sum + countDays(row.startDate, row.endDate), 0);
  const daysOffLine =
    upcomingDaysOff === 0
      ? "No days off coming up"
      : upcomingDaysOff === 1
        ? "1 day off coming up"
        : `${upcomingDaysOff} days off coming up`;

  return [statusLine, hoursLine, daysOffLine];
}

function buildPoolsMeta({
  activePoolsCount,
  defaultPoolName,
  closedTodayCount,
}: {
  activePoolsCount: number;
  defaultPoolName: string | null;
  closedTodayCount: number;
}): string[] {
  const parts: string[] = [];
  parts.push(
    activePoolsCount === 1 ? "1 pool" : `${activePoolsCount} pools`,
  );
  if (defaultPoolName) {
    parts.push(`${defaultPoolName} is today's default`);
  }
  if (closedTodayCount > 0) {
    parts.push(
      closedTodayCount === 1 ? "1 closed" : `${closedTodayCount} closed`,
    );
  }
  return parts;
}

function durationHours(start: string, end: string): number {
  const [sH, sM] = start.split(":").map(Number) as [number, number];
  const [eH, eM] = end.split(":").map(Number) as [number, number];
  const minutes = eH * 60 + eM - (sH * 60 + sM);
  return Math.max(0, minutes) / 60;
}

function countDays(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const [ey, em, ed] = endIso.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const start = Date.UTC(sy, sm - 1, sd);
  const end = Date.UTC(ey, em - 1, ed);
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

function inYearlyRange(
  closure: { startMonth: number; startDay: number; endMonth: number; endDay: number },
  month: number,
  day: number,
): boolean {
  const asNumber = month * 100 + day;
  const start = closure.startMonth * 100 + closure.startDay;
  const end = closure.endMonth * 100 + closure.endDay;
  if (start <= end) return asNumber >= start && asNumber <= end;
  return asNumber >= start || asNumber <= end;
}
