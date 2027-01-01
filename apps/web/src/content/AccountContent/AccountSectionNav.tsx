"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import styles from "./AccountContent.module.css";

export type NavIcon =
  | "user"
  | "wallet"
  | "home"
  | "lock"
  | "trash"
  | "bell"
  | "calendar";

export interface NavItem {
  id: string;
  label: string;
  icon: NavIcon;
  tone?: "default" | "danger";
}

interface Props {
  items: NavItem[];
}

// Suppress observer-driven updates for this long after a click so the smooth
// scroll animation doesn't briefly re-highlight sections the page is passing
// through on its way to the clicked target.
const CLICK_SUPPRESS_MS = 800;

// Desktop sidebar + mobile pill row for /account. A scrollspy driven by
// IntersectionObserver keeps exactly one item active at a time; the
// desktop indicator slides between items on a 250ms ease-in-out curve.
// Mobile swaps the indicator for a pill with fading background so there
// is nothing moving under the thumb.
export default function AccountSectionNav({ items }: Props) {
  const [activeId, setActiveId] = useState<string>(items[0]?.id ?? "");
  const suppressUntilRef = useRef<number>(0);
  const anchorRefs = useRef(new Map<string, HTMLAnchorElement>());
  const indicatorRef = useRef<HTMLSpanElement | null>(null);
  const pillRowRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (items.length === 0) return;
    const lastId = items[items.length - 1]!.id;

    const rootStyles = getComputedStyle(document.documentElement);
    const headerHeight = parseFloat(rootStyles.getPropertyValue("--header-height")) || 64;
    const remPx = parseFloat(rootStyles.fontSize) || 16;
    const topOffsetPx = Math.round(headerHeight + remPx);

    function isAtBottom(): boolean {
      return window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (Date.now() < suppressUntilRef.current) return;
        if (isAtBottom()) {
          setActiveId(lastId);
          return;
        }
        const intersecting = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        const topmost = intersecting[0];
        if (topmost) setActiveId(topmost.target.id);
      },
      {
        rootMargin: `-${topOffsetPx}px 0px -60% 0px`,
        threshold: 0,
      },
    );

    for (const item of items) {
      const el = document.getElementById(item.id);
      if (el) observer.observe(el);
    }

    function onScroll() {
      if (Date.now() < suppressUntilRef.current) return;
      if (isAtBottom()) setActiveId(lastId);
    }
    window.addEventListener("scroll", onScroll, { passive: true });

    if (isAtBottom()) setActiveId(lastId);

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, [items]);

  // Slide the desktop indicator to the active anchor every time the
  // active id changes. useLayoutEffect so the first-paint position is
  // applied before the browser composits, otherwise the indicator
  // flashes at translateY(0) before snapping into place on mount.
  useLayoutEffect(() => {
    const anchor = anchorRefs.current.get(activeId);
    const indicator = indicatorRef.current;
    if (!anchor || !indicator) return;
    indicator.style.transform = `translateY(${anchor.offsetTop}px)`;
  }, [activeId, items]);

  // Keep the current section's pill in view when the row scrolls sideways.
  useEffect(() => {
    const row = pillRowRef.current;
    const pill = row?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!row || !pill) return;
    row.scrollLeft = pill.offsetLeft - (row.clientWidth - pill.offsetWidth) / 2;
  }, [activeId]);

  function handleClick(event: React.MouseEvent<HTMLAnchorElement>, id: string) {
    event.preventDefault();
    const target = document.getElementById(id);
    if (!target) return;
    suppressUntilRef.current = Date.now() + CLICK_SUPPRESS_MS;
    setActiveId(id);
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    history.replaceState(null, "", `#${id}`);
    const heading = target.querySelector<HTMLElement>("h2");
    if (heading) {
      heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
    }
  }

  const setAnchorRef = (id: string) => (node: HTMLAnchorElement | null) => {
    if (node) anchorRefs.current.set(id, node);
    else anchorRefs.current.delete(id);
  };

  return (
    <>
      {/* Mobile pill row (<= tablet): sticks under the header, scrolls horizontally. */}
      <nav
        ref={pillRowRef}
        aria-label="Account sections"
        className="desktop:hidden sticky top-[var(--header-height)] z-10 -mx-[var(--page-padding)] px-page py-2 bg-background flex gap-1.5 overflow-x-auto scroll-smooth motion-reduce:scroll-auto scrollbar-none"
      >
        {items.map((item) => {
          const isActive = item.id === activeId;
          return (
            <a
              key={item.id}
              href={`#${item.id}`}
              aria-current={isActive ? "location" : undefined}
              onClick={(event) => handleClick(event, item.id)}
              className={[
                styles.sideNavMobileItem,
                "whitespace-nowrap inline-flex items-center min-h-11 px-3.5 rounded-button border text-sm font-semibold",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]",
                item.tone === "danger"
                  ? isActive
                    ? "border-danger text-danger bg-surface-soft"
                    : "border-border text-danger"
                  : isActive
                    ? "border-heading text-heading bg-surface-soft"
                    : "border-border text-text-secondary",
              ].join(" ")}
            >
              {item.label}
            </a>
          );
        })}
      </nav>

      {/* Desktop sidebar (>= desktop): sticky rail with sliding indicator. */}
      <nav
        aria-label="Account sections"
        className={`${styles.sideNav} hidden desktop:flex flex-col gap-0.5 sticky top-[calc(var(--header-height)+1rem)] self-start w-56 flex-shrink-0`}
      >
        <span
          ref={indicatorRef}
          aria-hidden="true"
          className={styles.sideIndicator}
        />
        {items.map((item) => {
          const isActive = item.id === activeId;
          const isDanger = item.tone === "danger";
          return (
            <a
              key={item.id}
              ref={setAnchorRef(item.id)}
              href={`#${item.id}`}
              aria-current={isActive ? "location" : undefined}
              onClick={(event) => handleClick(event, item.id)}
              className={[
                "flex items-center gap-2.5 min-h-11 px-3 rounded-[12px] text-sm font-semibold",
                "transition-colors duration-150 motion-reduce:transition-none",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]",
                isDanger
                  ? "text-danger"
                  : isActive
                    ? "text-heading"
                    : "text-text-secondary hover:text-heading",
                // Danger items share the sliding indicator with the rest;
                // give the inactive state its own hover affordance so the
                // row still responds before the user clicks.
                isDanger && !isActive ? "hover:bg-surface-soft" : "",
                isDanger ? "mt-2" : "",
              ].join(" ")}
            >
              <NavIconSvg
                name={item.icon}
                className={
                  isDanger
                    ? "text-danger"
                    : isActive
                      ? "text-accent"
                      : "text-text-secondary"
                }
              />
              {item.label}
            </a>
          );
        })}
      </nav>
    </>
  );
}

function NavIconSvg({ name, className }: { name: NavIcon; className?: string }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className: `shrink-0 ${className ?? ""}`,
  };
  switch (name) {
    case "user":
      return (
        <svg {...common}>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6" />
        </svg>
      );
    case "wallet":
      return (
        <svg {...common}>
          <rect x="3" y="6" width="18" height="13" rx="2" />
          <path d="M3 10h18M16 14.5h2" />
        </svg>
      );
    case "home":
      return (
        <svg {...common}>
          <path d="M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9z" />
        </svg>
      );
    case "lock":
      return (
        <svg {...common}>
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V8a4 4 0 018 0v3" />
        </svg>
      );
    case "trash":
      return (
        <svg {...common}>
          <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
        </svg>
      );
    case "bell":
      return (
        <svg {...common}>
          <path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15L6 16z" />
          <path d="M10 19a2 2 0 004 0" />
        </svg>
      );
    case "calendar":
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M3 9h18M8 3v4M16 3v4" />
        </svg>
      );
  }
}
