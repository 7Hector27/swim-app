"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type {
  BalanceEntryType,
  CashRefundNeedsAttentionEntry,
  CoachFamiliesSortKey,
  CoachHouseholdBalanceListResponse,
  CoachHouseholdBalanceSummary,
} from "@swim-app/shared";

import { formatDollars } from "@/lib/formatDollars";
import { markCashRefundHandledAction } from "./actions";

// Low-balance threshold: one 30-min 1-swimmer lesson. Matches
// LOW_BALANCE_THRESHOLD_CENTS in apps/api/src/routes/coachHouseholds.ts
// so the page's chip count and the server's lowBalanceCount agree.
const LOW_BALANCE_THRESHOLD_CENTS = 6_000;

// First names whose default initial-tile should use the warm/amber tone;
// everything else gets the cool/green tone. Deterministic and purely
// cosmetic — hashing on the first letter alternates the two colors so
// stacked chips don't all look the same.
const COOL_TILE_LETTERS = new Set(["T", "O", "I", "E", "S", "M", "W"]);

interface Props {
  page: CoachHouseholdBalanceListResponse;
  sort: CoachFamiliesSortKey;
  search: string;
  initialNeedsAttention: CashRefundNeedsAttentionEntry[];
}

type ChipFilter = "all" | "low";

type SortOption = { key: CoachFamiliesSortKey; label: string };

const SORT_OPTIONS: readonly SortOption[] = [
  { key: "activity_desc", label: "Last activity" },
  { key: "name_asc", label: "Family name" },
  { key: "balance_asc", label: "Balance" },
];

// Short label the ACTIVITY column shows under the date. Mirrors the
// mock copy exactly.
function activityLabel(entryType: BalanceEntryType | null): string | null {
  if (entryType === null) return null;
  switch (entryType) {
    case "lesson_charge":
      return "Lesson booked";
    case "card_topup":
    case "package_purchase":
    case "package_bonus":
    case "legacy_hours_import":
      return "Funds added";
    case "refund_to_balance":
      return "Lesson canceled, refunded";
    case "cash_refund":
    case "balance_writeoff":
      return "Refund issued";
    case "coach_adjustment":
      return "Balance adjusted";
    case "free_lesson":
      return "Free lesson credit";
  }
}

function formatActivityDate(iso: string): { weekday: string; date: string } {
  const date = new Date(iso);
  const weekday = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    timeZone: "America/Los_Angeles",
  }).format(date);
  const dateStr = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "America/Los_Angeles",
  }).format(date);
  return { weekday, date: dateStr };
}

function formatAttentionDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Los_Angeles",
  }).format(new Date(iso));
}

