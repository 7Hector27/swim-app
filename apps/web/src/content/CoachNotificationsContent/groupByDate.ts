// Groups a newest-first list of notifications into Today, Yesterday and
// Earlier by the coach's LA calendar date. Dates are compared as YYYY-MM-DD
// strings in America/Los_Angeles so DST changes and UTC midnight don't move
// a row into the wrong group.

import type { CoachNotificationListItem } from "@swim-app/shared";

const LA_TZ = "America/Los_Angeles";

export type NotificationGroupKey = "today" | "yesterday" | "earlier";

export interface NotificationGroup {
  key: NotificationGroupKey;
  label: string;
  items: CoachNotificationListItem[];
}

const GROUP_LABELS: Record<NotificationGroupKey, string> = {
  today: "Today",
  yesterday: "Yesterday",
  earlier: "Earlier",
};

const GROUP_ORDER: NotificationGroupKey[] = ["today", "yesterday", "earlier"];

function laDateString(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: LA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function dayBefore(dateString: string): string {
  const [year, month, day] = dateString.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10);
}

export function groupNotificationsByDate(
  items: CoachNotificationListItem[],
  nowIso: string,
): NotificationGroup[] {
  const today = laDateString(nowIso);
  const yesterday = dayBefore(today);

  function groupKeyFor(item: CoachNotificationListItem): NotificationGroupKey {
    const createdDate = laDateString(item.createdAt);
    if (createdDate >= today) return "today";
    return createdDate === yesterday ? "yesterday" : "earlier";
  }

  return GROUP_ORDER.map((key) => ({
    key,
    label: GROUP_LABELS[key],
    items: items.filter((item) => groupKeyFor(item) === key),
  })).filter((group) => group.items.length > 0);
}
