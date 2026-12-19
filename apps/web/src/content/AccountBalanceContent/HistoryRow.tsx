// Parent-side balance history row. Delegates to the shared
// BalanceHistoryRow so the parent and coach surfaces render identical
// composition; the only parent-specific thing is the lesson link
// target — parents follow their /dashboard/lessons/[id] page.

import type { BalanceHistoryEntry } from "@swim-app/shared";

import { BalanceHistoryRow } from "@/components/BalanceHistoryRow";

export function HistoryRow({ entry }: { entry: BalanceHistoryEntry }) {
  return (
    <BalanceHistoryRow
      entry={entry}
      hrefForLessonId={(id) => `/dashboard/lessons/${id}`}
    />
  );
}
