"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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

const TABS: readonly { key: TabKey; label: string; tabId: string; panelId: string }[] = [
  { key: "hours", label: "Hours", tabId: "tab-hours", panelId: "panel-hours" },
  { key: "pools", label: "Pools", tabId: "tab-pools", panelId: "panel-pools" },
] as const;

function readTab(raw: string | null): TabKey {
  return raw === "pools" ? "pools" : "hours";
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

  // Lazy-mount the Pools tab: never mount it until the coach actually
  // visits it, so the page-load path for /coach/availability doesn't fire
  // Pools-only data fetches (drive times roster, etc.). Once mounted it
  // stays mounted so form state survives tab switches.
  const [poolsMounted, setPoolsMounted] = useState(activeTab === "pools");
  useEffect(() => {
    if (activeTab === "pools" && !poolsMounted) setPoolsMounted(true);
  }, [activeTab, poolsMounted]);

  const tabRefs = useRef<Record<TabKey, HTMLButtonElement | null>>({
    hours: null,
    pools: null,
  });

  const selectTab = useCallback(
    (next: TabKey) => {
      if (next === activeTab) return;
      // Hours is the default; keep the URL clean by dropping the query
      // param when selecting it. Pools is explicit so refresh/back/share
      // behave correctly.
      const params = new URLSearchParams(searchParams.toString());
      if (next === "hours") params.delete("tab");
      else params.set("tab", "pools");
      const query = params.toString();
      const target = query.length > 0 ? `${pathname}?${query}` : pathname;
      router.replace(target, { scroll: false });
    },
    [activeTab, pathname, router, searchParams],
  );

  function focusTab(key: TabKey) {
    tabRefs.current[key]?.focus();
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    const currentIndex = TABS.findIndex((tab) => tab.key === activeTab);
    if (currentIndex < 0) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % TABS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = TABS.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const nextKey = TABS[nextIndex]!.key;
    selectTab(nextKey);
    // Move focus after the panel swap so arrow navigation is reliable.
    requestAnimationFrame(() => focusTab(nextKey));
  }

  return (
    <main id="main-content" className="flex-1 pb-tab-safe">
      <div className="mx-auto max-w-content px-page pt-8 pb-16 tablet:pt-12 tablet:pb-24 flex flex-col gap-6 tablet:gap-8">
        <header>
          <h1 className="text-3xl tablet:text-4xl text-heading">Availability</h1>
          <p className="mt-2 text-sm text-text-secondary">
            When and where you teach.
          </p>
        </header>

        <div
          role="tablist"
          aria-label="Availability sections"
          className="flex gap-1 border-b border-border"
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
                id={tab.tabId}
                aria-selected={isActive}
                aria-controls={tab.panelId}
                tabIndex={isActive ? 0 : -1}
                onClick={() => selectTab(tab.key)}
                onKeyDown={handleTabKeyDown}
                className={`flex-1 tablet:flex-none h-11 px-4 -mb-px border-b-2 text-sm font-semibold transition-colors duration-150 ${
                  isActive
                    ? "border-accent text-accent"
                    : "border-transparent text-text-secondary hover:text-text"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div
          role="tabpanel"
          id="panel-hours"
          aria-labelledby="tab-hours"
          tabIndex={0}
          hidden={activeTab !== "hours"}
        >
          <HoursTab
            initialSeasons={initialSeasons}
            initialOverrides={initialOverrides}
            initialBlockedTimes={initialBlockedTimes}
            initialPreview={initialPreview}
            initialWeekStart={initialWeekStart}
            initialConfig={initialConfig}
            today={today}
          />
        </div>

        <div
          role="tabpanel"
          id="panel-pools"
          aria-labelledby="tab-pools"
          tabIndex={0}
          hidden={activeTab !== "pools"}
        >
          {poolsMounted && (
            <PoolsTab
              initialLocations={initialLocations}
              initialPoolClosures={initialPoolClosures}
              initialYearlyClosures={initialYearlyClosures}
              today={today}
              initialMaxFamilyPoolDriveMinutes={initialConfig.maxFamilyPoolDriveMinutes}
              initialDriveTimeBufferMinutes={initialConfig.driveTimeBufferMinutes}
            />
          )}
        </div>
      </div>
    </main>
  );
}
