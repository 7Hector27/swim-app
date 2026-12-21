"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import type {
  BalanceHistoryEntry,
  BalanceHistoryResponse,
  BalanceResponse,
  CashOutBreakdown,
  CoachSwimmer,
  HomePoolHideBlockedBody,
  HouseholdBillingSummary,
  League,
  LessonLocation,
  NeedsManualRefundJob,
} from "@swim-app/shared";

import { BalanceHistoryRow } from "@/components/BalanceHistoryRow";
import InlineError from "@/components/InlineError";
import { formatDollars } from "@/lib/formatDollars";
import {
  approveParentHomePoolAction,
  createCoachFamilyHomePoolAction,
  executeCashOutAction,
  fetchCashOutPreviewAction,
  fetchMoreFamilyHistoryAction,
  hideCoachFamilyHomePoolAction,
  markCashRefundHandledAction,
  patchCoachFamilyHomePoolAction,
  refreshFamilyBalanceAction,
  rejectParentHomePoolAction,
  submitCoachAdjustmentAction,
  unhideCoachFamilyHomePoolAction,
} from "./actions";
import BillingSettingsCard from "./BillingSettingsCard";
import HomePoolDialog from "./HomePoolDialog";
import HomePoolHideBlockedDialog from "./HomePoolHideBlockedDialog";
import LegacyHoursDialog from "./LegacyHoursDialog";

const LOW_BALANCE_THRESHOLD_CENTS = 6_000;

interface Props {
  householdId: string;
  householdName: string;
  memberFullNames: string[];
  activeSwimmerCount: number;
  // Discriminated so a roster outage can render its own InlineError with
  // retry — the card never falls back to "No swimmers yet" on failure.
  swimmers: { ok: true; data: CoachSwimmer[] } | { ok: false };
  initialBalance: BalanceResponse;
  initialHistory: BalanceHistoryResponse;
  // ADR 036 Phase 8 Part B: pre-fetched needs-manual-handling cash-
  // refund jobs for this family. Non-empty renders the "Refund needed
  // manually" banner above the balance card. Each entry has its own
  // Mark-as-refunded action.
  initialNeedsManualJobs: NeedsManualRefundJob[];
  // ADR 040: home pools for this family (active + hidden). The server
  // page fetches these alongside the summary. Failure renders a retry
  // instead of crashing the whole page. Optional for pre-ADR-040 test
  // fixtures that don't need the section (defaults to an empty ok list).
  initialHomePools?: { ok: true; data: LessonLocation[] } | { ok: false };
  // ADR 043: billing settings (per-family toggles + derived effective
  // group). Optional for pre-ADR-043 test fixtures; when absent the
  // Billing settings card + legacy-hours action are hidden.
  initialBilling?: { ok: true; data: HouseholdBillingSummary } | { ok: false };
}

const LEAGUE_LABELS: Record<League, string> = {
  club: "Club",
  summer_league: "Summer League",
};

function swimmerClubLabel(clubs: CoachSwimmer["clubs"]): string {
  return clubs
    .map((club) => club.clubName ?? club.otherClubName)
    .filter((name): name is string => name !== null)
    .join(", ");
}

function formatLastLessonDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(iso));
}

function formatNeedsManualDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Los_Angeles",
  }).format(new Date(iso));
}

