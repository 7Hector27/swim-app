// Parent-side balance history row. Delegates to the shared
// BalanceHistoryRow so the parent and coach surfaces render identical
// composition; the only parent-specific thing is the lesson link
// target — parents follow their /dashboard/lessons/[id] page.

import type { BalanceHistoryEntry } from "@swim-app/shared";

import { BalanceHistoryRow } from "@/components/BalanceHistoryRow";

interface HistoryRowProps {
  entry: BalanceHistoryEntry;
  // Optional pass-through for callers that need to tag the row for
  // fade/stagger animations (the full-history "Load more" surface).
  className?: string | undefined;
  "data-newly-appended"?: boolean | undefined;
  "data-stagger"?: number | undefined;
}

export function HistoryRow({ entry, className, ...dataAttrs }: HistoryRowProps) {
  return (
    <BalanceHistoryRow
      entry={entry}
      hrefForLessonId={(id) => `/dashboard/lessons/${id}`}
      className={className}
      {...dataAttrs}
    />
  );
}
