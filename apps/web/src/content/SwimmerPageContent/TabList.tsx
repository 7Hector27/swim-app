"use client";

import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { useRef } from "react";
import styles from "./SwimmerPageContent.module.css";

export type SwimmerTab = "overview" | "skills" | "starts" | "times";

const TABS: ReadonlyArray<{ key: SwimmerTab; label: string }> = [
  { key: "overview", label: "Overview" },
  { key: "skills", label: "Skills" },
  { key: "starts", label: "Starts" },
  { key: "times", label: "Times" },
];

interface TabListProps {
  active: SwimmerTab;
  swimmerFirstName: string;
}

// Roving-tabindex tablist. Each tab is a real <Link href="?tab=...">, so
// keyboard navigation works without JS; we layer on arrow/Home/End handling
// via onKeyDown so a user who is already tabbed in gets expected behavior.
// `scroll={false}` on every Link so tab changes don't jump to top.
export default function TabList({ active, swimmerFirstName }: TabListProps) {
  const router = useRouter();
  const pathname = usePathname();
  const refs = useRef<Array<HTMLAnchorElement | null>>([]);

  function focusTab(index: number): void {
    const normalized = ((index % TABS.length) + TABS.length) % TABS.length;
    const target = refs.current[normalized];
    if (target) target.focus();
  }

  function navigate(tab: SwimmerTab): void {
    const url = tab === "overview" ? pathname : `${pathname}?tab=${tab}`;
    router.push(url, { scroll: false });
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLAnchorElement>, index: number): void {
    switch (event.key) {
      case "ArrowRight":
        event.preventDefault();
        focusTab(index + 1);
        navigate(TABS[(index + 1) % TABS.length]!.key);
        break;
      case "ArrowLeft":
        event.preventDefault();
        focusTab(index - 1);
        navigate(TABS[(index - 1 + TABS.length) % TABS.length]!.key);
        break;
      case "Home":
        event.preventDefault();
        focusTab(0);
        navigate(TABS[0]!.key);
        break;
      case "End":
        event.preventDefault();
        focusTab(TABS.length - 1);
        navigate(TABS[TABS.length - 1]!.key);
        break;
    }
  }

  return (
    <div
      role="tablist"
      aria-label={`${swimmerFirstName}\u2019s progress`}
      className="flex w-full gap-1 p-1 rounded-full bg-surface-raised border border-border tablet:w-max"
    >
      {TABS.map((tab, index) => {
        const isActive = tab.key === active;
        const href = tab.key === "overview" ? pathname : `${pathname}?tab=${tab.key}`;
        return (
          <Link
            key={tab.key}
            href={href}
            scroll={false}
            role="tab"
            id={`swimmer-tab-${tab.key}`}
            // Only the open tab's panel is on the page.
            {...(isActive && { "aria-controls": `swimmer-panel-${tab.key}` })}
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            ref={(element) => {
              refs.current[index] = element;
            }}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={`${styles.press} flex flex-1 items-center justify-center h-11 px-2 rounded-full tablet:flex-none tablet:px-5 text-sm font-bold no-underline transition-colors duration-200 ${
              isActive
                ? "bg-section text-text-on-section"
                : "text-text-secondary hover:text-text"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
