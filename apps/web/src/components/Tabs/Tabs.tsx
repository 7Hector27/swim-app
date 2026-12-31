"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export interface TabDef<Key extends string> {
  key: Key;
  label: string;
}

export interface TabsProps<Key extends string> {
  tabs: readonly TabDef<Key>[];
  active: Key;
  defaultKey: Key;
  ariaLabel: string;
  paramName?: string;
  // "pill" is a rounded switch; "underline" is a plain tab row.
  variant?: "underline" | "pill";
  children: (tab: Key) => ReactNode;
}

function tabIdFor(key: string): string {
  return `tab-${key}`;
}

function panelIdFor(key: string): string {
  return `panel-${key}`;
}

function tabClassName(variant: "underline" | "pill", isActive: boolean): string {
  if (variant === "pill") {
    return `h-11 flex-1 rounded-full px-3 text-sm font-bold whitespace-nowrap transition-colors duration-150 tablet:flex-none tablet:px-5 ${
      isActive ? "bg-pill-owner-background text-pill-owner-text" : "text-text hover:text-accent"
    }`;
  }
  return `flex-1 tablet:flex-none h-11 px-4 -mb-px border-b-2 text-sm font-semibold whitespace-nowrap transition-colors duration-150 ${
    isActive
      ? "border-accent text-accent"
      : "border-transparent text-text-secondary hover:text-text"
  }`;
}

export default function Tabs<Key extends string>({
  tabs,
  active,
  defaultKey,
  ariaLabel,
  paramName = "tab",
  variant = "underline",
  children,
}: TabsProps<Key>) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Lazy-mount: once a panel has been active it stays mounted (hidden) so
  // per-panel state survives tab switches. Panels never activated don't
  // render at all, which is what makes an inactive tab cheap on first paint.
  const [mounted, setMounted] = useState<Set<Key>>(() => new Set([active]));
  useEffect(() => {
    setMounted((current) => {
      if (current.has(active)) return current;
      const next = new Set(current);
      next.add(active);
      return next;
    });
  }, [active]);

  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const selectTab = useCallback(
    (next: Key) => {
      if (next === active) return;
      const params = new URLSearchParams(searchParams?.toString() ?? "");
      if (next === defaultKey) params.delete(paramName);
      else params.set(paramName, next);
      const query = params.toString();
      const target = query.length > 0 ? `${pathname}?${query}` : pathname;
      router.replace(target, { scroll: false });
    },
    [active, defaultKey, pathname, router, searchParams, paramName],
  );

  function focusTab(key: Key) {
    tabRefs.current[key]?.focus();
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const currentIndex = tabs.findIndex((tab) => tab.key === active);
    if (currentIndex < 0) return;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % tabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = tabs.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const nextKey = tabs[nextIndex]!.key;
    selectTab(nextKey);
    // Move focus after the panel swap so arrow navigation is reliable.
    requestAnimationFrame(() => focusTab(nextKey));
  }

  return (
    <>
      <div
        role="tablist"
        aria-label={ariaLabel}
        className={
          variant === "pill"
            ? "flex w-full gap-1 overflow-x-auto rounded-full border border-border bg-surface-raised p-1 tablet:w-fit"
            : "flex gap-1 border-b border-border overflow-x-auto"
        }
      >
        {tabs.map((tab) => {
          const isActive = tab.key === active;
          return (
            <button
              key={tab.key}
              ref={(node) => {
                tabRefs.current[tab.key] = node;
              }}
              role="tab"
              type="button"
              id={tabIdFor(tab.key)}
              aria-selected={isActive}
              aria-controls={panelIdFor(tab.key)}
              tabIndex={isActive ? 0 : -1}
              onClick={() => selectTab(tab.key)}
              onKeyDown={handleTabKeyDown}
              className={tabClassName(variant, isActive)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      {tabs.map((tab) => {
        if (!mounted.has(tab.key)) return null;
        const isActive = tab.key === active;
        return (
          <div
            key={tab.key}
            role="tabpanel"
            id={panelIdFor(tab.key)}
            aria-labelledby={tabIdFor(tab.key)}
            tabIndex={0}
            hidden={!isActive}
          >
            {children(tab.key)}
          </div>
        );
      })}
    </>
  );
}
