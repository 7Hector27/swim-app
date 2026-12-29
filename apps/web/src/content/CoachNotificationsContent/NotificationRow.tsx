import Link from "next/link";
import type { CoachNotificationListItem } from "@swim-app/shared";

import CoachNotificationIcon from "@/components/CoachNotificationIcon";
import { formatTimeAgo } from "@/lib/formatTimeAgo";

interface Props {
  item: CoachNotificationListItem;
  onOpen: (item: CoachNotificationListItem) => void;
}

export default function NotificationRow({ item, onOpen }: Props) {
  const isUnread = item.readAt === null;
  const canOpen = !item.scrubbed && item.clickUrl !== "";

  return (
    <li
      className={`relative grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 px-3.5 py-3.5 transition-colors duration-150 tablet:grid-rows-[auto_1fr] tablet:px-4 ${
        isUnread ? "bg-accent/5" : ""
      } ${canOpen ? "hover:bg-accent/10" : "opacity-70"}`}
    >
      <CoachNotificationIcon icon={item.icon} className="row-span-2 h-9 w-9 rounded-[10px]" />

      <div className="min-w-0 tablet:row-span-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3
            className={`font-body text-base leading-snug text-heading ${isUnread ? "font-bold" : "font-semibold"}`}
          >
            {canOpen ? (
              // The ::after layer stretches the link over the whole row.
              <Link
                href={item.clickUrl}
                onClick={() => onOpen(item)}
                className="outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus-ring"
              >
                {item.title}
              </Link>
            ) : (
              item.title
            )}
          </h3>
          {item.needsApproval && (
            <span className="rounded-full bg-pending-soft px-2.5 py-0.5 text-xs font-extrabold text-pending-text">
              Needs your OK
            </span>
          )}
        </div>
        <p className="mt-0.5 text-sm text-text">{item.body}</p>
        {item.context && <p className="text-xs text-text-secondary">{item.context}</p>}
      </div>

      <div className="flex h-5 items-center gap-1.5 justify-self-end text-xs font-bold text-text-secondary">
        <time dateTime={item.createdAt}>{formatTimeAgo(item.createdAt)}</time>
        {isUnread && (
          <span className="h-2 w-2 rounded-full bg-accent">
            <span className="sr-only">Unread</span>
          </span>
        )}
      </div>

      {item.needsApproval && (
        <Link
          href={item.clickUrl}
          onClick={() => onOpen(item)}
          aria-label={`Review ${item.title}, ${item.subject ?? ""}`}
          className="relative col-start-2 mt-2 inline-flex h-11 items-center justify-self-start rounded-button bg-button-primary-background px-4 text-sm font-bold text-button-primary-text transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring tablet:col-start-3 tablet:mt-1 tablet:justify-self-end"
        >
          Review
        </Link>
      )}
    </li>
  );
}
