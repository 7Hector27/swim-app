"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import CoachNotificationBell from "@/components/CoachNotificationBell";
import ProfileMenu from "@/components/ProfileMenu";
import ThemeLogo from "@/components/ThemeLogo";
import ThemeToggle from "@/components/ThemeToggle";
import { logout } from "@/lib/logout";
import styles from "./CoachNav.module.css";

// ── Configuration — change tabs and sheet items here ─────────────────────────

const BOTTOM_NAV_TABS = [
  { label: "Home", href: "/dashboard" },
  { label: "Schedule", href: "/coach/schedule" },
  { label: "Swimmers", href: "/coach/swimmers" },
] as const;

// Meets is now its own top-level destination (ADR 0045 cleanup) —
// `/coach/meets` is a real page with inline create + per-meet results.
// Leaderboards sits next to Meets; `buildCoachLinks` filters it out when no
// board qualifies so coaches don't jump to an empty page.
const MORE_SHEET_BASE = [
  { label: "Times & cuts", href: "/coach/times" },
  { label: "Meets", href: "/coach/meets" },
  { label: "Standards", href: "/coach/standards" },
  { label: "Leaderboards", href: "/leaderboard" },
  { label: "Families", href: "/coach/families" },
  { label: "Availability", href: "/coach/availability" },
  { label: "Pools", href: "/coach/pools" },
  { label: "Account settings", href: "/account" },
] as const;

const DESKTOP_NAV_BASE = [
  { label: "Home", href: "/dashboard" },
  { label: "Schedule", href: "/coach/schedule" },
  { label: "Availability", href: "/coach/availability" },
  { label: "Pools", href: "/coach/pools" },
  { label: "Swimmers", href: "/coach/swimmers" },
  { label: "Times & cuts", href: "/coach/times" },
  { label: "Meets", href: "/coach/meets" },
  { label: "Leaderboards", href: "/leaderboard" },
  { label: "Families", href: "/coach/families" },
] as const;

type NavLink = { label: string; href: string };

function buildCoachLinks(hasAnyBoard: boolean): { more: NavLink[]; desktop: NavLink[] } {
  const strip = (links: readonly NavLink[]): NavLink[] =>
    links.filter((link) => hasAnyBoard || link.href !== "/leaderboard");
  return { more: strip(MORE_SHEET_BASE), desktop: strip(DESKTOP_NAV_BASE) };
}

// ── Active-state helper ───────────────────────────────────────────────────────

export function isCoachLinkActive(href: string, pathname: string | null): boolean {
  if (!pathname) return false;
  if (href === "/dashboard") return pathname === "/dashboard";
  return pathname === href || pathname.startsWith(href + "/");
}

function isMoreActive(pathname: string | null, moreItems: NavLink[]): boolean {
  return moreItems.some((item) => isCoachLinkActive(item.href, pathname));
}

// ── Icons ─────────────────────────────────────────────────────────────────────

function HomeIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M3 9L10 3l7 6v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M7.5 18v-6h5v6" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

function ScheduleIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="3" y="4" width="14" height="13" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M7 2v4M13 2v4M3 9h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function SwimmersIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="7" cy="6" r="2.5" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M2 16c0-2.761 2.239-5 5-5s5 2.239 5 5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="14" cy="5" r="2" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M18 15c0-2.209-1.791-4-4-4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MoreIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="5" cy="10" r="1.5" fill="currentColor" />
      <circle cx="10" cy="10" r="1.5" fill="currentColor" />
      <circle cx="15" cy="10" r="1.5" fill="currentColor" />
    </svg>
  );
}

function FamiliesIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="6" cy="6" r="2.25" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="14" cy="6" r="2.25" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M2 16c0-2.485 1.79-4.5 4-4.5s4 2.015 4 4.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M10 16c0-2.485 1.79-4.5 4-4.5s4 2.015 4 4.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function AvailabilityIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 6v4l2.5 2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function PoolsIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M2 15c1.333-1 2.667-1 4 0s2.667 1 4 0 2.667-1 4 0 2.667 1 4 0"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path d="M5 11V5h4M15 11V5h-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function AccountIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="7.5" r="3" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M3.5 17c0-3.038 2.91-5.5 6.5-5.5s6.5 2.462 6.5 5.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function LogOutIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M12 3h3a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-3"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9 7l-3 3 3 3M6 10h8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type TabLabel = (typeof BOTTOM_NAV_TABS)[number]["label"];

const TAB_ICONS: Record<TabLabel, () => React.ReactElement> = {
  Home: HomeIcon,
  Schedule: ScheduleIcon,
  Swimmers: SwimmersIcon,
};

// ── More sheet ────────────────────────────────────────────────────────────────

// Every More-sheet row shows an icon from the same 20x20 line set as the
// bottom-tab icons above so the sheet reads as a continuation of the
// nav, not a separate styling language. Account and Log out used to
// render without one.
function MeetsIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="3" y="4" width="14" height="13" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M3 8h14" stroke="currentColor" strokeWidth="1.5" />
      <path d="M7 11h6M7 14h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function TimesCutsIcon() {
  // A stopwatch-ish glyph: clock face + top stem. Matches the "times & cuts"
  // theme without duplicating the schedule-clock shape used for Availability.
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle cx="10" cy="11" r="6" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10 8v3l2 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M8 3h4M10 3v2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function StandardsIcon() {
  // A simple tiered-bars glyph for the standards admin — reads as "levels"
  // without reusing another sheet item's shape.
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect x="3" y="12" width="3" height="5" rx="0.5" stroke="currentColor" strokeWidth="1.5" />
      <rect x="8.5" y="8" width="3" height="9" rx="0.5" stroke="currentColor" strokeWidth="1.5" />
      <rect x="14" y="4" width="3" height="13" rx="0.5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

const SHEET_ICONS: Record<string, () => React.ReactElement> = {
  "Times & cuts": TimesCutsIcon,
  Meets: MeetsIcon,
  Standards: StandardsIcon,
  Families: FamiliesIcon,
  Availability: AvailabilityIcon,
  Pools: PoolsIcon,
  "Account settings": AccountIcon,
};

interface MoreSheetProps {
  open: boolean;
  onClose: () => void;
  items: NavLink[];
}

function MoreSheet({ open, onClose, items }: MoreSheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function handleBackdropClick(event: React.MouseEvent<HTMLDialogElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const clickedOutside =
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom;
    if (clickedOutside) onClose();
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDialogElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  }

  // Hidden logout form so the submit button can target it
  return (
    <>
      <form id="coach-nav-logout-form" action={logout} className="hidden" />
      <dialog
        ref={dialogRef}
        className={styles.moreSheet}
        onClick={handleBackdropClick}
        onKeyDown={handleKeyDown}
        aria-label="More navigation options"
      >
        <div className={styles.moreSheetInner}>
          <div className="flex items-center justify-between px-5 py-4 border-b border-divider-section">
            <span className="text-sm font-semibold text-text-on-section">More</span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="inline-flex items-center justify-center w-10 h-10 rounded-button text-text-secondary-on-section hover:text-text-on-section transition-colors duration-150"
            >
              <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          </div>

          <nav aria-label="More options">
            <ul>
              {items.map((item) => {
                const Icon = SHEET_ICONS[item.label];
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onClose}
                      className="flex items-center gap-4 px-5 h-14 text-sm font-semibold text-text-on-section hover:bg-section-item-hover transition-colors duration-150"
                    >
                      {Icon && (
                        <span
                          aria-hidden="true"
                          className="inline-flex items-center justify-center w-5 h-5 shrink-0 text-text-secondary-on-section"
                        >
                          <Icon />
                        </span>
                      )}
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="border-t border-divider-section mt-1" />

          <div className={styles.moreSheetFooter}>
            <button
              type="submit"
              form="coach-nav-logout-form"
              className="flex items-center gap-4 w-full px-5 h-14 text-sm font-semibold text-text-on-section hover:bg-section-item-hover transition-colors duration-150"
            >
              <span
                aria-hidden="true"
                className="inline-flex items-center justify-center w-5 h-5 shrink-0 text-text-secondary-on-section"
              >
                <LogOutIcon />
              </span>
              Log out
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}

// ── Main nav ──────────────────────────────────────────────────────────────────

interface CoachNavProps {
  // See ParentNav — same prop, shared `buildCoachLinks` filters the
  // Leaderboards entry out of both the desktop header and the More sheet
  // when no board qualifies.
  hasAnyBoard: boolean;
}

export default function CoachNav({ hasAnyBoard }: CoachNavProps) {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const { more, desktop } = buildCoachLinks(hasAnyBoard);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setScrolled(entry !== undefined && !entry.isIntersecting);
      },
      { threshold: 0 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

  // Close sheet on route change
  useEffect(() => {
    setSheetOpen(false);
  }, [pathname]);

  return (
    <>
      <div ref={sentinelRef} aria-hidden="true" className="h-px" />

      {/* Sticky header */}
      <header
        className={`sticky top-0 z-50 bg-section text-text-on-section border-b transition-colors duration-200 ${
          scrolled ? "border-divider-section" : "border-transparent"
        }`}
      >
        <div className="mx-auto max-w-content px-page flex items-center justify-between h-[var(--header-height)]">
          <Link href="/" aria-label="Axiom Aquatics home">
            <ThemeLogo variant="auto" onDark />
          </Link>

          {/* Desktop center links — hidden on mobile */}
          <nav className="hidden tablet:flex items-center gap-1" aria-label="Coach navigation">
            {desktop.map((link) => {
              const active = isCoachLinkActive(link.href, pathname);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex items-center justify-center h-11 px-4 text-sm font-semibold rounded-button transition-colors duration-150 ${
                    active
                      ? "text-accent-on-section"
                      : "text-text-secondary-on-section hover:text-text-on-section"
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 tablet:gap-3">
            <CoachNotificationBell />
            <ThemeToggle />
            <ProfileMenu hasAnyBoard={hasAnyBoard} />
          </div>
        </div>
      </header>

      {/* Mobile bottom tab bar — hidden on tablet+ */}
      <nav
        data-testid="coach-bottom-nav"
        className={`${styles.tabBar} tablet:hidden fixed bottom-0 inset-x-0 z-50 bg-section text-text-on-section border-t border-divider-section flex`}
        aria-label="Coach navigation"
      >
        {BOTTOM_NAV_TABS.map((tab) => {
          const active = isCoachLinkActive(tab.href, pathname);
          const Icon = TAB_ICONS[tab.label];
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={`${styles.tabItem} flex flex-col items-center justify-center gap-1.5 flex-1 text-xs font-semibold transition-colors duration-150 ${
                active ? "text-accent-on-section" : "text-text-secondary-on-section"
              }`}
            >
              <Icon />
              <span>{tab.label}</span>
            </Link>
          );
        })}

        {/* More button */}
        <button
          ref={moreBtnRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          onClick={() => setSheetOpen(true)}
          className={`${styles.tabItem} flex flex-col items-center justify-center gap-1.5 flex-1 text-xs font-semibold transition-colors duration-150 ${
            isMoreActive(pathname, more) || sheetOpen
              ? "text-accent-on-section"
              : "text-text-secondary-on-section"
          }`}
        >
          <MoreIcon />
          <span>More</span>
        </button>
      </nav>

      <MoreSheet
        open={sheetOpen}
        onClose={() => {
          setSheetOpen(false);
          moreBtnRef.current?.focus();
        }}
        items={more}
      />
    </>
  );
}
