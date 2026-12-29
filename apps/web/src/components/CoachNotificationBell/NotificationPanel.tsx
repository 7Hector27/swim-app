import Link from "next/link";
import type { CoachNotificationListItem } from "@swim-app/shared";

import CoachNotificationIcon from "@/components/CoachNotificationIcon";
import { formatTimeAgo } from "@/lib/formatTimeAgo";
import styles from "./CoachNotificationBell.module.css";

interface Props {
  items: CoachNotificationListItem[];
  loading: boolean;
  listError: boolean;
  // Same text as the bell badge, or null when nothing is unread.
  countLabel: string | null;
  markAllError: boolean;
  onMarkAll: () => void;
  onItemOpen: (item: CoachNotificationListItem) => void;
  onClose: () => void;
}

const ROW_LAYOUT = "flex min-h-[59px] items-center gap-3 px-4 py-2.5";

export default function NotificationPanel({
  items,
  loading,
  listError,
  countLabel,
  markAllError,
  onMarkAll,
  onItemOpen,
  onClose,
}: Props) {
  const message = listError
    ? "Could not load notifications. Try again."
    : items.length > 0
      ? null
      : loading
        ? "Loading…"
        : "You’re all caught up.";

  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-1">
        <div className="flex items-baseline gap-2">
          <h2 className="text-lg text-heading">Notifications</h2>
          {countLabel !== null && (
            <span className="text-sm font-semibold text-text-secondary">{countLabel} new</span>
          )}
        </div>
        <button
          type="button"
          onClick={onMarkAll}
          disabled={countLabel === null || loading}
          className="min-h-11 text-sm font-bold text-link transition-[color,opacity] duration-150 hover:text-link-hover disabled:opacity-40"
        >
          Mark all read
        </button>
      </div>

      {markAllError && (
        <p role="alert" className="shrink-0 border-b border-border px-4 py-2 text-sm text-danger">
          Could not mark all as read. Try again.
        </p>
      )}

      {message !== null ? (
        <p className="px-4 py-6 text-sm text-text-secondary">{message}</p>
      ) : (
        <ul aria-label="Recent notifications" className={`${styles.list} divide-y divide-border`}>
          {items.map((item) => (
            <li key={item.id}>
              {item.scrubbed || item.clickUrl === "" ? (
                <div className={`${ROW_LAYOUT} opacity-70`}>
                  <RowContent item={item} />
                </div>
              ) : (
                <Link
                  href={item.clickUrl}
                  onClick={() => onItemOpen(item)}
                  className={`${ROW_LAYOUT} transition-colors duration-150 hover:bg-accent/10 focus-visible:-outline-offset-2`}
                >
                  <RowContent item={item} />
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}

      <Link
        href="/coach/notifications"
        onClick={onClose}
        className="flex min-h-12 shrink-0 items-center justify-center border-t border-border text-sm font-bold text-link transition-colors duration-150 hover:text-link-hover focus-visible:-outline-offset-2"
      >
        View all notifications
      </Link>
    </>
  );
}

function RowContent({ item }: { item: CoachNotificationListItem }) {
  const isUnread = item.readAt === null;
  return (
    <>
      <CoachNotificationIcon icon={item.icon} className="h-8 w-8 rounded-[9px]" />
      <span className="min-w-0 flex-1">
        <span
          className={`block truncate text-sm text-heading ${isUnread ? "font-bold" : "font-semibold"}`}
        >
          {item.title}
        </span>
        <span className="block truncate text-xs text-text-secondary">
          {item.needsApproval ? (
            <>
              <span className="font-bold text-pending-text">Needs your OK</span>
              {item.subject && ` · ${item.subject}`}
            </>
          ) : (
            item.body
          )}
        </span>
      </span>
      <time dateTime={item.createdAt} className="shrink-0 text-xs font-bold text-text-secondary">
        {formatTimeAgo(item.createdAt)}
      </time>
      {/* The slot stays when read so the times line up. */}
      <span className="flex w-2 shrink-0">
        {isUnread && (
          <span className="h-2 w-2 rounded-full bg-accent">
            <span className="sr-only">Unread</span>
          </span>
        )}
      </span>
    </>
  );
}