export default function CoachFamiliesContent({
  page,
  sort,
  search,
  initialNeedsAttention,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, startNavTransition] = useTransition();

  const [queryDraft, setQueryDraft] = useState(search);
  useEffect(() => {
    setQueryDraft(search);
  }, [search]);

  const [chipFilter, setChipFilter] = useState<ChipFilter>("all");
  const [needsAttention, setNeedsAttention] = useState(initialNeedsAttention);
  const [markHandledForJobId, setMarkHandledForJobId] = useState<string | null>(null);

  function handleNeedsAttentionResolved(jobId: string): void {
    setNeedsAttention((prev) => prev.filter((entry) => entry.jobId !== jobId));
    setMarkHandledForJobId(null);
  }

  function pushParams(updates: Record<string, string | null>): void {
    const next = new URLSearchParams(searchParams?.toString() ?? "");
    for (const [key, value] of Object.entries(updates)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    const query = next.toString();
    const href = query === "" ? pathname : `${pathname}?${query}`;
    startNavTransition(() => {
      router.push(href);
    });
  }

  function handleSortChange(nextSort: CoachFamiliesSortKey): void {
    pushParams({
      sort: nextSort === "activity_desc" ? null : nextSort,
      page: null,
    });
  }

  function handleSearchSubmit(): void {
    const trimmed = queryDraft.trim();
    pushParams({
      search: trimmed === "" ? null : trimmed,
      page: null,
    });
  }

  function handleClearSearch(): void {
    setQueryDraft("");
    pushParams({ search: null, page: null });
  }

  const totalPages = Math.max(1, Math.ceil(page.total / page.pageSize));
  const currentPage = Math.min(Math.max(1, page.page), totalPages);
  const remaining = Math.max(0, page.total - currentPage * page.pageSize);
  const showMoreCount = Math.min(remaining, page.pageSize);

  function showNextPage(): void {
    pushParams({
      page: currentPage + 1 === 1 ? null : String(currentPage + 1),
    });
  }

  // "Low on funds" chip trims the visible rows to the under-threshold
  // ones from this page. The count on the chip comes from the server's
  // whole-set tally so it stays honest across pagination.
  const visibleItems = useMemo(() => {
    if (chipFilter === "low") {
      return page.items.filter(
        (family) => family.balanceCents < LOW_BALANCE_THRESHOLD_CENTS,
      );
    }
    return page.items;
  }, [page.items, chipFilter]);

  const currentSortLabel =
    SORT_OPTIONS.find((option) => option.key === sort)?.label ?? "Last activity";

  return (
    <div className="flex flex-col gap-4">
      {needsAttention.length > 0 && (
        <section
          aria-label="Refunds needing attention"
          data-testid="families-needs-attention"
          className="rounded-card border border-danger bg-surface-raised p-4 flex flex-col gap-3"
        >
          <h2 className="font-heading text-lg text-danger font-bold">
            Refunds needing attention
          </h2>
          <ul className="flex flex-col divide-y divide-border">
            {needsAttention.map((entry) => (
              <li
                key={entry.jobId}
                data-testid="families-needs-attention-row"
                className="flex items-start justify-between gap-3 py-2"
              >
                <div className="min-w-0 flex-1 text-sm text-text">
                  <p className="font-semibold truncate">
                    {entry.household !== null ? (
                      <Link
                        href={`/coach/families/${entry.household.id}`}
                        prefetch={false}
                        className="text-link hover:text-link-hover"
                      >
                        {entry.household.name}
                      </Link>
                    ) : (
                      <span data-testid="families-needs-attention-deleted">
                        Deleted family
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-text-secondary tabular-nums">
                    {formatDollars(entry.amountCents)} · {entry.reason} ·{" "}
                    {formatAttentionDate(entry.createdAt)}
                  </p>
                  {entry.stripePaymentIntentId !== null && (
                    <p className="text-xs text-text-secondary mt-1">
                      Stripe payment:{" "}
                      <code
                        data-testid="families-needs-attention-pi"
                        className="font-mono text-xs rounded bg-background px-1 py-0.5 border border-border"
                      >
                        {entry.stripePaymentIntentId}
                      </code>
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setMarkHandledForJobId(entry.jobId)}
                  data-testid="families-needs-attention-mark"
                  className="min-h-[44px] px-4 rounded-full border-2 border-button-outline text-button-outline text-sm font-bold shrink-0"
                >
                  Mark as refunded
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Filter card — search + filter chips + sort */}
      <div className="rounded-card border border-border bg-surface-raised p-4 tablet:py-3 tablet:px-5">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            handleSearchSubmit();
          }}
          className="flex flex-col gap-3 tablet:flex-row tablet:items-center tablet:gap-4"
        >
          <label className="relative flex-1 min-w-0 tablet:max-w-[340px]">
            <span className="sr-only">Search families</span>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-text-secondary"
            >
              <SearchIcon />
            </span>
            <input
              type="search"
              value={queryDraft}
              onChange={(event) => setQueryDraft(event.target.value)}
              placeholder="Search family, parent or swimmer"
              data-testid="families-search-input"
              className="w-full h-[46px] pl-11 pr-20 rounded-full bg-surface-soft text-text placeholder:text-text-secondary border border-transparent focus:border-accent"
            />
            {search !== "" && (
              <button
                type="button"
                onClick={handleClearSearch}
                data-testid="families-search-clear"
                className="absolute right-3 top-1/2 -translate-y-1/2 min-h-11 px-2 text-xs font-semibold text-text-secondary hover:text-text"
              >
                Clear
              </button>
            )}
          </label>

          <div className="flex gap-2 overflow-x-auto scrollbar-none -mx-1 px-1">
            <FilterChip
              active={chipFilter === "all"}
              count={page.total}
              onClick={() => setChipFilter("all")}
              label="All"
            />
            <FilterChip
              active={chipFilter === "low"}
              count={page.lowBalanceCount}
              onClick={() => setChipFilter("low")}
              label="Low on funds"
              tone="warning"
            />
          </div>

          <label className="tablet:ml-auto flex items-center gap-2 text-sm text-text-secondary whitespace-nowrap">
            <span>Sort by</span>
            <span className="relative inline-flex items-center">
              <select
                value={sort}
                onChange={(event) =>
                  handleSortChange(event.target.value as CoachFamiliesSortKey)
                }
                data-testid="families-sort-select"
                className="min-h-11 pl-3 pr-8 rounded-full bg-transparent text-heading font-bold text-sm appearance-none cursor-pointer focus:outline-none"
                aria-label="Sort by"
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.label}
                  </option>
                ))}
              </select>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-text-secondary"
              >
                <ChevronDownIcon />
              </span>
            </span>
          </label>

          <button type="submit" className="sr-only">
            Search
          </button>
        </form>
        {/* Live announcement of the resolved sort for assistive tech. */}
        <p className="sr-only" aria-live="polite">
          Sorted by {currentSortLabel}.
        </p>
      </div>

      {/* List card */}
      <div
        className="rounded-card overflow-hidden border border-border bg-families-list-bg pt-4 pb-2 tablet:pt-6"
        data-testid="families-list"
      >
        <p className="text-xs text-text-secondary mb-3 px-4 tablet:px-6">
          {page.total} {page.total === 1 ? "family" : "families"} · Low on funds
          means less than one lesson left
        </p>

        {/* Desktop column header */}
        <div
          className="hidden tablet:grid gap-4 px-6 pb-2 text-xs font-extrabold tracking-wider uppercase text-text-secondary"
          style={{ gridTemplateColumns: "1.2fr 1.6fr 0.7fr 0.9fr 24px" }}
        >
          <span>FAMILY</span>
          <span>SWIMMERS</span>
          <span>BALANCE</span>
          <span>ACTIVITY</span>
          <span />
        </div>

        {visibleItems.length === 0 ? (
          <p className="text-sm text-text-secondary px-4 py-8 text-center">
            {chipFilter === "low"
              ? "No families match that filter on this page."
              : search === ""
                ? "No families on the roster yet."
                : "No families match that search."}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-border border-t border-border">
            {visibleItems.map((family) => (
              <FamilyRow key={family.householdId} family={family} />
            ))}
          </ul>
        )}

        {showMoreCount > 0 && (
          <div className="pt-2 border-t border-border text-center">
            <button
              type="button"
              onClick={showNextPage}
              data-testid="families-show-more"
              className="text-sm font-extrabold text-link hover:text-link-hover min-h-[44px] px-4"
            >
              Show {showMoreCount} more
            </button>
          </div>
        )}
      </div>

      {/* Low-funds callout — kept so existing assertions still hold. */}
      {page.lowBalanceCount > 0 && (
        <p
          data-testid="families-low-callout"
          className="sr-only"
          role="status"
        >
          {page.lowBalanceCount}{" "}
          {page.lowBalanceCount === 1 ? "family is" : "families are"} running low,
          less than one lesson in balance.
        </p>
      )}

      {markHandledForJobId !== null && (
        <MarkCashRefundHandledModal
          jobId={markHandledForJobId}
          onResolved={handleNeedsAttentionResolved}
          onClose={() => setMarkHandledForJobId(null)}
        />
      )}
    </div>
  );
}

// ── Family row ──────────────────────────────────────────────────────────

interface FamilyRowProps {
  family: CoachHouseholdBalanceSummary;
}

function FamilyRow({ family }: FamilyRowProps) {
  const isLow = family.balanceCents < LOW_BALANCE_THRESHOLD_CENTS;
  const activity =
    family.lastActivityAt !== null
      ? formatActivityDate(family.lastActivityAt)
      : null;
  const activityText =
    family.lastActivityAt !== null
      ? activityLabel(family.lastActivityType)
      : null;
  const extraSwimmers = family.activeSwimmerCount - family.activeSwimmers.length;

  return (
    <li>
      <Link
        href={`/coach/families/${family.householdId}`}
        prefetch={false}
        data-testid="families-row"
        className="group block min-h-11 px-4 py-3 tablet:px-6 tablet:py-4 transition-colors duration-150 hover:bg-surface-soft focus-visible:bg-surface-soft focus-visible:-outline-offset-2"
      >
        {/* Desktop grid */}
        <div
          className="hidden tablet:grid gap-4 items-center"
          style={{ gridTemplateColumns: "1.2fr 1.6fr 0.7fr 0.9fr 24px" }}
        >
          <div className="min-w-0">
            <p className="text-base font-extrabold text-heading truncate">
              {family.householdName}
            </p>
            {family.ownerFullName !== null && (
              <p className="flex items-center gap-1.5 mt-0.5 text-sm text-text-secondary truncate">
                <PersonIcon />
                <span className="truncate">{family.ownerFullName}</span>
              </p>
            )}
          </div>

          <SwimmerChips
            swimmers={family.activeSwimmers}
            extra={extraSwimmers}
          />

          <div>
            <p
              className={`text-base font-extrabold tabular-nums ${
                isLow ? "text-pending-text" : "text-heading"
              }`}
            >
              {formatDollars(family.balanceCents)}
            </p>
            {isLow && (
              <p className="text-xs font-bold text-pending-text">
                Low on funds
              </p>
            )}
          </div>

          <div className="min-w-0">
            <p className="text-[11px] font-extrabold tracking-wider uppercase text-text-secondary">
              Last activity
            </p>
            {activity !== null ? (
              <>
                <p className="text-sm font-bold text-heading mt-0.5">
                  {activity.weekday}, {activity.date}
                </p>
                {activityText !== null && (
                  <p className="text-xs text-text-secondary">{activityText}</p>
                )}
              </>
            ) : (
              <p className="text-sm text-text-secondary">No activity yet</p>
            )}
          </div>

          <span className="justify-self-end text-text-secondary group-hover:text-text group-focus-visible:text-text">
            <ChevronRightIcon />
          </span>
        </div>

        {/* Mobile layout */}
        <div className="tablet:hidden flex gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-3">
              <span className="text-base font-extrabold text-heading truncate">
                {family.householdName}
              </span>
              <span className="text-right shrink-0">
                <span
                  className={`block text-[15px] font-extrabold tabular-nums ${
                    isLow ? "text-pending-text" : "text-heading"
                  }`}
                >
                  {formatDollars(family.balanceCents)}
                </span>
                {isLow && (
                  <span className="block text-xs font-bold text-pending-text">
                    Low on funds
                  </span>
                )}
              </span>
            </div>
            {family.ownerFullName !== null && (
              <p className="mt-1 flex items-center gap-1.5 text-sm text-text truncate">
                <PersonIcon />
                <span className="truncate">{family.ownerFullName}</span>
              </p>
            )}
            {family.activeSwimmers.length > 0 && (
              <div className="mt-2">
                <SwimmerChips
                  swimmers={family.activeSwimmers}
                  extra={extraSwimmers}
                />
              </div>
            )}
            <p className="mt-1 flex items-center gap-1.5 text-sm text-text">
              <ClockIcon />
              <span className="truncate">
                {activity !== null && activityText !== null
                  ? `${activityText} · ${activity.date}`
                  : activity !== null
                    ? activity.date
                    : <span className="text-text-secondary">No activity yet</span>}
              </span>
            </p>
          </div>
          <span className="self-center text-text-secondary">
            <ChevronRightIcon />
          </span>
        </div>
      </Link>
    </li>
  );
}

// ── Swimmer chips row ───────────────────────────────────────────────────

interface SwimmerChipsProps {
  swimmers: CoachHouseholdBalanceSummary["activeSwimmers"];
  extra: number;
}

function SwimmerChips({ swimmers, extra }: SwimmerChipsProps) {
  // Keep the empty element so the desktop grid columns stay lined up.
  if (swimmers.length === 0) return <div />;
  return (
    <div
      className="grid gap-x-1.5 gap-y-1.5"
      style={{ gridTemplateColumns: "repeat(2, max-content)" }}
    >
      {swimmers.map((swimmer) => {
        const initial = swimmer.firstName.charAt(0).toUpperCase() || "?";
        const cool = COOL_TILE_LETTERS.has(initial);
        return (
          <span
            key={swimmer.id}
            className="inline-flex items-center gap-1.5 h-[30px] pl-0.5 pr-2.5 rounded-full bg-[color:color-mix(in_srgb,var(--color-accent)_12%,transparent)] whitespace-nowrap"
          >
            <span
              aria-hidden="true"
              className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-[11px] font-extrabold ${
                cool
                  ? "bg-[color:color-mix(in_srgb,var(--color-success)_22%,var(--color-surface-raised))] text-success"
                  : "bg-[color:color-mix(in_srgb,var(--color-pending)_22%,var(--color-surface-raised))] text-pending-text"
              }`}
            >
              {initial}
            </span>
            <span className="text-sm font-bold text-heading">
              {swimmer.firstName}
            </span>
          </span>
        );
      })}
      {extra > 0 && (
        <span className="inline-flex items-center justify-self-start h-[30px] px-3 rounded-full bg-[color:color-mix(in_srgb,var(--color-accent)_12%,transparent)] text-xs font-bold text-text-secondary">
          +{extra}
        </span>
      )}
    </div>
  );
}

// ── Filter chip ─────────────────────────────────────────────────────────

interface FilterChipProps {
  active: boolean;
  label: string;
  count: number;
  onClick: () => void;
  tone?: "default" | "warning";
}

function FilterChip({ active, label, count, onClick, tone = "default" }: FilterChipProps) {
  const activeClass = active
    ? "bg-ink text-background"
    : tone === "warning"
      ? "border border-pending-border text-heading"
      : "border border-border text-heading";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex-none inline-flex items-center h-11 px-4 rounded-full text-sm font-bold ${activeClass}`}
    >
      {label}
      <span className="ml-1.5 text-xs font-extrabold opacity-75">{count}</span>
    </button>
  );
}

// ── Icons ───────────────────────────────────────────────────────────────

function SearchIcon() {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </svg>
  );
}

function PersonIcon() {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-text-secondary"
    >
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function ChevronDownIcon() {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

// ── Mark-cash-refund-handled modal ─────────────────────────────────────

interface MarkCashRefundHandledModalProps {
  jobId: string;
  onResolved: (jobId: string) => void;
  onClose: () => void;
}

function MarkCashRefundHandledModal({
  jobId,
  onResolved,
  onClose,
}: MarkCashRefundHandledModalProps) {
  const [note, setNote] = useState("");
  const [submitting, startSubmitting] = useTransition();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const trimmed = note.trim();
  const canSubmit = trimmed.length > 0 && trimmed.length <= 500 && !submitting;

  function handleSubmit(): void {
    if (!canSubmit) return;
    setErrorMessage(null);
    startSubmitting(async () => {
      const result = await markCashRefundHandledAction(jobId, { note: trimmed });
      if (result.kind === "ok") {
        onResolved(jobId);
        return;
      }
      if (result.kind === "not_found") {
        setErrorMessage("This refund entry no longer exists.");
        return;
      }
      if (result.kind === "invalid_state") {
        setErrorMessage("This refund was already resolved.");
        return;
      }
      setErrorMessage(result.message);
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end tablet:items-center justify-center bg-ink/60 p-0 tablet:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="families-mark-handled-title"
      data-testid="families-mark-handled-modal"
    >
      <div className="w-full max-w-[480px] bg-surface-raised rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4">
        <h2
          id="families-mark-handled-title"
          className="font-heading text-xl text-heading"
        >
          Mark as refunded
        </h2>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-text-secondary">
            How was this refunded?
          </span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={3}
            maxLength={500}
            placeholder="e.g. refunded in Stripe on Nov 12. Don't include personal details."
            data-testid="families-mark-handled-note"
            className="px-3 py-2 rounded border border-border bg-surface-raised text-text placeholder:text-text-secondary resize-none"
          />
          <span className="text-xs text-text-secondary">
            Required. Jot down the resolution (Stripe refund id, Venmo, etc).
          </span>
        </label>
        {errorMessage !== null && (
          <p role="alert" className="text-sm text-danger">
            {errorMessage}
          </p>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="flex-1 min-h-[44px] rounded-full border border-border text-text font-semibold disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit}
            data-testid="families-mark-handled-submit"
            className="flex-1 min-h-[44px] rounded-full bg-accent text-on-accent font-bold disabled:opacity-60"
          >
            {submitting ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
