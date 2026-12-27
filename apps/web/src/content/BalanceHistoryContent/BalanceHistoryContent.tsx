"use client";

import { useId, useMemo, useState, useTransition } from "react";

import type { BalanceHistoryEntry, BalanceHistoryResponse } from "@swim-app/shared";

import { fetchMoreHistoryAction } from "@/content/AccountBalanceContent/actions";

import DayGroup from "./DayGroup";
import FilterChips from "./FilterChips";
import HistoryHero from "./HistoryHero";
import { groupByLaDay, matchesFilter, type HistoryFilter } from "./helpers";

interface BalanceHistoryContentProps {
  initial: BalanceHistoryResponse | null;
  balanceCents: number | null;
}

// ADR 036 Phase 8 Part B Stop 3 piece 7: full transaction history at
// /account/balance/history. The API already returns 20 rows per page
// anchored to the ledger's temporal boundary, so running balances stay
// correct across pages — no client-side summing. See
// apps/api/src/routes/payments.ts HISTORY_PAGE_SIZE for the page size.
export default function BalanceHistoryContent({
  initial,
  balanceCents,
}: BalanceHistoryContentProps) {
  const [entries, setEntries] = useState<BalanceHistoryEntry[]>(initial?.entries ?? []);
  const [cursor, setCursor] = useState<string | null>(initial?.nextCursor ?? null);
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const headingIdPrefix = useId();

  // The history endpoint has no `type` query param — filtering is purely
  // client-side over the rows the API has already paged in. Load more
  // keeps appending raw rows; the active filter re-applies naturally.
  const visibleGroups = useMemo(() => {
    const filtered = entries.filter((entry) => matchesFilter(entry, filter));
    return groupByLaDay(filtered);
  }, [entries, filter]);

  function handleLoadMore() {
    if (!cursor) return;
    setError(null);
    startTransition(async () => {
      const result = await fetchMoreHistoryAction(cursor);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setEntries((prev) => [...prev, ...result.data.entries]);
      setCursor(result.data.nextCursor);
    });
  }

  const hasAnyEntries = entries.length > 0;
  const hasFilteredEntries = visibleGroups.length > 0;

  return (
    <div className="flex flex-col flex-1 bg-background">
      <HistoryHero balanceCents={balanceCents} />

      <main
        id="main-content"
        className="mx-auto w-full max-w-[720px] px-page pt-4 pb-24 flex flex-col gap-5"
      >
        {hasAnyEntries && <FilterChips value={filter} onChange={setFilter} />}

        {!hasAnyEntries ? (
          <EmptyState />
        ) : !hasFilteredEntries ? (
          <FilteredEmptyState />
        ) : (
          <div data-testid="balance-history-list" className="flex flex-col gap-5">
            {visibleGroups.map((group) => (
              <DayGroup
                key={group.key}
                headingId={`${headingIdPrefix}-${group.key}`}
                heading={group.heading}
                entries={group.entries}
              />
            ))}
          </div>
        )}

        {cursor ? (
          <button
            type="button"
            onClick={handleLoadMore}
            disabled={pending}
            data-testid="balance-history-load-more"
            className="w-full inline-flex items-center justify-center h-12 rounded-button border-[1.5px] border-button-outline text-button-outline font-bold text-sm transition-opacity hover:opacity-80 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            {pending ? "Loading\u2026" : "Load more"}
          </button>
        ) : null}

        {error ? (
          <p role="alert" aria-live="polite" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </main>
    </div>
  );
}

function EmptyState() {
  return (
    <section className="bg-surface-raised border border-border rounded-card p-6 text-center">
      <p className="text-base font-bold text-heading">No transactions yet.</p>
      <p className="mt-1 text-sm text-text-secondary">
        Charges and refunds show up here.
      </p>
    </section>
  );
}

function FilteredEmptyState() {
  return (
    <section className="bg-surface-raised border border-border rounded-card p-6 text-center">
      <p className="text-base font-bold text-heading">No matching transactions.</p>
      <p className="mt-1 text-sm text-text-secondary">
        Try a different filter.
      </p>
    </section>
  );
}