export default function CoachFamilyDetailContent(props: Props) {
  const [balance, setBalance] = useState(props.initialBalance);
  const [entries, setEntries] = useState<BalanceHistoryEntry[]>(
    props.initialHistory.entries,
  );
  const [nextCursor, setNextCursor] = useState<string | null>(
    props.initialHistory.nextCursor,
  );
  const [loadingMore, startLoadingMore] = useTransition();
  const [pageError, setPageError] = useState<string | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [needsManualJobs, setNeedsManualJobs] = useState<NeedsManualRefundJob[]>(
    props.initialNeedsManualJobs,
  );
  const [cashOutOpen, setCashOutOpen] = useState(false);
  const [markHandledForJobId, setMarkHandledForJobId] = useState<string | null>(null);
  const [legacyHoursOpen, setLegacyHoursOpen] = useState(false);
  const billing =
    props.initialBilling?.ok === true ? props.initialBilling.data : null;

  // Home pools (ADR 040) — client-managed list. We hot-swap rows on
  // create/patch/hide so the page doesn't need a server refresh.
  const homePoolsInitial = props.initialHomePools;
  const homePoolsOk = homePoolsInitial === undefined
    ? { ok: true as const, data: [] as LessonLocation[] }
    : homePoolsInitial;
  const [homePools, setHomePools] = useState<LessonLocation[]>(
    homePoolsOk.ok ? homePoolsOk.data : [],
  );
  const homePoolsFailed = !homePoolsOk.ok;
  const [showHiddenPools, setShowHiddenPools] = useState(false);
  const [homePoolDialog, setHomePoolDialog] = useState<
    { mode: "create" } | { mode: "edit"; pool: LessonLocation } | null
  >(null);
  const [homePoolSubmitting, setHomePoolSubmitting] = useState(false);
  const [homePoolDialogError, setHomePoolDialogError] = useState<string | null>(null);
  const [hideBlocked, setHideBlocked] = useState<
    { poolName: string; blocked: HomePoolHideBlockedBody } | null
  >(null);
  const [homePoolError, setHomePoolError] = useState<string | null>(null);
  const [decisionDialog, setDecisionDialog] = useState<
    | {
        mode: "approve" | "reject";
        pool: LessonLocation;
        reason: string;
        submitting: boolean;
        errorMessage: string | null;
      }
    | null
  >(null);

  const activeHomePools = homePools.filter((pool) => pool.isActive);
  const hiddenHomePools = homePools.filter((pool) => !pool.isActive);
  const currentDefault = activeHomePools.find((pool) => pool.isDefaultHomePool) ?? null;

  function closeHomePoolDialog() {
    setHomePoolDialog(null);
    setHomePoolDialogError(null);
  }

  async function handleHomePoolSubmit(values: {
    name: string;
    address: string;
    city: string;
    state: string;
    zip: string;
    isDefault: boolean;
  }) {
    if (!homePoolDialog) return;
    setHomePoolSubmitting(true);
    setHomePoolDialogError(null);
    try {
      if (homePoolDialog.mode === "create") {
        const result = await createCoachFamilyHomePoolAction(props.householdId, values);
        if (result.kind !== "ok") {
          setHomePoolDialogError(result.message);
          return;
        }
        setHomePools((prev) => {
          // Flipping a new row's default off on every other pool, since the
          // server already flipped them on its side.
          const nextDefault = result.data.isDefaultHomePool;
          const cleared = nextDefault
            ? prev.map((pool) => ({ ...pool, isDefaultHomePool: false }))
            : prev;
          return [...cleared, result.data];
        });
        closeHomePoolDialog();
      } else {
        const result = await patchCoachFamilyHomePoolAction(
          props.householdId,
          homePoolDialog.pool.id,
          values,
        );
        if (result.kind !== "ok") {
          setHomePoolDialogError(result.message);
          return;
        }
        setHomePools((prev) => {
          const nextDefault = result.data.isDefaultHomePool;
          return prev.map((pool) => {
            if (pool.id === result.data.id) return result.data;
            if (nextDefault) return { ...pool, isDefaultHomePool: false };
            return pool;
          });
        });
        closeHomePoolDialog();
      }
    } finally {
      setHomePoolSubmitting(false);
    }
  }

  async function handleHidePool(pool: LessonLocation) {
    setHomePoolError(null);
    const result = await hideCoachFamilyHomePoolAction(props.householdId, pool.id);
    if (result.kind === "ok") {
      setHomePools((prev) =>
        prev.map((row) =>
          row.id === pool.id
            ? { ...row, isActive: false, isDefaultHomePool: false }
            : row,
        ),
      );
      return;
    }
    if (result.kind === "blocked") {
      setHideBlocked({ poolName: pool.name, blocked: result.blocked });
      return;
    }
    setHomePoolError(result.message);
  }

  function openDecision(mode: "approve" | "reject", pool: LessonLocation) {
    setDecisionDialog({
      mode,
      pool,
      reason: "",
      submitting: false,
      errorMessage: null,
    });
  }

  function closeDecision() {
    if (decisionDialog?.submitting) return;
    setDecisionDialog(null);
  }

  async function submitDecision() {
    if (!decisionDialog) return;
    const { mode, pool, reason } = decisionDialog;
    const trimmed = reason.trim();
    if (mode === "reject" && trimmed.length === 0) {
      setDecisionDialog({
        ...decisionDialog,
        errorMessage: "A reason is required.",
      });
      return;
    }
    setDecisionDialog({
      ...decisionDialog,
      submitting: true,
      errorMessage: null,
    });
    const result =
      mode === "approve"
        ? await approveParentHomePoolAction(
            props.householdId,
            pool.id,
            trimmed.length > 0 ? { reason: trimmed } : {},
          )
        : await rejectParentHomePoolAction(props.householdId, pool.id, {
            reason: trimmed,
          });
    if (result.kind !== "ok") {
      setDecisionDialog({
        ...decisionDialog,
        submitting: false,
        errorMessage: result.message,
      });
      return;
    }
    setHomePools((prev) =>
      prev.map((row) => (row.id === result.data.id ? result.data : row)),
    );
    setDecisionDialog(null);
  }

  async function handleUnhidePool(pool: LessonLocation) {
    setHomePoolError(null);
    const result = await unhideCoachFamilyHomePoolAction(
      props.householdId,
      pool.id,
    );
    if (result.kind !== "ok") {
      setHomePoolError(result.message);
      return;
    }
    setHomePools((prev) => prev.map((row) => (row.id === pool.id ? result.data : row)));
  }

  function handleNeedsManualResolved(jobId: string): void {
    setNeedsManualJobs((prev) => prev.filter((job) => job.id !== jobId));
    setMarkHandledForJobId(null);
  }

  async function handleCashOutCompleted(): Promise<void> {
    setCashOutOpen(false);
    const refreshed = await refreshFamilyBalanceAction(props.householdId);
    if (refreshed.ok) setBalance(refreshed.data);
    const historyReload = await fetchMoreFamilyHistoryAction(props.householdId, "");
    if (historyReload.ok) {
      setEntries(historyReload.data.entries);
      setNextCursor(historyReload.data.nextCursor);
    }
  }

  function handleLoadMore() {
    if (nextCursor === null || loadingMore) return;
    startLoadingMore(async () => {
      const result = await fetchMoreFamilyHistoryAction(
        props.householdId,
        nextCursor,
      );
      if (!result.ok) {
        setPageError(result.message);
        return;
      }
      setEntries((prev) => [...prev, ...result.data.entries]);
      setNextCursor(result.data.nextCursor);
    });
  }

  async function handleAdjustmentCommitted(nextBalanceCents: number) {
    setAdjustOpen(false);
    // Refresh both the headline balance and the history so the new row
    // shows up without a page reload.
    setBalance((prev) => ({ ...prev, balanceCents: nextBalanceCents }));
    const refreshed = await refreshFamilyBalanceAction(props.householdId);
    if (refreshed.ok) {
      setBalance(refreshed.data);
    }
    // Also reload the first page of history to pick up the new row.
    const historyReload = await fetchMoreFamilyHistoryAction(
      props.householdId,
      "",
    );
    if (historyReload.ok) {
      setEntries(historyReload.data.entries);
      setNextCursor(historyReload.data.nextCursor);
    }
  }

  const isLow = balance.balanceCents < LOW_BALANCE_THRESHOLD_CENTS;

  return (
    <div className="mx-auto max-w-content flex flex-col gap-5">
      <div className="flex items-center gap-2 text-sm text-text-secondary">
        <Link href="/coach/families" className="text-link hover:text-link-hover">
          ← Families
        </Link>
      </div>

      <header className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl tablet:text-4xl text-heading">
          {props.householdName}
        </h1>
        <p className="text-sm text-text-secondary">
          {props.memberFullNames.length > 0
            ? props.memberFullNames.join(", ")
            : "No members yet"}
          {props.activeSwimmerCount > 0 && (
            <>
              {" · "}
              {props.activeSwimmerCount} swimmer
              {props.activeSwimmerCount === 1 ? "" : "s"}
            </>
          )}
        </p>
      </header>

      {needsManualJobs.length > 0 && (
        <section
          aria-label="Refunds needing manual handling"
          data-testid="family-needs-manual-banner"
          className="rounded-card border border-danger bg-surface-soft p-4 flex flex-col gap-3"
        >
          <p className="text-sm font-heading text-danger font-bold">
            Refund needed manually
          </p>
          <ul className="flex flex-col divide-y divide-border">
            {needsManualJobs.map((job) => (
              <li
                key={job.id}
                data-testid="family-needs-manual-entry"
                className="flex items-center justify-between gap-3 py-2"
              >
                <div className="min-w-0 flex-1 text-sm text-text">
                  <p
                    className="font-semibold"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {formatDollars(job.amountCents)}
                  </p>
                  <p className="text-xs text-text-secondary">
                    {job.reason} · {formatNeedsManualDate(job.createdAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMarkHandledForJobId(job.id)}
                  data-testid="family-needs-manual-mark"
                  className="min-h-[44px] px-4 rounded-full border-2 border-button-outline text-button-outline text-sm font-bold"
                >
                  Mark as refunded
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section
        aria-label="Family balance"
        data-testid="family-balance-card"
        className="rounded-card border border-border bg-background p-5 flex items-start justify-between gap-4 flex-wrap"
      >
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">
            Current balance
          </p>
          <p
            className="font-heading text-3xl text-heading mt-1"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {formatDollars(balance.balanceCents)}
          </p>
          {isLow && (
            <p className="text-sm text-danger font-semibold mt-1">Running low</p>
          )}
          <p className="text-xs text-text-secondary mt-1">
            ≈ {balance.approximatePrivateHours}{" "}
            {balance.approximatePrivateHours === 1 ? "hour" : "hours"} of
            private lessons.
          </p>
        </div>
        <div className="flex flex-col gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAdjustOpen(true)}
            data-testid="adjust-balance-open"
            className="min-h-[44px] px-4 rounded-full border-2 border-button-outline text-button-outline text-sm font-bold"
          >
            Adjust balance
          </button>
          <button
            type="button"
            onClick={() => setLegacyHoursOpen(true)}
            data-testid="legacy-hours-open"
            className="min-h-[44px] px-4 rounded-full border-2 border-button-outline text-button-outline text-sm font-bold"
          >
            Add old-package hours
          </button>
          {balance.balanceCents > 0 && (
            <button
              type="button"
              onClick={() => setCashOutOpen(true)}
              data-testid="refund-leftover-open"
              className="min-h-[44px] px-4 rounded-full border-2 border-button-outline text-button-outline text-sm font-bold"
            >
              Refund leftover balance
            </button>
          )}
        </div>
      </section>

      {billing ? (
        <BillingSettingsCard
          householdId={props.householdId}
          initial={billing}
        />
      ) : props.initialBilling?.ok === false ? (
        <InlineError
          message="Couldn't load billing settings."
          reloadOnRetry
        />
      ) : null}

      <LegacyHoursDialog
        open={legacyHoursOpen}
        householdId={props.householdId}
        onClose={() => setLegacyHoursOpen(false)}
        onSuccess={async (newBalanceCents) => {
          setLegacyHoursOpen(false);
          setBalance((prev) => ({ ...prev, balanceCents: newBalanceCents }));
          const refreshed = await refreshFamilyBalanceAction(props.householdId);
          if (refreshed.ok) setBalance(refreshed.data);
          const historyReload = await fetchMoreFamilyHistoryAction(
            props.householdId,
            "",
          );
          if (historyReload.ok) {
            setEntries(historyReload.data.entries);
            setNextCursor(historyReload.data.nextCursor);
          }
        }}
      />

      <section
        aria-label="Swimmers"
        data-testid="family-swimmers-card"
        className="rounded-card border border-border bg-background overflow-hidden"
      >
        <header className="px-4 py-3 border-b border-border">
          <p className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">
            Swimmers
          </p>
        </header>
        {!props.swimmers.ok ? (
          <div className="p-4" data-testid="family-swimmers-error">
            <InlineError message="Couldn't load swimmers." reloadOnRetry />
          </div>
        ) : props.swimmers.data.length === 0 ? (
          <p className="px-4 py-6 text-sm text-text-secondary text-center">
            No swimmers yet.
          </p>
        ) : (
          <ul className="divide-y divide-border" data-testid="family-swimmers-list">
            {props.swimmers.data.map((swimmer) => {
              const clubLabel = swimmerClubLabel(swimmer.clubs);
              const leagueLabel = swimmer.currentLeagues
                .map((league) => LEAGUE_LABELS[league])
                .join(", ");
              const metaParts = [clubLabel, leagueLabel].filter(
                (part) => part.length > 0,
              );
              return (
                <li key={swimmer.id}>
                  <Link
                    href={`/coach/swimmers/${swimmer.id}`}
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-soft transition-colors duration-100"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-text truncate">
                        {swimmer.firstName} {swimmer.lastName}
                        <span className="ml-2 text-text-secondary font-normal tabular-nums">
                          {swimmer.age}
                        </span>
                      </p>
                      {metaParts.length > 0 && (
                        <p className="text-xs text-text-secondary truncate">
                          {metaParts.join(" · ")}
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">
                        Last lesson
                      </p>
                      <p className="text-sm text-text tabular-nums">
                        {swimmer.lastLesson
                          ? formatLastLessonDate(swimmer.lastLesson.startsAt)
                          : "No lessons yet"}
                      </p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section
        aria-label="Home pools"
        data-testid="family-home-pools-card"
        className="rounded-card border border-border bg-background overflow-hidden"
      >
        <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border">
          <p className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">
            Home pools
          </p>
          <button
            type="button"
            onClick={() => setHomePoolDialog({ mode: "create" })}
            data-testid="family-home-pools-add"
            disabled={homePoolsFailed}
            className="min-h-[36px] px-3 rounded-full border-2 border-button-outline text-button-outline text-xs font-bold"
          >
            Add pool
          </button>
        </header>
        {homePoolsFailed ? (
          <div className="p-4">
            <InlineError message="Couldn't load home pools." reloadOnRetry />
          </div>
        ) : activeHomePools.length === 0 && hiddenHomePools.length === 0 ? (
          <p className="px-4 py-6 text-sm text-text-secondary text-center">
            No home pools yet. Add one so booking + Jason's calendar carry
            the address.
          </p>
        ) : (
          <ul className="divide-y divide-border" data-testid="family-home-pools-list">
            {activeHomePools.map((pool) => (
              <li
                key={pool.id}
                className="flex flex-col gap-2 px-4 py-3"
                data-testid="family-home-pool-row"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-text truncate flex items-center gap-2 flex-wrap">
                      {pool.name}
                      {pool.isDefaultHomePool && (
                        <span className="text-[10px] font-bold uppercase tracking-wider rounded-full border border-accent px-2 py-0.5 text-accent">
                          Default
                        </span>
                      )}
                      {pool.approvalStatus === "pending" && (
                        <span
                          className="text-[10px] font-bold uppercase tracking-wider rounded-full border border-accent px-2 py-0.5 text-accent"
                          data-testid="family-home-pool-pending-chip"
                        >
                          Pending your approval
                        </span>
                      )}
                      {pool.approvalStatus === "rejected" && (
                        <span className="text-[10px] font-bold uppercase tracking-wider rounded-full border border-danger px-2 py-0.5 text-danger">
                          Rejected
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-text-secondary truncate">
                      {pool.address}, {pool.city}, {pool.state} {pool.zip}
                    </p>
                    {pool.approvalStatus === "rejected" &&
                      pool.approvalReason !== null && (
                        <p className="text-xs text-text-secondary mt-1">
                          Reason: {pool.approvalReason}
                        </p>
                      )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                    {pool.approvalStatus === "pending" && (
                      <>
                        <button
                          type="button"
                          onClick={() => openDecision("approve", pool)}
                          data-testid="family-home-pool-approve"
                          className="min-h-[36px] px-3 rounded-full bg-accent text-on-accent text-xs font-bold"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => openDecision("reject", pool)}
                          data-testid="family-home-pool-reject"
                          className="min-h-[36px] px-3 rounded-full border border-danger text-danger text-xs font-bold"
                        >
                          Reject
                        </button>
                      </>
                    )}
                    {pool.approvalStatus === "rejected" && (
                      <button
                        type="button"
                        onClick={() => openDecision("approve", pool)}
                        className="min-h-[36px] px-3 rounded-full border border-border text-text-secondary text-xs font-bold"
                      >
                        Approve
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setHomePoolDialog({ mode: "edit", pool })}
                      data-testid="family-home-pools-edit"
                      className="min-h-[36px] px-3 rounded-full border border-border text-text-secondary text-xs font-bold"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleHidePool(pool)}
                      data-testid="family-home-pools-hide"
                      className="min-h-[36px] px-3 rounded-full border border-border text-text-secondary text-xs font-bold"
                    >
                      Hide
                    </button>
                  </div>
                </div>
              </li>
            ))}
            {hiddenHomePools.length > 0 && (
              <li className="px-4 py-3">
                <button
                  type="button"
                  onClick={() => setShowHiddenPools((prev) => !prev)}
                  className="text-xs font-bold uppercase tracking-wider text-text-secondary hover:text-text"
                >
                  {showHiddenPools ? "Hide" : "Show"} hidden ({hiddenHomePools.length})
                </button>
                {showHiddenPools && (
                  <ul className="mt-3 flex flex-col divide-y divide-border border-t border-border">
                    {hiddenHomePools.map((pool) => (
                      <li
                        key={pool.id}
                        className="flex items-center justify-between gap-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm text-text-secondary truncate">
                            {pool.name}
                          </p>
                          <p className="text-xs text-text-secondary truncate">
                            {pool.city}, {pool.state}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleUnhidePool(pool)}
                          className="min-h-[36px] px-3 rounded-full border border-border text-text-secondary text-xs font-bold"
                        >
                          Unhide
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )}
          </ul>
        )}
        {homePoolError !== null && (
          <p role="alert" className="px-4 py-2 text-sm text-danger">
            {homePoolError}
          </p>
        )}
      </section>

      {pageError !== null && (
        <p role="alert" className="text-sm text-danger">
          {pageError}
        </p>
      )}

      <section
        aria-label="History"
        className="rounded-card border border-border bg-background overflow-hidden"
      >
        <header className="px-4 py-3 border-b border-border">
          <p className="text-[11px] font-bold uppercase tracking-wider text-text-secondary">
            History
          </p>
        </header>
        {entries.length === 0 ? (
          <p className="px-4 py-6 text-sm text-text-secondary text-center">
            No ledger activity yet.
          </p>
        ) : (
          <ul className="divide-y divide-border" data-testid="family-history-list">
            {entries.map((entry) => (
              <BalanceHistoryRow
                key={entry.id}
                entry={entry}
                hrefForLessonId={(id) => `/coach/lessons/${id}`}
              />
            ))}
          </ul>
        )}
        {nextCursor !== null && (
          <button
            type="button"
            onClick={handleLoadMore}
            disabled={loadingMore}
            data-testid="family-history-more"
            className="w-full min-h-[44px] text-sm font-semibold text-link border-t border-border hover:bg-surface-soft disabled:opacity-60"
          >
            {loadingMore ? "Loading…" : "Load more"}
          </button>
        )}
      </section>

      {adjustOpen && (
        <AdjustBalanceModal
          householdId={props.householdId}
          balanceCents={balance.balanceCents}
          onCommitted={handleAdjustmentCommitted}
          onClose={() => setAdjustOpen(false)}
        />
      )}

      {cashOutOpen && (
        <CashOutModal
          householdId={props.householdId}
          onDone={handleCashOutCompleted}
          onClose={() => setCashOutOpen(false)}
        />
      )}

      {markHandledForJobId !== null && (
        <MarkCashRefundHandledModal
          jobId={markHandledForJobId}
          onResolved={handleNeedsManualResolved}
          onClose={() => setMarkHandledForJobId(null)}
        />
      )}

      <HomePoolDialog
        open={homePoolDialog !== null}
        mode={homePoolDialog?.mode ?? "create"}
        initial={homePoolDialog?.mode === "edit" ? homePoolDialog.pool : null}
        anotherDefaultExists={
          currentDefault !== null &&
          (homePoolDialog?.mode !== "edit" || homePoolDialog.pool.id !== currentDefault.id)
        }
        submitting={homePoolSubmitting}
        errorMessage={homePoolDialogError}
        onSubmit={handleHomePoolSubmit}
        onClose={closeHomePoolDialog}
      />

      <HomePoolHideBlockedDialog
        open={hideBlocked !== null}
        poolName={hideBlocked?.poolName ?? ""}
        blocked={hideBlocked?.blocked ?? null}
        onClose={() => setHideBlocked(null)}
      />

      {decisionDialog && (
        <DecisionDialog
          mode={decisionDialog.mode}
          poolName={decisionDialog.pool.name}
          reason={decisionDialog.reason}
          submitting={decisionDialog.submitting}
          errorMessage={decisionDialog.errorMessage}
          onReasonChange={(reason) =>
            setDecisionDialog((prev) =>
              prev === null ? prev : { ...prev, reason, errorMessage: null },
            )
          }
          onConfirm={submitDecision}
          onClose={closeDecision}
        />
      )}
    </div>
  );
}

interface DecisionDialogProps {
  mode: "approve" | "reject";
  poolName: string;
  reason: string;
  submitting: boolean;
  errorMessage: string | null;
  onReasonChange: (reason: string) => void;
  onConfirm: () => void;
  onClose: () => void;
}

function DecisionDialog({
  mode,
  poolName,
  reason,
  submitting,
  errorMessage,
  onReasonChange,
  onConfirm,
  onClose,
}: DecisionDialogProps) {
  const isApprove = mode === "approve";
  return (
    <div
      className="fixed inset-0 z-50 flex items-end tablet:items-center justify-center bg-ink/60 p-0 tablet:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pool-decision-title"
      data-testid="family-home-pool-decision-modal"
    >
      <div className="w-full max-w-[480px] bg-background rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4">
        <h2
          id="pool-decision-title"
          className="font-heading text-xl text-heading"
        >
          {isApprove ? "Approve home pool" : "Reject home pool"}
        </h2>
        <p className="text-sm text-text-secondary">
          {isApprove
            ? `Approving ${poolName} will make it bookable right away. The family will be notified.`
            : `Rejecting ${poolName} will hide it from booking. The family will see your reason.`}
        </p>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-text-secondary">
            {isApprove ? "Note (optional)" : "Reason (required)"}
          </span>
          <textarea
            value={reason}
            onChange={(event) => onReasonChange(event.target.value)}
            rows={3}
            maxLength={500}
            data-testid="family-home-pool-decision-reason"
            placeholder={
              isApprove
                ? "Jotted down for your own records."
                : "Shown to the family verbatim."
            }
            className="px-3 py-2 rounded border border-border bg-background text-text placeholder:text-text-secondary resize-none"
          />
        </label>
        {errorMessage !== null && (
          <p role="alert" className="text-sm text-danger">
            {errorMessage}
          </p>
        )}
        <div className="flex gap-2 justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="min-h-[44px] px-4 rounded-full border border-border text-text font-semibold disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={submitting}
            data-testid="family-home-pool-decision-confirm"
            className={`min-h-[44px] px-4 rounded-full font-bold disabled:opacity-60 ${
              isApprove
                ? "bg-accent text-on-accent"
                : "border border-danger text-danger"
            }`}
          >
            {submitting ? "Saving…" : isApprove ? "Approve" : "Reject"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Adjust-balance modal ──────────────────────────────────────────────────

interface AdjustBalanceModalProps {
  householdId: string;
  balanceCents: number;
  onCommitted: (nextBalanceCents: number) => void;
  onClose: () => void;
}

function AdjustBalanceModal({
  householdId,
  balanceCents,
  onCommitted,
  onClose,
}: AdjustBalanceModalProps) {
  type Step = "form" | "confirm";
  const [step, setStep] = useState<Step>("form");
  const [direction, setDirection] = useState<"credit" | "debit">("credit");
  const [amountDollars, setAmountDollars] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, startSubmitting] = useTransition();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [shortfall, setShortfall] = useState<{
    balanceCents: number;
    shortfallCents: number;
  } | null>(null);

  const amountCents = (() => {
    const normalized = amountDollars.trim();
    if (normalized === "") return null;
    const cents = Math.round(parseFloat(normalized) * 100);
    if (!Number.isFinite(cents) || cents <= 0) return null;
    return direction === "credit" ? cents : -cents;
  })();

  const canContinue =
    amountCents !== null &&
    amountCents !== 0 &&
    reason.trim().length > 0 &&
    !submitting;

  function handleContinue() {
    if (!canContinue) return;
    setErrorMessage(null);
    setShortfall(null);
    setStep("confirm");
  }

  function handleBack() {
    setStep("form");
    setErrorMessage(null);
  }

  function handleSubmit() {
    if (!canContinue || amountCents === null) return;
    setErrorMessage(null);
    setShortfall(null);
    startSubmitting(async () => {
      const result = await submitCoachAdjustmentAction(householdId, {
        amountCents,
        reason: reason.trim(),
      });
      if (result.kind === "ok") {
        onCommitted(result.data.balanceCents);
        return;
      }
      if (result.kind === "insufficient_balance") {
        setShortfall({
          balanceCents: result.balanceCents,
          shortfallCents: result.shortfallCents,
        });
        setStep("form");
        return;
      }
      setErrorMessage(result.message);
      setStep("form");
    });
  }

  const nextBalanceCents =
    amountCents !== null ? balanceCents + amountCents : balanceCents;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end tablet:items-center justify-center bg-ink/60 p-0 tablet:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adjust-balance-title"
      data-testid="adjust-balance-modal"
    >
      <div className="w-full max-w-[480px] bg-background rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4">
        <h2
          id="adjust-balance-title"
          className="font-heading text-xl text-heading"
        >
          {step === "form" ? "Adjust balance" : "Confirm adjustment"}
        </h2>

        {step === "form" ? (
          <>
            <div
              role="radiogroup"
              aria-label="Direction"
              className="flex rounded-full border border-border overflow-hidden"
            >
              <button
                type="button"
                role="radio"
                aria-checked={direction === "credit"}
                onClick={() => setDirection("credit")}
                data-testid="adjust-direction-credit"
                className={`flex-1 min-h-[44px] text-sm font-semibold ${
                  direction === "credit"
                    ? "bg-heading text-background"
                    : "text-text"
                }`}
              >
                Credit (+)
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={direction === "debit"}
                onClick={() => setDirection("debit")}
                data-testid="adjust-direction-debit"
                className={`flex-1 min-h-[44px] text-sm font-semibold border-l border-border ${
                  direction === "debit"
                    ? "bg-heading text-background"
                    : "text-text"
                }`}
              >
                Debit (−)
              </button>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-text-secondary">
                Amount (US dollars)
              </span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={amountDollars}
                onChange={(event) => setAmountDollars(event.target.value)}
                placeholder="0.00"
                data-testid="adjust-amount"
                className="min-h-[44px] px-3 rounded border border-border bg-background text-text"
                style={{ fontVariantNumeric: "tabular-nums" }}
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-text-secondary">
                Reason
              </span>
              <textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                maxLength={500}
                data-testid="adjust-reason"
                className="px-3 py-2 rounded border border-border bg-background text-text resize-none"
              />
              <span
                className="text-xs text-text-secondary"
                data-testid="adjust-reason-hint"
              >
                The family will see this reason.
              </span>
            </label>

            {shortfall !== null && (
              <p
                role="alert"
                data-testid="adjust-shortfall"
                className="text-sm text-danger"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                A debit of {formatDollars(-(amountCents ?? 0))} would drop
                balance below zero (current: {formatDollars(shortfall.balanceCents)}).
              </p>
            )}
            {errorMessage !== null && (
              <p role="alert" className="text-sm text-danger">
                {errorMessage}
              </p>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[44px] rounded-full border border-border text-text font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleContinue}
                disabled={!canContinue}
                data-testid="adjust-continue"
                className="flex-1 min-h-[44px] rounded-full bg-accent text-on-accent font-bold disabled:opacity-60"
              >
                Continue
              </button>
            </div>
          </>
        ) : (
          <>
            <div
              className="rounded border border-border bg-surface-soft p-3 text-sm text-text flex flex-col gap-1"
              style={{ fontVariantNumeric: "tabular-nums" }}
              data-testid="adjust-confirm-summary"
            >
              <p>
                Current balance:{" "}
                <span className="font-semibold">{formatDollars(balanceCents)}</span>
              </p>
              <p>
                {direction === "credit" ? "Credit" : "Debit"}:{" "}
                <span className="font-semibold">
                  {formatDollars(Math.abs(amountCents ?? 0))}
                </span>
              </p>
              <p>
                New balance:{" "}
                <span className="font-semibold">
                  {formatDollars(nextBalanceCents)}
                </span>
              </p>
              <p className="text-xs text-text-secondary mt-1">
                Reason: {reason.trim()}
              </p>
            </div>
            {errorMessage !== null && (
              <p role="alert" className="text-sm text-danger">
                {errorMessage}
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleBack}
                disabled={submitting}
                className="flex-1 min-h-[44px] rounded-full border border-border text-text font-semibold disabled:opacity-60"
              >
                Back
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting}
                data-testid="adjust-confirm"
                className="flex-1 min-h-[44px] rounded-full bg-accent text-on-accent font-bold disabled:opacity-60"
              >
                {submitting ? "Saving…" : "Save adjustment"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ── Refund leftover balance modal (ADR 036 Phase 8 Part B) ──────────────

interface CashOutModalProps {
  householdId: string;
  onDone: () => void | Promise<void>;
  onClose: () => void;
}

function CashOutModal({ householdId, onDone, onClose }: CashOutModalProps) {
  type Step = "loading" | "breakdown" | "working" | "done" | "error";
  const [step, setStep] = useState<Step>("loading");
  const [preview, setPreview] = useState<CashOutBreakdown | null>(null);
  const [result, setResult] = useState<{ refundableCents: number; needsManualHandlingCents: number } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // One-shot preview fetch on open. Scoped to `householdId` — the
  // modal unmounts/re-mounts per open so one fetch per lifetime is
  // what we want.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const response = await fetchCashOutPreviewAction(householdId);
      if (cancelled) return;
      if (!response.ok) {
        setErrorMessage(response.message);
        setStep("error");
        return;
      }
      setPreview(response.data);
      setStep("breakdown");
    })();
    return () => {
      cancelled = true;
    };
  }, [householdId]);

  async function handleConfirm(): Promise<void> {
    setStep("working");
    setErrorMessage(null);
    const response = await executeCashOutAction(householdId);
    if (!response.ok) {
      setErrorMessage(response.message);
      setStep("error");
      return;
    }
    setResult({
      refundableCents: response.data.breakdown.refundableCents,
      needsManualHandlingCents: response.data.needsManualHandlingCents,
    });
    setStep("done");
  }

  function handleClose(): void {
    void (async () => {
      if (step === "done") {
        await onDone();
        return;
      }
      onClose();
    })();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end tablet:items-center justify-center bg-ink/60 p-0 tablet:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cash-out-title"
      data-testid="cash-out-modal"
    >
      <div className="w-full max-w-[480px] bg-background rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4">
        <h2 id="cash-out-title" className="font-heading text-xl text-heading">
          {step === "done" ? "Refund on the way" : "Refund leftover balance"}
        </h2>

        {step === "loading" && (
          <p className="text-sm text-text-secondary">Loading preview…</p>
        )}

        {step === "error" && (
          <>
            <p role="alert" className="text-sm text-danger">
              {errorMessage ?? "Something went wrong."}
            </p>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-full border border-border text-text font-semibold"
              >
                Close
              </button>
            </div>
          </>
        )}

        {step === "breakdown" && preview !== null && (
          <>
            <dl
              data-testid="cash-out-breakdown"
              className="rounded border border-border bg-surface-soft p-3 text-sm text-text flex flex-col gap-1"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              <div className="flex justify-between">
                <dt className="text-text-secondary">Paid</dt>
                <dd>{formatDollars(preview.totalCardPaidCents)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-text-secondary">Used on lessons</dt>
                <dd>{formatDollars(preview.netLessonSpendingCents)}</dd>
              </div>
              {preview.totalCashRefundedCents > 0 && (
                <div className="flex justify-between">
                  <dt className="text-text-secondary">Previously refunded</dt>
                  <dd>{formatDollars(preview.totalCashRefundedCents)}</dd>
                </div>
              )}
              <div className="border-t border-border my-1" aria-hidden="true" />
              <div className="flex justify-between font-semibold">
                <dt>Refunded to card</dt>
                <dd data-testid="cash-out-refundable">
                  {formatDollars(preview.refundableCents)}
                </dd>
              </div>
              {preview.writeOffCents > 0 && (
                <div className="flex justify-between">
                  <dt className="text-text-secondary">
                    Written off (bonus &amp; gifts)
                  </dt>
                  <dd data-testid="cash-out-writeoff">
                    {formatDollars(preview.writeOffCents)}
                  </dd>
                </div>
              )}
            </dl>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[44px] rounded-full border border-border text-text font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                data-testid="cash-out-confirm"
                disabled={preview.refundableCents === 0 && preview.writeOffCents === 0}
                className="flex-1 min-h-[44px] rounded-full bg-accent text-on-accent font-bold disabled:opacity-60"
              >
                Confirm refund
              </button>
            </div>
          </>
        )}

        {step === "working" && (
          <p className="text-sm text-text-secondary">Refunding…</p>
        )}

        {step === "done" && result !== null && (
          <>
            <p className="text-sm text-text" data-testid="cash-out-done">
              Done.{" "}
              <span
                className="font-semibold"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {formatDollars(result.refundableCents)}
              </span>{" "}
              on the way to the card.
            </p>
            {result.needsManualHandlingCents > 0 && (
              <p className="text-xs text-text-secondary">
                {formatDollars(result.needsManualHandlingCents)} needs manual
                handling. See the banner above.
              </p>
            )}
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={handleClose}
                data-testid="cash-out-close"
                className="min-h-[44px] px-4 rounded-full bg-accent text-on-accent font-bold"
              >
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ── Mark-cash-refund-handled modal ───────────────────────────────────────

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
      aria-labelledby="mark-handled-title"
      data-testid="mark-handled-modal"
    >
      <div className="w-full max-w-[480px] bg-background rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4">
        <h2 id="mark-handled-title" className="font-heading text-xl text-heading">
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
            data-testid="mark-handled-note"
            className="px-3 py-2 rounded border border-border bg-background text-text placeholder:text-text-secondary resize-none"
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
            data-testid="mark-handled-submit"
            className="flex-1 min-h-[44px] rounded-full bg-accent text-on-accent font-bold disabled:opacity-60"
          >
            {submitting ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
