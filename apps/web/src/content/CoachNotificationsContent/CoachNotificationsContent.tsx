"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CoachNotificationFilter,
  CoachNotificationListItem,
  CoachNotificationListResponse,
} from "@swim-app/shared";

import CoachPageHeader from "@/components/CoachPageHeader";
import {
  COACH_NOTIFICATIONS_CHANGED_EVENT,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type ApiResult,
} from "@/lib/api/coachAlerts";
import FilterChips from "./FilterChips";
import { groupNotificationsByDate } from "./groupByDate";
import NotificationRow from "./NotificationRow";

const PAGE_SIZE = 20;
// The API rejects a larger ?limit.
const MAX_REQUEST_SIZE = 100;

type LoadStatus = "idle" | "loading" | "loadingMore" | "failed" | "loadMoreFailed";

const EMPTY_MESSAGES: Record<CoachNotificationFilter, string> = {
  all: "No notifications yet.",
  unread: "You’re all caught up.",
  needs_approval: "Nothing needs your OK.",
  bookings: "No bookings yet.",
  cancellations: "No cancellations.",
};

// Always reads from the newest row, so rows that were added or left the
// filter since the last load can't shift a page and skip or repeat others.
async function fetchFirst(
  filter: CoachNotificationFilter,
  count: number,
): Promise<ApiResult<CoachNotificationListResponse>> {
  const offsets = Array.from(
    { length: Math.ceil(count / MAX_REQUEST_SIZE) },
    (_, index) => index * MAX_REQUEST_SIZE,
  );
  const pages = await Promise.all(
    offsets.map((offset) =>
      fetchNotifications({
        order: "chronological",
        filter,
        offset,
        limit: Math.min(MAX_REQUEST_SIZE, count - offset),
      }),
    ),
  );
  const items: CoachNotificationListItem[] = [];
  let lastPage = pages[0]!;
  for (const page of pages) {
    if (!page.ok) return page;
    items.push(...page.data.items);
    lastPage = page;
  }
  return lastPage.ok ? { ok: true, data: { ...lastPage.data, items } } : lastPage;
}

export default function CoachNotificationsContent() {
  const [filter, setFilter] = useState<CoachNotificationFilter>("all");
  const [items, setItems] = useState<CoachNotificationListItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [needsApprovalCount, setNeedsApprovalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>("loading");
  const [markAllError, setMarkAllError] = useState(false);
  // Only the latest request may write state, so a slow response for one
  // filter can't land on top of another.
  const latestRequest = useRef(0);
  // How many rows the list should hold. "Load more" raises it, and every
  // refetch asks for this many, so a refetch can't undo a "Load more".
  const wantedCount = useRef(PAGE_SIZE);

  const load = useCallback(async () => {
    latestRequest.current += 1;
    const request = latestRequest.current;
    const result = await fetchFirst(filter, wantedCount.current);
    if (request !== latestRequest.current) return;
    if (result.ok) {
      setItems(result.data.items);
      setUnreadCount(result.data.unreadCount);
      setNeedsApprovalCount(result.data.needsApprovalCount);
      setHasMore(result.data.hasMore ?? false);
    }
    setLoadStatus((previous) => {
      if (result.ok) return "idle";
      // A failed quiet refetch leaves the current rows alone.
      if (previous === "loading") return "failed";
      return previous === "loadingMore" ? "loadMoreFailed" : previous;
    });
  }, [filter]);

  // First load, and again whenever the filter changes.
  useEffect(() => {
    wantedCount.current = PAGE_SIZE;
    setLoadStatus("loading");
    void load();
  }, [load]);

  // Quiet refetch when the bell changes read-state or the tab regains focus.
  useEffect(() => {
    function handleChanged() {
      void load();
    }
    window.addEventListener(COACH_NOTIFICATIONS_CHANGED_EVENT, handleChanged);
    window.addEventListener("focus", handleChanged);
    return () => {
      window.removeEventListener(COACH_NOTIFICATIONS_CHANGED_EVENT, handleChanged);
      window.removeEventListener("focus", handleChanged);
    };
  }, [load]);

  const loading = loadStatus === "loading";
  const visibleItems = useMemo(() => (loadStatus === "failed" ? [] : items), [loadStatus, items]);
  const groups = useMemo(
    () => groupNotificationsByDate(visibleItems, new Date().toISOString()),
    [visibleItems],
  );

  function handleLoadMore() {
    wantedCount.current = items.length + PAGE_SIZE;
    setLoadStatus("loadingMore");
    void load();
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

            {loadStatus === "failed" && (
              <p role="alert" className="text-sm text-danger">
                Could not load notifications. Reload the page to try again.
              </p>
            )}
            {loading && visibleItems.length === 0 && (
              <p className="py-6 text-sm text-text-secondary">Loading…</p>
            )}
            {!loading && loadStatus !== "failed" && visibleItems.length === 0 && (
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

            {hasMore && loadStatus !== "failed" && (
              <div className="flex flex-col items-center gap-2">
                {loadStatus === "loadMoreFailed" && (
                  <p role="alert" className="text-sm text-danger">
                    Could not load more notifications.
                  </p>
                )}
                <button
                  type="button"
                  onClick={handleLoadMore}
                  disabled={loadStatus === "loadingMore" || loading}
                  className="h-11 rounded-button border border-border px-5 text-sm font-bold text-heading transition-[border-color,transform] duration-150 hover:border-text-secondary active:scale-[0.97] disabled:opacity-50 motion-reduce:transform-none"
                >
                  {loadStatus === "loadingMore"
                    ? "Loading…"
                    : loadStatus === "loadMoreFailed"
                      ? "Try again"
                      : "Load more"}
                </button>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
