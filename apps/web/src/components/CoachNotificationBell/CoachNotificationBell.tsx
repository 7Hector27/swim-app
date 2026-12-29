"use client";

import { useCallback, useEffect, useRef, useState, type FocusEvent } from "react";
import { usePathname } from "next/navigation";
import type { CoachNotificationListItem } from "@swim-app/shared";

import {
  COACH_NOTIFICATIONS_CHANGED_EVENT,
  fetchNotifications,
  fetchUnreadCount,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/api/coachAlerts";
import NotificationPanel from "./NotificationPanel";
import styles from "./CoachNotificationBell.module.css";

const POLL_INTERVAL_MS = 60_000;
const PANEL_ID = "coach-notification-panel";

function formatUnreadCount(count: number): string | null {
  if (count === 0) return null;
  return count > 99 ? "99+" : String(count);
}

export default function CoachNotificationBell() {
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [items, setItems] = useState<CoachNotificationListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState(false);
  const [markAllError, setMarkAllError] = useState(false);
  const [animateBadge, setAnimateBadge] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  const refreshUnread = useCallback(async () => {
    const result = await fetchUnreadCount();
    if (!result.ok) return;
    setUnreadCount((previous) => {
      if (result.data.count > previous) setAnimateBadge(true);
      return result.data.count;
    });
  }, []);

  const refreshList = useCallback(async () => {
    setLoading(true);
    setListError(false);
    const result = await fetchNotifications();
    setLoading(false);
    if (!result.ok) {
      setListError(true);
      return;
    }
    setItems(result.data.items);
    setUnreadCount(result.data.unreadCount);
  }, []);

  // The poll is the floor for freshness. The changed event covers
  // mark-read from /coach/notifications so the badge never lags behind.
  useEffect(() => {
    void refreshUnread();
    const timer = window.setInterval(() => void refreshUnread(), POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [refreshUnread]);

  useEffect(() => {
    function handleChanged() {
      void refreshUnread();
    }
    window.addEventListener(COACH_NOTIFICATIONS_CHANGED_EVENT, handleChanged);
    return () => window.removeEventListener(COACH_NOTIFICATIONS_CHANGED_EVENT, handleChanged);
  }, [refreshUnread]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus({ preventScroll: true });

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      // The scrim closes on click instead. Closing it on pointerdown would
      // let the rest of the tap land on the page underneath.
      if (target === scrimRef.current) return;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  // Lock page scroll behind the phone card. Same 768px breakpoint as the
  // CSS; re-checked on change so rotating the device releases the lock.
  useEffect(() => {
    if (!open) return;
    const query = window.matchMedia("(max-width: 768px)");
    const previousOverflow = document.body.style.overflow;
    function applyLock() {
      document.body.style.overflow = query.matches ? "hidden" : previousOverflow;
    }
    applyLock();
    query.addEventListener("change", applyLock);
    return () => {
      query.removeEventListener("change", applyLock);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  useEffect(() => {
    if (!animateBadge) return;
    const timer = window.setTimeout(() => setAnimateBadge(false), 480);
    return () => window.clearTimeout(timer);
  }, [animateBadge]);

  function handleToggle() {
    if (!open) void refreshList();
    setOpen(!open);
  }

  // Tabbing out of the panel closes it. A null target means focus went
  // nowhere (a click on plain text, a button turning disabled), so stay open.
  function handlePanelBlur(event: FocusEvent<HTMLDivElement>) {
    const nextFocus = event.relatedTarget;
    if (!nextFocus || event.currentTarget.contains(nextFocus)) return;
    if (triggerRef.current?.contains(nextFocus)) return;
    setOpen(false);
  }

  function handleItemOpen(item: CoachNotificationListItem) {
    setOpen(false);
    if (item.readAt) return;
    const now = new Date().toISOString();
    setItems((rows) => rows.map((row) => (row.id === item.id ? { ...row, readAt: now } : row)));
    setUnreadCount((count) => Math.max(0, count - 1));
    void markNotificationRead(item.id);
  }

  async function handleMarkAll() {
    const previousItems = items;
    const previousUnreadCount = unreadCount;
    const now = new Date().toISOString();
    // The button is about to turn disabled, which would drop focus.
    panelRef.current?.focus({ preventScroll: true });
    setItems((rows) => rows.map((row) => ({ ...row, readAt: row.readAt ?? now })));
    setUnreadCount(0);
    setMarkAllError(false);
    const result = await markAllNotificationsRead();
    if (!result.ok) {
      setItems(previousItems);
      setUnreadCount(previousUnreadCount);
      setMarkAllError(true);
    }
  }

  const countLabel = formatUnreadCount(unreadCount);
  const panelState = open ? "open" : "closed";

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={PANEL_ID}
        aria-label={unreadCount === 0 ? "Notifications" : `Notifications, ${unreadCount} unread`}
        onClick={handleToggle}
        className="relative inline-flex h-11 w-11 items-center justify-center rounded-button text-text-secondary-on-section transition-[color,transform] duration-150 hover:text-text-on-section active:scale-[0.97] motion-reduce:transform-none"
      >
        <span className="relative inline-flex items-center justify-center">
          <BellIcon active={unreadCount > 0} />
          {countLabel !== null && (
            <span
              aria-hidden="true"
              className={`absolute -right-1.5 -top-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent-on-section px-1 text-xs font-bold text-section ${animateBadge ? styles.badgePulse : ""}`}
            >
              {countLabel}
            </span>
          )}
        </span>
      </button>

      <div
        ref={scrimRef}
        aria-hidden="true"
        data-testid="notification-scrim"
        data-state={panelState}
        onClick={() => setOpen(false)}
        className={styles.scrim}
      />
      <div
        ref={panelRef}
        id={PANEL_ID}
        role="dialog"
        aria-label="Notifications"
        aria-hidden={!open}
        tabIndex={-1}
        data-state={panelState}
        onBlur={handlePanelBlur}
        className={`${styles.panel} rounded-card border border-card-raised-border border-t-card-raised-top-edge bg-card-raised-bg text-text`}
      >
        <NotificationPanel
          items={items}
          loading={loading}
          listError={listError}
          countLabel={countLabel}
          markAllError={markAllError}
          onMarkAll={handleMarkAll}
          onItemOpen={handleItemOpen}
          onClose={() => setOpen(false)}
        />
      </div>
    </>
  );
}

function BellIcon({ active }: { active: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M4.5 15h11l-1.4-1.6a2 2 0 0 1-.5-1.3V9.3A3.6 3.6 0 0 0 10 5.75 3.6 3.6 0 0 0 6.4 9.3v2.8a2 2 0 0 1-.5 1.3L4.5 15Z"
        stroke="currentColor"
        strokeWidth={active ? 1.75 : 1.5}
        strokeLinejoin="round"
      />
      <path d="M8.25 17h3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M10 4.5V3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
