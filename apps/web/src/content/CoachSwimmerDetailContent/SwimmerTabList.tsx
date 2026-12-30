"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useOptimistic, useRef, useTransition } from "react";
import type { KeyboardEvent, MouseEvent } from "react";

import SwimmerIcon from "./SwimmerIcon";
import { SWIMMER_TABS, swimmerTabHref, type SwimmerTab } from "./swimmerTabs";

interface SwimmerTabListProps {
  swimmerId: string;
  swimmerFirstName: string;
  activeTab: SwimmerTab;
}

// Real links, so a tab can be opened in a new window or shared. A plain
// click moves the pill right away while the server loads that tab's data.
export default function SwimmerTabList({
  swimmerId,
  swimmerFirstName,
  activeTab,
}: SwimmerTabListProps) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [shownTab, setShownTab] = useOptimistic(activeTab);
  const tabRefs = useRef<Array<HTMLAnchorElement | null>>([]);

  useEffect(() => {
    const index = SWIMMER_TABS.findIndex((tab) => tab.key === activeTab);
    tabRefs.current[index]?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [activeTab]);

  function openTab(tab: SwimmerTab) {
    startTransition(() => {
      setShownTab(tab);
      router.push(swimmerTabHref(swimmerId, tab), { scroll: false });
    });
  }

  function handleClick(event: MouseEvent, tab: SwimmerTab) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    openTab(tab);
  }

  function handleKeyDown(event: KeyboardEvent, index: number) {
    const lastIndex = SWIMMER_TABS.length - 1;
    const nextIndex = {
      ArrowRight: index === lastIndex ? 0 : index + 1,
      ArrowLeft: index === 0 ? lastIndex : index - 1,
      Home: 0,
      End: lastIndex,
    }[event.key];
    const nextTab = nextIndex === undefined ? undefined : SWIMMER_TABS[nextIndex];
    if (nextIndex === undefined || nextTab === undefined) return;
    event.preventDefault();
    tabRefs.current[nextIndex]?.focus();
    openTab(nextTab.key);
  }

  return (
    <div className="mx-[calc(var(--page-padding)*-1)] overflow-x-auto px-[var(--page-padding)] scrollbar-none tablet:mx-0 tablet:px-0">
      <div
        role="tablist"
        aria-label={`${swimmerFirstName}'s profile`}
        className="flex w-max gap-1 rounded-full border border-border bg-surface-raised p-1"
      >
        {SWIMMER_TABS.map((tab, index) => {
          const isActive = tab.key === shownTab;
          return (
            <Link
              key={tab.key}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              href={swimmerTabHref(swimmerId, tab.key)}
              scroll={false}
              prefetch={false}
              role="tab"
              id={`swimmer-tab-${tab.key}`}
              aria-selected={isActive}
              aria-controls="swimmer-tab-panel"
              tabIndex={isActive ? 0 : -1}
              onClick={(event) => handleClick(event, tab.key)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className={`flex h-11 items-center gap-2 rounded-full px-4 text-sm font-bold whitespace-nowrap no-underline transition-colors duration-150 ${
                isActive
                  ? "bg-ink text-background"
                  : "text-text hover:bg-surface-soft"
              }`}
            >
              <SwimmerIcon name={tab.key} />
              {tab.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
