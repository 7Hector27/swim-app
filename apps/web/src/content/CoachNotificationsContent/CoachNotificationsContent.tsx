"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CoachNotificationFilter, CoachNotificationListItem } from "@swim-app/shared";

import CoachPageHeader from "@/components/CoachPageHeader";
import {
  COACH_NOTIFICATIONS_CHANGED_EVENT,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/api/coachAlerts";
import FilterChips from "./FilterChips";
import { groupNotificationsByDate } from "./groupByDate";
import NotificationRow from "./NotificationRow";

const PAGE_SIZE = 20;
// The API rejects a larger ?limit.
const MAX_REFRESH_SIZE = 100;

const EMPTY_MESSAGES: Record<CoachNotificationFilter, string> = {
  all: "No notifications yet.",
  unread: "You’re all caught up.",
  needs_approval: "Nothing needs your OK.",
  bookings: "No bookings yet.",
  cancellations: "No cancellations.",
};

export default function CoachNotificationsContent() {
  const [filter, setFilter] = useState<CoachNotificationFilter>("all");
  const [items, setItems] = useState<CoachNotificationListItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [needsApprovalCount, setNeedsApprovalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [error, setError] = useState(false);
  const [markAllError, setMarkAllError] = useState(false);
  // Only the latest request may write state, so a slow response for one
  // filter can't land on top of another.
  const latestRequest = useRef(0);
  const loadedCount = useRef(0);
  loadedCount.current = items.length;
  const isLoading = useRef(true);
  isLoading.current = loading;

  const load = useCallback(
    async (limit: number): Promise<"ok" | "failed" | "stale"> => {
      latestRequest.current += 1;
      const request = latestRequest.current;
      const result = await fetchNotifications({ order: "chronological", filter, offset: 0, limit });
      if (request !== latestRequest.current) return "stale";
      setLoadingMore(false);
      if (!result.ok) return "failed";
      setItems(result.data.items);
      setUnreadCount(result.data.unreadCount);
      setNeedsApprovalCount(result.data.needsApprovalCount);
      setHasMore(result.data.hasMore ?? false);
      setError(false);
      setLoading(false);
      return "ok";
    },
    [filter],
  );

  // First load, and again whenever the filter changes.
  useEffect(() => {
    setLoading(true);
    setError(false);
    setLoadMoreError(false);
    void load(PAGE_SIZE).then((outcome) => {
      if (outcome !== "failed") return;
      setItems([]);
      setHasMore(false);
      setError(true);
      setLoading(false);
    });
  }, [load]);

  // Quiet refetch when the bell changes read-state or the tab regains
  // focus. Asks for as many rows as are showing so "Load more" pages stay.
  // On failure the current rows stay as they are.
  useEffect(() => {
    function handleChanged() {
      if (isLoading.current || loadedCount.current > MAX_REFRESH_SIZE) return;
      void load(Math.max(PAGE_SIZE, loadedCount.current));
    }
    window.addEventListener(COACH_NOTIFICATIONS_CHANGED_EVENT, handleChanged);
    window.addEventListener("focus", handleChanged);
    return () => {
      window.removeEventListener(COACH_NOTIFICATIONS_CHANGED_EVENT, handleChanged);
      window.removeEventListener("focus", handleChanged);
    };
  }, [load]);

  const groups = useMemo(
    () => groupNotificationsByDate(items, new Date().toISOString()),
    [items],
  );

  async function handleLoadMore() {
    latestRequest.current += 1;
    const request = latestRequest.current;
    setLoadingMore(true);
    setLoadMoreError(false);
    const result = await fetchNotifications({
      order: "chronological",
      filter,
      offset: items.length,
      limit: PAGE_SIZE,
    });
    if (request !== latestRequest.current) return;
    setLoadingMore(false);
    if (!result.ok) {
      setLoadMoreError(true);
      return;
    }
    setItems((previous) => [...previous, ...result.data.items]);
    setHasMore(result.data.hasMore ?? false);
  }

  function handleOpen(item: CoachNotificationListItem) {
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

  return (
    <div className="flex flex-1 flex-col bg-background">
      <CoachPageHeader
        title="Notifications"
        meta={
          <p className="flex flex-wrap items-center gap-x-3">
            <span>{unreadCount} unread</span>
            {needsApprovalCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-bold text-pending">
                  {needsApprovalCount} {needsApprovalCount === 1 ? "needs" : "need"} your OK
                </span>
              </>
            )}
          </p>
        }
        rightSlot={
          <div className="flex flex-col items-start gap-2 tablet:items-end">
            <button
              type="button"
              onClick={handleMarkAll}
              disabled={unreadCount === 0 || loading}
              className="inline-flex h-11 items-center justify-center whitespace-nowrap rounded-button border border-divider-section px-5 text-sm font-bold text-text-on-section transition-[background-color,transform,opacity] duration-150 hover:bg-section-item-hover active:scale-[0.97] disabled:opacity-50 motion-reduce:transform-none"
            >
              Mark all as read
            </button>
            {markAllError && (
              <p role="alert" className="text-sm text-text-on-section">
                Could not mark all as read. Try again.
              </p>
            )}
          </div>
        }
      />

      <main id="main-content" className="flex-1">
        <div className="relative z-[2] mx-auto -mt-14 max-w-[calc(860px+2*var(--page-padding))] px-page pb-20 tablet:-mt-24 tablet:pb-32 desktop:-mt-28">
          <div className="flex flex-col gap-4 rounded-card border border-card-raised-border border-t-card-raised-top-edge bg-card-raised-bg p-[18px] text-text tablet:p-6">
            <FilterChips
              active={filter}
              unreadCount={unreadCount}
              needsApprovalCount={needsApprovalCount}
              onChange={setFilter}
            />

            {error && (
              <p role="alert" className="text-sm text-danger">
                Could not load notifications. Reload the page to try again.
              </p>
            )}
            {loading && items.length === 0 && (
              <p className="py-6 text-sm text-text-secondary">Loading…</p>
            )}
            {!loading && !error && items.length === 0 && (
              <p className="py-6 text-sm text-text-secondary">{EMPTY_MESSAGES[filter]}</p>
            )}

            {groups.length > 0 && (
              <div
                aria-busy={loading}
                className={`flex flex-col gap-4 transition-opacity duration-150 ${loading ? "opacity-60" : ""}`}
              >
                {groups.map((group) => (
                  <section key={group.key} aria-labelledby={`notifications-group-${group.key}`}>
                    <h2
                      id={`notifications-group-${group.key}`}
                      className="font-body text-xs font-bold uppercase tracking-wider text-text-secondary"
                    >
                      {group.label}
                    </h2>
                    <ul className="mt-2 divide-y divide-border overflow-hidden rounded-[14px] border border-border dark:bg-card-inset-bg/40">
                      {group.items.map((item) => (
                        <NotificationRow key={item.id} item={item} onOpen={handleOpen} />
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}

            {hasMore && (
              <div className="flex flex-col items-center gap-2">
                {loadMoreError && (
                  <p role="alert" className="text-sm text-danger">
                    Could not load more notifications.
                  </p>
                )}
                <button
                  type="button"
                  onClick={handleLoadMore}
                  disabled={loadingMore || loading}
                  className="h-11 rounded-button border border-border px-5 text-sm font-bold text-heading transition-[border-color,transform] duration-150 hover:border-text-secondary active:scale-[0.97] disabled:opacity-50 motion-reduce:transform-none"
                >
                  {loadingMore ? "Loading…" : loadMoreError ? "Try again" : "Load more"}
                </button>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
