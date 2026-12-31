"use client";

import { useId, useMemo, useState } from "react";

import type { BalanceHistoryFilter, BalanceHistoryResponse } from "@swim-app/shared";

import { DayGroup, groupByLaDay } from "@/components/BalanceHistory";
import { fetchHistoryAction } from "@/content/AccountBalanceContent/actions";

import FilterChips from "./FilterChips";
import HistoryHero from "./HistoryHero";

const LOAD_FAILED_MESSAGE = "Could not load your transactions. Please try again.";

const LOAD_BUTTON_CLASS =
  "w-full inline-flex items-center justify-center h-12 rounded-button border-[1.5px] border-button-outline text-button-outline font-bold text-sm transition-opacity hover:opacity-80 aria-disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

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
  // What has been loaded so far under each filter. The server does the
  // filtering, so a chip finds matching rows however far back they are.
  const [pages, setPages] = useState<Partial<Record<BalanceHistoryFilter, BalanceHistoryResponse>>>(
    initial === null ? {} : { all: initial },
  );
  const [filter, setFilter] = useState<BalanceHistoryFilter>("all");
  // More than one can load at once: a parent can switch chips mid-load.
  const [loadingFilters, setLoadingFilters] = useState<BalanceHistoryFilter[]>([]);
  const [failure, setFailure] = useState<{
    filter: BalanceHistoryFilter;
    message: string;
  } | null>(initial === null ? { filter: "all", message: LOAD_FAILED_MESSAGE } : null);
  const headingIdPrefix = useId();

  const page = pages[filter];
  const isLoading = loadingFilters.includes(filter);
  const visibleGroups = useMemo(() => groupByLaDay(page?.entries ?? []), [page]);

  async function loadPage(nextFilter: BalanceHistoryFilter, cursor: string | null) {
    if (loadingFilters.includes(nextFilter)) return;
    setFailure(null);
    setLoadingFilters((previous) => [...previous, nextFilter]);
    // A thrown error means the request never arrived, for example offline.
    const result = await fetchHistoryAction(nextFilter, cursor).catch(() => ({
      ok: false as const,
      message: LOAD_FAILED_MESSAGE,
    }));
    setLoadingFilters((previous) => previous.filter((loading) => loading !== nextFilter));
    if (!result.ok) {
      setFailure({ filter: nextFilter, message: result.message });
      return;
    }
    const { entries, nextCursor } = result.data;
    setPages((previous) => ({
      ...previous,
      [nextFilter]: {
        entries: cursor === null ? entries : [...(previous[nextFilter]?.entries ?? []), ...entries],
        nextCursor,
      },
    }));
  }

  function handleFilterChange(nextFilter: BalanceHistoryFilter) {
    setFilter(nextFilter);
    if (pages[nextFilter] === undefined) void loadPage(nextFilter, null);
  }

  const hasNoTransactions = pages.all !== undefined && pages.all.entries.length === 0;

  return (
    <div className="flex flex-col flex-1 bg-background">
      <HistoryHero balanceCents={balanceCents} />

      <main
        id="main-content"
        className="mx-auto w-full max-w-[720px] px-page pt-4 pb-24 flex flex-col gap-5"
      >
        {!hasNoTransactions && <FilterChips value={filter} onChange={handleFilterChange} />}

        {hasNoTransactions ? (
          <EmptyState />
        ) : page === undefined ? null : page.entries.length === 0 ? (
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

        <p role="status" className={page === undefined && isLoading ? "text-sm text-text-secondary" : "sr-only"}>
          {isLoading ? "Loading\u2026" : ""}
        </p>

        {failure?.filter === filter ? (
          <p role="alert" className="text-sm text-danger">
            {failure.message}
          </p>
        ) : null}

        {page === undefined && !isLoading ? (
          <button
            type="button"
            onClick={() => void loadPage(filter, null)}
            className={LOAD_BUTTON_CLASS}
          >
            Try again
          </button>
        ) : page !== undefined && page.nextCursor !== null ? (
          <button
            type="button"
            // Not disabled while loading, which would drop keyboard focus.
            onClick={() => {
              if (!isLoading) void loadPage(filter, page.nextCursor);
            }}
            aria-disabled={isLoading || undefined}
            data-testid="balance-history-load-more"
            className={LOAD_BUTTON_CLASS}
          >
            {isLoading ? "Loading\u2026" : "Load more"}
          </button>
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
      <p className="text-base font-bold text-heading">Nothing here yet.</p>
      <p className="mt-1 text-sm text-text-secondary">
        Your other transactions are under All.
      </p>
    </section>
  );
}
