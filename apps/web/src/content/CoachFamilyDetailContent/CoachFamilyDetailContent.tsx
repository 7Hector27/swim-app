"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import type {
  BalanceEntryType,
  BalanceHistoryEntry,
  BalanceHistoryResponse,
  BalanceResponse,
  CashOutBreakdown,
  CoachFamilyHomePool,
  CoachSwimmer,
  HomePoolHideBlockedBody,
  HouseholdBillingSummary,
  LessonLocation,
  NeedsManualRefundJob,
} from "@swim-app/shared";

import { BalanceHistoryRow } from "@/components/BalanceHistoryRow";
import CoachPageHeader from "@/components/CoachPageHeader";
import InlineError from "@/components/InlineError";
import { formatDollars } from "@/lib/formatDollars";
import {
  approveParentHomePoolAction,
  createCoachFamilyHomePoolAction,
  deleteCoachFamilyHomePoolAction,
  executeCashOutAction,
  fetchCashOutPreviewAction,
  fetchMoreFamilyHistoryAction,
  markCashRefundHandledAction,
  patchCoachFamilyHomePoolAction,
  refreshFamilyBalanceAction,
  rejectParentHomePoolAction,
  submitCoachAdjustmentAction,
} from "./actions";
import BillingSettingsCard from "./BillingSettingsCard";
import HomePoolDialog from "./HomePoolDialog";
import HomePoolHideBlockedDialog from "./HomePoolHideBlockedDialog";
import LegacyHoursDialog from "./LegacyHoursDialog";
import styles from "./CoachFamilyDetailContent.module.css";

const LOW_BALANCE_THRESHOLD_CENTS = 6_000;

// History filter chips above the ledger list. Maps each chip to the
// set of BalanceEntryType values it includes so the client can filter
// the already-loaded entries without a round-trip.
type HistoryFilterKey = "all" | "lessons" | "funds" | "refunds" | "adjustments";

const HISTORY_FILTERS: ReadonlyArray<{
  key: HistoryFilterKey;
  label: string;
  entryTypes: ReadonlySet<BalanceEntryType> | null;
}> = [
  { key: "all", label: "All", entryTypes: null },
  {
    key: "lessons",
    label: "Lessons",
    entryTypes: new Set<BalanceEntryType>(["lesson_charge", "free_lesson"]),
  },
  {
    key: "funds",
    label: "Funds",
    entryTypes: new Set<BalanceEntryType>([
      "card_topup",
      "package_purchase",
      "package_bonus",
      "legacy_hours_import",
    ]),
  },
  {
    key: "refunds",
    label: "Refunds",
    entryTypes: new Set<BalanceEntryType>([
      "refund_to_balance",
      "cash_refund",
      "balance_writeoff",
    ]),
  },
  {
    key: "adjustments",
    label: "Adjustments",
    entryTypes: new Set<BalanceEntryType>(["coach_adjustment"]),
  },
];
// Matches the 160ms exit transition on .modalPanel[data-state="closed"]
// in the CSS module. Keep in sync.
const MODAL_EXIT_MS = 160;
// Matches the 200ms row collapse on .poolRowWrap[data-exiting="true"].
const POOL_ROW_EXIT_MS = 200;

// Parent-controlled animated close. The modal keeps rendering while
// `closing` is true so its CSS exit transition can play; after the
// configured delay, `actuallyClose` unmounts it for real. Callers
// trigger this on any path that ends the dialog — Cancel, submit
// success, Esc, backdrop click — so every exit path feels identical.
//
// The deferred-unmount timer is stored in a ref and cleared on
// component unmount so navigating away mid-exit doesn't call
// setState on an unmounted parent.
function useAnimatedClose(exitMs = MODAL_EXIT_MS): {
  closing: boolean;
  startClose: (actuallyClose: () => void) => void;
} {
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  closingRef.current = closing;
  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    },
    [],
  );
  const startClose = useCallback(
    (actuallyClose: () => void) => {
      if (closingRef.current) return;
      setClosing(true);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setClosing(false);
        actuallyClose();
      }, exitMs);
    },
    [exitMs],
  );
  return { closing, startClose };
}

// Keyboard + backdrop dismiss for the inline modals. Routes both paths
// through the same onClose the Cancel button uses so the parent's
// useAnimatedClose plays the exit transition. `disabled` blocks dismiss
// while the dialog is already closing OR mid-submission — gated on
// mount via useEffect so the window-level listener exists only while
// this modal is fully open. onClose is kept in a ref so an inline
// arrow at the call site doesn't re-register the listener on every
// render.
function useDialogDismiss(
  onClose: () => void,
  options: { disabled?: boolean } = {},
): {
  onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
  onBackdropClick: (event: React.MouseEvent<HTMLDivElement>) => void;
} {
  const { disabled = false } = options;
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (disabled) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [disabled]);

  // Backdrop dismiss only fires when BOTH the pointerdown and the
  // click landed on the backdrop. A drag that starts inside the panel
  // (selecting text in a textarea or amount field) and releases over
  // the backdrop would otherwise close the modal and lose the input.
  const pointerDownOnBackdropRef = useRef(false);

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    pointerDownOnBackdropRef.current = event.target === event.currentTarget;
  }

  function onBackdropClick(event: React.MouseEvent<HTMLDivElement>) {
    const startedOnBackdrop = pointerDownOnBackdropRef.current;
    pointerDownOnBackdropRef.current = false;
    if (disabled) return;
    if (startedOnBackdrop && event.target === event.currentTarget) {
      onCloseRef.current();
    }
  }

  return { onPointerDown, onBackdropClick };
}

interface Props {
  householdId: string;
  householdName: string;
  memberFullNames: string[];
  // Owner contact — surfaced in the header. Null when no owner profile
  // is attached (scrubbed households are hidden from the list, but the
  // detail route could still be hit by a stale URL). Optional so
  // pre-existing unit test fixtures that don't need the header don't
  // have to be rewritten.
  ownerFullName?: string | null;
  ownerEmail?: string | null;
  ownerPhone?: string | null;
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
  // Each row carries the drive time from Jason's current default
  // shared pool (same resolver as the dashboard Pool requests card).
  initialHomePools?: { ok: true; data: CoachFamilyHomePool[] } | { ok: false };
  // ADR 043: billing settings (per-family toggles + derived effective
  // group). Optional for pre-ADR-043 test fixtures; when absent the
  // Billing settings card + legacy-hours action are hidden.
  initialBilling?: { ok: true; data: HouseholdBillingSummary } | { ok: false };
}

function swimmerClubLabel(clubs: CoachSwimmer["clubs"]): string {
  return clubs
    .map((club) => club.clubName ?? club.otherClubName)
    .filter((name): name is string => name !== null)
    .join(", ");
}

// Swimmer-row Last lesson date. Matches the family-detail mock:
// "Wed, Dec 23" (weekday + short month + day, no year).
function formatSwimmerLastLessonDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
    month: "short",
    day: "numeric",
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
  const [historyFilter, setHistoryFilter] = useState<HistoryFilterKey>("all");
  const billing =
    props.initialBilling?.ok === true ? props.initialBilling.data : null;

  // Home pools (ADR 040) — client-managed list. We hot-swap rows on
  // create/patch/hide so the page doesn't need a server refresh.
  // Each row carries the drive time from Jason's default shared pool
  // today (same resolver that powers the dashboard Pool requests card).
  const homePoolsInitial = props.initialHomePools;
  const homePoolsOk = homePoolsInitial === undefined
    ? { ok: true as const, data: [] as CoachFamilyHomePool[] }
    : homePoolsInitial;
  const [homePools, setHomePools] = useState<CoachFamilyHomePool[]>(
    homePoolsOk.ok ? homePoolsOk.data : [],
  );
  const homePoolsFailed = !homePoolsOk.ok;
  const [homePoolDialog, setHomePoolDialog] = useState<
    { mode: "create" } | { mode: "edit"; pool: CoachFamilyHomePool } | null
  >(null);
  const [homePoolSubmitting, setHomePoolSubmitting] = useState(false);
  const [homePoolDialogError, setHomePoolDialogError] = useState<string | null>(null);
  const [deleteBlocked, setDeleteBlocked] = useState<
    { poolName: string; blocked: HomePoolHideBlockedBody } | null
  >(null);
  // docs/plans/pool-delete.md: coach delete uses a confirm dialog with
  // the pool name + the family-is-emailed notice. Independent of the
  // 409 blocked-lessons dialog above.
  const [deleteConfirm, setDeleteConfirm] = useState<
    { pool: LessonLocation; submitting: boolean; errorMessage: string | null } | null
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

  // One useAnimatedClose per modal so each can run its 160ms exit
  // transition before the parent sets its state back to null/false.
  const adjustAnim = useAnimatedClose();
  const cashOutAnim = useAnimatedClose();
  const markHandledAnim = useAnimatedClose();
  const legacyHoursAnim = useAnimatedClose();
  const homePoolDialogAnim = useAnimatedClose();
  const deleteConfirmAnim = useAnimatedClose();
  const decisionAnim = useAnimatedClose();

  // Tracks ids added after initial mount so new rows animate in via
  // @starting-style while server-rendered rows stay still. useRef so
  // the frozen first-mount set doesn't trigger re-renders.
  const initialPoolIdsRef = useRef<Set<string>>(
    new Set((homePoolsOk.ok ? homePoolsOk.data : []).map((pool) => pool.id)),
  );
  // Rows pending exit animation — kept in the list during the collapse.
  const [exitingPoolIds, setExitingPoolIds] = useState<Set<string>>(
    () => new Set(),
  );
  // Timers per exiting pool id, cleared on unmount so a mid-exit
  // navigation doesn't fire the deferred setState.
  const poolExitTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );
  useEffect(() => {
    const timers = poolExitTimersRef.current;
    return () => {
      timers.forEach(clearTimeout);
      timers.clear();
    };
  }, []);
  function markPoolExiting(poolId: string, afterUnmount: () => void) {
    setExitingPoolIds((prev) => {
      const next = new Set(prev);
      next.add(poolId);
      return next;
    });
    const timer = setTimeout(() => {
      poolExitTimersRef.current.delete(poolId);
      setExitingPoolIds((prev) => {
        const next = new Set(prev);
        next.delete(poolId);
        return next;
      });
      afterUnmount();
    }, POOL_ROW_EXIT_MS);
    poolExitTimersRef.current.set(poolId, timer);
  }

  // docs/plans/pool-delete.md: coach UI surfaces Delete only; hide /
  // unhide routes stay wired but unsurfaced, and any pre-plan
  // is_active=false rows are handled by the one-off cleanup SQL.
  // Keeping the filter so an in-flight stub (is_active=false) stops
  // appearing right after delete without a server refresh.
  const activeHomePools = homePools
    .filter((pool) => pool.isActive)
    // Surface pending-approval pools at the top so the coach sees the
    // parent's request (and its Approve/Reject actions) before any
    // settled pools below.
    .slice()
    .sort((a, b) => {
      const aPending = a.approvalStatus === "pending" ? 0 : 1;
      const bPending = b.approvalStatus === "pending" ? 0 : 1;
      return aPending - bPending;
    });
  const currentDefault = activeHomePools.find((pool) => pool.isDefaultHomePool) ?? null;

  function closeHomePoolDialog() {
    homePoolDialogAnim.startClose(() => {
      setHomePoolDialog(null);
      setHomePoolDialogError(null);
    });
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
          // server already flipped them on its side. Drive time is
          // unknown for a brand-new pool until the next page load
          // (compute runs post-commit); the row renders
          // "Drive time unavailable" in the meantime.
          const nextDefault = result.data.isDefaultHomePool;
          const cleared = nextDefault
            ? prev.map((pool) => ({ ...pool, isDefaultHomePool: false }))
            : prev;
          const added: CoachFamilyHomePool = {
            ...result.data,
            driveMinutes: null,
            defaultSharedPoolName: null,
          };
          return [...cleared, added];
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
            if (pool.id === result.data.id) {
              // Preserve the drive-time annotation on edits; the
              // server returns a bare LessonLocation here (same as
              // pre-drive-time), so grafting the fields on from the
              // existing row keeps the "N min from <pool>" line
              // steady across name / default-flag edits.
              return {
                ...result.data,
                driveMinutes: pool.driveMinutes,
                defaultSharedPoolName: pool.defaultSharedPoolName,
              };
            }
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

  function openDeleteConfirm(pool: CoachFamilyHomePool) {
    setHomePoolError(null);
    setDeleteConfirm({ pool, submitting: false, errorMessage: null });
  }

  function closeDeleteConfirm() {
    if (deleteConfirm?.submitting) return;
    deleteConfirmAnim.startClose(() => setDeleteConfirm(null));
  }

  async function handleConfirmDelete() {
    if (!deleteConfirm) return;
    const { pool } = deleteConfirm;
    setDeleteConfirm({ ...deleteConfirm, submitting: true, errorMessage: null });
    const result = await deleteCoachFamilyHomePoolAction(props.householdId, pool.id);
    if (result.kind === "ok") {
      // Close the confirm first; the row then plays its collapse exit
      // and unmounts after POOL_ROW_EXIT_MS.
      deleteConfirmAnim.startClose(() => setDeleteConfirm(null));
      markPoolExiting(pool.id, () => {
        setHomePools((prev) => prev.filter((row) => row.id !== pool.id));
      });
      return;
    }
    if (result.kind === "blocked") {
      deleteConfirmAnim.startClose(() => {
        setDeleteConfirm(null);
        setDeleteBlocked({ poolName: pool.name, blocked: result.blocked });
      });
      return;
    }
    setDeleteConfirm({ ...deleteConfirm, submitting: false, errorMessage: result.message });
  }

  function openDecision(mode: "approve" | "reject", pool: CoachFamilyHomePool) {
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
    decisionAnim.startClose(() => setDecisionDialog(null));
  }

  async function submitDecision() {
    if (!decisionDialog) return;
    const { mode, pool, reason } = decisionDialog;
    const trimmed = reason.trim();
    // Both approve and reject accept an optional note. Empty is fine
    // for either path — the API stores null and the email omits the
    // note line cleanly.
    const payload = trimmed.length > 0 ? { reason: trimmed } : {};
    setDecisionDialog({
      ...decisionDialog,
      submitting: true,
      errorMessage: null,
    });
    const result =
      mode === "approve"
        ? await approveParentHomePoolAction(props.householdId, pool.id, payload)
        : await rejectParentHomePoolAction(props.householdId, pool.id, payload);
    if (result.kind !== "ok") {
      setDecisionDialog({
        ...decisionDialog,
        submitting: false,
        errorMessage: result.message,
      });
      return;
    }
    setHomePools((prev) =>
      prev.map((row) => {
        if (row.id !== result.data.id) return row;
        return {
          ...result.data,
          driveMinutes: row.driveMinutes,
          defaultSharedPoolName: row.defaultSharedPoolName,
        };
      }),
    );
    decisionAnim.startClose(() => setDecisionDialog(null));
  }

  function handleNeedsManualResolved(jobId: string): void {
    setNeedsManualJobs((prev) => prev.filter((job) => job.id !== jobId));
    markHandledAnim.startClose(() => setMarkHandledForJobId(null));
  }

  async function handleCashOutCompleted(): Promise<void> {
    cashOutAnim.startClose(() => setCashOutOpen(false));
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
    adjustAnim.startClose(() => setAdjustOpen(false));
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

  const filteredEntries = useMemo(() => {
    const filter = HISTORY_FILTERS.find((row) => row.key === historyFilter);
    if (!filter || filter.entryTypes === null) return entries;
    const types = filter.entryTypes;
    return entries.filter((entry) => types.has(entry.entryType));
  }, [entries, historyFilter]);

  const hasContact =
    (props.ownerFullName ?? null) !== null ||
    (props.ownerEmail ?? null) !== null ||
    (props.ownerPhone ?? null) !== null;

  const headerMeta = hasContact ? (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {props.ownerFullName !== null && props.ownerFullName !== undefined && (
        <span className="inline-flex items-center gap-1.5">
          <InlinePersonIcon />
          <span>{props.ownerFullName} · Owner</span>
        </span>
      )}
      {props.ownerEmail !== null && props.ownerEmail !== undefined && (
        <a
          href={`mailto:${props.ownerEmail}`}
          className="inline-flex items-center gap-1.5 hover:text-text-on-section"
        >
          <InlineMailIcon />
          <span className="truncate">{props.ownerEmail}</span>
        </a>
      )}
      {props.ownerPhone !== null && props.ownerPhone !== undefined && (
        <a
          href={`tel:${props.ownerPhone}`}
          className="inline-flex items-center gap-1.5 hover:text-text-on-section"
        >
          <InlinePhoneIcon />
          <span>{props.ownerPhone}</span>
        </a>
      )}
    </div>
  ) : (
    <>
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
    </>
  );

  const headerRightSlot = (
    <BalanceHeaderCard
      balanceCents={balance.balanceCents}
      approximatePrivateHours={balance.approximatePrivateHours}
      onAdjust={() => setAdjustOpen(true)}
      onAddLegacyHours={() => setLegacyHoursOpen(true)}
      onRefundLeftover={
        balance.balanceCents > 0 ? () => setCashOutOpen(true) : null
      }
    />
  );

  return (
    <>
      <CoachPageHeader
        title={props.householdName}
        meta={headerMeta}
        rightSlot={headerRightSlot}
      />

      <div className="mx-auto max-w-content px-page pt-6 pb-tab-safe tablet:pt-8 tablet:pb-24 flex flex-col gap-5">
        <Link
          href="/coach/families"
          className="inline-flex items-center gap-1 text-link font-semibold text-sm hover:text-link-hover w-fit"
        >
          <BackArrowIcon /> Families
        </Link>

      {needsManualJobs.length > 0 && (
        <section
          aria-label="Refunds needing manual handling"
          data-testid="family-needs-manual-banner"
          className={`${styles.banner} rounded-card border border-danger bg-surface-soft p-4 flex flex-col gap-3`}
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

      {isLow && (
        <p className="sr-only" aria-live="polite">
          Running low on funds.
        </p>
      )}

      {legacyHoursOpen && (
        <LegacyHoursDialog
          householdId={props.householdId}
          onClose={() => legacyHoursAnim.startClose(() => setLegacyHoursOpen(false))}
          onSuccess={async (newBalanceCents) => {
            legacyHoursAnim.startClose(() => setLegacyHoursOpen(false));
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
          closing={legacyHoursAnim.closing}
        />
      )}

      <div className="grid gap-5 tablet:grid-cols-2 items-stretch">
      <section
        aria-label="Swimmers"
        data-testid="family-swimmers-card"
        className="h-full rounded-card border border-border bg-surface-raised overflow-hidden flex flex-col"
      >
        <header className="px-5 py-4 border-b border-border">
          <h2 className="font-heading text-xl text-heading m-0">Swimmers</h2>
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
              const lastLessonText = swimmer.lastLesson
                ? formatSwimmerLastLessonDate(swimmer.lastLesson.startsAt)
                : null;
              return (
                <li key={swimmer.id}>
                  <Link
                    href={`/coach/swimmers/${swimmer.id}`}
                    data-testid="family-swimmer-row"
                    className="flex items-center gap-3 px-5 py-3 min-h-[44px] hover:bg-surface-soft transition-colors duration-100"
                  >
                    <SwimmerInitialsAvatar swimmer={swimmer} />
                    <div className="min-w-0 flex-1">
                      <p className="text-base font-extrabold text-heading truncate">
                        {swimmer.firstName} {swimmer.lastName}
                      </p>
                      <p className="mt-0.5 text-sm text-text-secondary">
                        Age {swimmer.age}
                      </p>
                      {clubLabel.length > 0 && (
                        <p className="mt-0.5 flex items-center gap-1.5 text-sm text-text-secondary truncate">
                          <ShieldIcon />
                          <span className="truncate">{clubLabel}</span>
                        </p>
                      )}
                      {/* Mobile-only Last lesson line. Hidden on
                          tablet+ where the right column carries it. */}
                      <p className="tablet:hidden mt-0.5 flex items-center gap-1.5 text-sm text-text">
                        <ClockIcon />
                        <span className="truncate">
                          {lastLessonText !== null
                            ? `Last lesson ${lastLessonText}`
                            : "No lessons yet"}
                        </span>
                      </p>
                    </div>
                    <div className="hidden tablet:block text-right shrink-0">
                      <p className="text-[11px] font-extrabold tracking-wider uppercase text-text-secondary">
                        Last lesson
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-heading tabular-nums">
                        {lastLessonText ?? "No lessons yet"}
                      </p>
                    </div>
                    <span className="shrink-0 text-text-secondary">
                      <ChevronRightIcon />
                    </span>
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
        className="h-full rounded-card border border-border bg-surface-raised overflow-hidden flex flex-col"
      >
        <header className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border">
          <h2 className="font-heading text-xl text-heading m-0">Home pools</h2>
          <button
            type="button"
            onClick={() => setHomePoolDialog({ mode: "create" })}
            data-testid="family-home-pools-add"
            disabled={homePoolsFailed}
            className="inline-flex items-center gap-1 min-h-[36px] px-3 text-link text-sm font-extrabold hover:text-link-hover disabled:opacity-60"
          >
            <PlusIcon /> Add
          </button>
        </header>
        {homePoolsFailed ? (
          <div className="p-4">
            <InlineError message="Couldn't load home pools." reloadOnRetry />
          </div>
        ) : activeHomePools.length === 0 ? (
          <p className="px-4 py-6 text-sm text-text-secondary text-center">
            No home pools yet. Add one so booking + Jason's calendar carry
            the address.
          </p>
        ) : (
          <ul className="divide-y divide-border" data-testid="family-home-pools-list">
            {activeHomePools.map((pool) => (
              <li
                key={pool.id}
                className={styles.poolRowWrap}
                data-testid="family-home-pool-row"
                data-enter={!initialPoolIdsRef.current.has(pool.id) || undefined}
                data-exiting={exitingPoolIds.has(pool.id) || undefined}
                inert={exitingPoolIds.has(pool.id) || undefined}
              >
                <div
                  className={`${styles.poolRowInner} flex flex-col gap-2 px-4 py-3 ${
                    pool.approvalStatus === "pending"
                      ? "m-3 rounded-card border-2 border-dashed border-pending-border bg-pending-soft"
                      : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-text truncate flex items-center gap-2 flex-wrap">
                      {pool.name}
                      {pool.isDefaultHomePool && (
                        <span className="text-xs font-bold uppercase tracking-wider rounded-full border border-accent px-2 py-0.5 text-accent">
                          Default
                        </span>
                      )}
                      {pool.approvalStatus === "pending" && (
                        <span
                          className="text-xs font-bold uppercase tracking-wider rounded-full border border-pending-border px-2 py-0.5 text-pending-text bg-pending-soft"
                          data-testid="family-home-pool-pending-chip"
                        >
                          Needs approval
                        </span>
                      )}
                      {pool.approvalStatus === "rejected" && (
                        <span className="text-xs font-bold uppercase tracking-wider rounded-full border border-danger px-2 py-0.5 text-danger">
                          Rejected
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-text-secondary truncate">
                      {pool.address}, {pool.city}, {pool.state} {pool.zip}
                    </p>
                    <p
                      className="text-xs text-text-secondary mt-0.5"
                      data-testid="family-home-pool-drive-time"
                    >
                      {pool.driveMinutes !== null &&
                      pool.defaultSharedPoolName !== null
                        ? `${pool.driveMinutes} min from ${pool.defaultSharedPoolName}`
                        : "Drive time unavailable"}
                    </p>
                    {pool.approvalStatus === "rejected" &&
                      pool.approvalReason !== null && (
                        <p className="text-xs text-text-secondary mt-1">
                          Note: {pool.approvalReason}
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
                      onClick={() => openDeleteConfirm(pool)}
                      data-testid="family-home-pools-delete"
                      className="min-h-[36px] px-3 rounded-full border border-danger text-danger text-xs font-bold"
                    >
                      Delete
                    </button>
                  </div>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        {homePoolError !== null && (
          <p role="alert" className="px-4 py-2 text-sm text-danger">
            {homePoolError}
          </p>
        )}
      </section>
      </div>

      {pageError !== null && (
        <p role="alert" className="text-sm text-danger">
          {pageError}
        </p>
      )}

      <section
        aria-label="History"
        className="rounded-card border border-border bg-surface-raised overflow-hidden"
      >
        <header className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border">
          <h2 className="font-heading text-xl text-heading m-0">History</h2>
        </header>
        <div className="flex gap-2 overflow-x-auto scrollbar-none px-5 pt-3 pb-2 -mx-1">
          {HISTORY_FILTERS.map((filter) => (
            <button
              key={filter.key}
              type="button"
              onClick={() => setHistoryFilter(filter.key)}
              aria-pressed={historyFilter === filter.key}
              data-testid={`family-history-filter-${filter.key}`}
              className={`flex-none inline-flex items-center h-[40px] px-4 rounded-full text-sm font-bold ${
                historyFilter === filter.key
                  ? "bg-ink text-text-on-section"
                  : "border border-border text-heading"
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>
        {filteredEntries.length === 0 ? (
          <p className="px-5 py-6 text-sm text-text-secondary text-center">
            {entries.length === 0
              ? "No ledger activity yet."
              : "No entries match that filter."}
          </p>
        ) : (
          <ul className="divide-y divide-border" data-testid="family-history-list">
            {filteredEntries.map((entry) => (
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

      {adjustOpen && (
        <AdjustBalanceModal
          householdId={props.householdId}
          balanceCents={balance.balanceCents}
          onCommitted={handleAdjustmentCommitted}
          onClose={() => adjustAnim.startClose(() => setAdjustOpen(false))}
          closing={adjustAnim.closing}
        />
      )}

      {cashOutOpen && (
        <CashOutModal
          householdId={props.householdId}
          onDone={handleCashOutCompleted}
          onClose={() => cashOutAnim.startClose(() => setCashOutOpen(false))}
          closing={cashOutAnim.closing}
        />
      )}

      {markHandledForJobId !== null && (
        <MarkCashRefundHandledModal
          jobId={markHandledForJobId}
          onResolved={handleNeedsManualResolved}
          onClose={() => markHandledAnim.startClose(() => setMarkHandledForJobId(null))}
          closing={markHandledAnim.closing}
        />
      )}

      <HomePoolDialog
        open={homePoolDialog !== null}
        closing={homePoolDialogAnim.closing}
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
        open={deleteBlocked !== null}
        poolName={deleteBlocked?.poolName ?? ""}
        blocked={deleteBlocked?.blocked ?? null}
        onClose={() => setDeleteBlocked(null)}
      />

      {deleteConfirm && (
        <HomePoolDeleteConfirmDialog
          poolName={deleteConfirm.pool.name}
          submitting={deleteConfirm.submitting}
          errorMessage={deleteConfirm.errorMessage}
          onConfirm={handleConfirmDelete}
          onClose={closeDeleteConfirm}
          closing={deleteConfirmAnim.closing}
        />
      )}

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
          closing={decisionAnim.closing}
        />
      )}
      </div>
    </>
  );
}

interface HomePoolDeleteConfirmDialogProps {
  poolName: string;
  submitting: boolean;
  errorMessage: string | null;
  onConfirm: () => void;
  onClose: () => void;
  closing: boolean;
}

function HomePoolDeleteConfirmDialog({
  poolName,
  submitting,
  errorMessage,
  onConfirm,
  onClose,
  closing,
}: HomePoolDeleteConfirmDialogProps) {
  const dataState = closing ? "closed" : "open";
  const { onPointerDown, onBackdropClick } = useDialogDismiss(onClose, {
    disabled: closing || submitting,
  });
  return (
    <div
      className={`${styles.modalBackdrop} fixed inset-0 z-50 flex items-end tablet:items-center justify-center bg-ink/60 p-0 tablet:p-4`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="family-home-pool-delete-title"
      data-testid="family-home-pool-delete-modal"
      data-state={dataState}
      inert={closing || undefined}
      onPointerDown={onPointerDown}
      onClick={onBackdropClick}
    >
      <div
        className={`${styles.modalPanel} w-full max-w-[480px] bg-background rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4`}
        data-state={dataState}
      >
        <h2
          id="family-home-pool-delete-title"
          className="font-heading text-xl text-heading"
        >
          Delete {poolName}?
        </h2>
        <p className="text-sm text-text-secondary">
          You won't be able to book lessons there anymore. Past lessons at
          this pool stay in history. The family will get an email.
        </p>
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
            data-testid="family-home-pool-delete-confirm"
            className="min-h-[44px] px-4 rounded-full border border-danger text-danger font-bold disabled:opacity-60"
          >
            {submitting ? "Deleting…" : "Delete pool"}
          </button>
        </div>
      </div>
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
  closing: boolean;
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
  closing,
}: DecisionDialogProps) {
  const isApprove = mode === "approve";
  const dataState = closing ? "closed" : "open";
  const { onPointerDown, onBackdropClick } = useDialogDismiss(onClose, {
    disabled: closing || submitting,
  });
  return (
    <div
      className={`${styles.modalBackdrop} fixed inset-0 z-50 flex items-end tablet:items-center justify-center bg-ink/60 p-0 tablet:p-4`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pool-decision-title"
      data-testid="family-home-pool-decision-modal"
      data-state={dataState}
      inert={closing || undefined}
      onPointerDown={onPointerDown}
      onClick={onBackdropClick}
    >
      <div
        className={`${styles.modalPanel} w-full max-w-[480px] bg-background rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4`}
        data-state={dataState}
      >
        <h2
          id="pool-decision-title"
          className="font-heading text-xl text-heading"
        >
          {isApprove ? "Approve home pool" : "Reject home pool"}
        </h2>
        <p className="text-sm text-text-secondary">
          {isApprove
            ? `Approving ${poolName} will make it bookable right away. The family will be notified.`
            : `Rejecting ${poolName} will hide it from booking. The family will be notified.`}
        </p>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-text-secondary">
            {isApprove ? "Note (optional)" : "Note to the family (optional)"}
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
                : "Included in the rejection email when you add one."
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
  closing: boolean;
}

function AdjustBalanceModal({
  householdId,
  balanceCents,
  onCommitted,
  onClose,
  closing,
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

  const dataState = closing ? "closed" : "open";
  // Esc-only dismiss: adjust-balance has a multi-step form with
  // amount + reason input — a stray backdrop click would discard
  // that. Esc still fires because the coach can type it deliberately.
  useDialogDismiss(onClose, { disabled: closing || submitting });
  return (
    <div
      className={`${styles.modalBackdrop} fixed inset-0 z-50 flex items-end tablet:items-center justify-center bg-ink/60 p-0 tablet:p-4`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="adjust-balance-title"
      data-testid="adjust-balance-modal"
      data-state={dataState}
      inert={closing || undefined}
    >
      <div
        className={`${styles.modalPanel} w-full max-w-[480px] bg-background rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4`}
        data-state={dataState}
      >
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
  closing: boolean;
}

function CashOutModal({ householdId, onDone, onClose, closing }: CashOutModalProps) {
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

  const dataState = closing ? "closed" : "open";
  // Don't allow dismiss during the active refund step — the user might
  // lose track of whether Stripe got the call.
  const working = step === "working";
  // Esc-only dismiss: cash-out has a multi-step breakdown → confirm
  // flow and a working/done terminal state; backdrop click would be
  // too easy to trigger accidentally mid-refund.
  useDialogDismiss(onClose, { disabled: closing || working });
  return (
    <div
      className={`${styles.modalBackdrop} fixed inset-0 z-50 flex items-end tablet:items-center justify-center bg-ink/60 p-0 tablet:p-4`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cash-out-title"
      data-testid="cash-out-modal"
      data-state={dataState}
      inert={closing || undefined}
    >
      <div
        className={`${styles.modalPanel} w-full max-w-[480px] bg-background rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4`}
        data-state={dataState}
      >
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
  closing: boolean;
}

function MarkCashRefundHandledModal({
  jobId,
  onResolved,
  onClose,
  closing,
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

  const dataState = closing ? "closed" : "open";
  const { onPointerDown, onBackdropClick } = useDialogDismiss(onClose, {
    disabled: closing || submitting,
  });
  return (
    <div
      className={`${styles.modalBackdrop} fixed inset-0 z-50 flex items-end tablet:items-center justify-center bg-ink/60 p-0 tablet:p-4`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="mark-handled-title"
      data-testid="mark-handled-modal"
      data-state={dataState}
      inert={closing || undefined}
      onPointerDown={onPointerDown}
      onClick={onBackdropClick}
    >
      <div
        className={`${styles.modalPanel} w-full max-w-[480px] bg-background rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4`}
        data-state={dataState}
      >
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

// ── Balance header card (lives in the page header row) ────────────────

interface BalanceHeaderCardProps {
  balanceCents: number;
  approximatePrivateHours: number;
  onAdjust: () => void;
  onAddLegacyHours: () => void;
  onRefundLeftover: (() => void) | null;
}

function BalanceHeaderCard({
  balanceCents,
  approximatePrivateHours,
  onAdjust,
  onAddLegacyHours,
  onRefundLeftover,
}: BalanceHeaderCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function onClick(event: MouseEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    window.addEventListener("mousedown", onClick);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  return (
    <div
      ref={menuRef}
      data-testid="family-balance-card"
      className="relative w-full rounded-card border p-5"
      style={{
        // Soft blue tint + a brighter blue outline so the card lifts
        // off the navy hero. Matches the approved mock's
        // color-mix(accSec, section) treatment with tokens only.
        background:
          "color-mix(in srgb, var(--color-accent-on-section) 14%, var(--color-section))",
        borderColor:
          "color-mix(in srgb, var(--color-accent-on-section) 45%, var(--color-section))",
      }}
    >
      <p className="text-xs font-extrabold tracking-wider uppercase text-accent-on-section">
        Balance
      </p>
      <p className="mt-1 font-heading text-4xl text-text-on-section tabular-nums">
        {formatDollars(balanceCents)}
      </p>
      <p className="mt-1 text-sm text-text-secondary-on-section">
        About {approximatePrivateHours}{" "}
        {approximatePrivateHours === 1 ? "hr" : "hrs"} of private lessons
      </p>
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onAdjust}
          data-testid="adjust-balance-open"
          className="flex-1 min-h-[44px] px-4 rounded-full bg-accent-on-section text-section font-bold text-sm"
          style={{
            backgroundColor: "var(--color-accent-on-section)",
            color: "var(--color-section)",
          }}
        >
          Adjust balance
        </button>
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label="More balance actions"
          data-testid="balance-more-menu"
          className="w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-full border border-divider-section text-text-on-section hover:bg-section-item-hover"
        >
          <MoreDotsIcon />
        </button>
      </div>
      {menuOpen && (
        <div
          role="menu"
          className="absolute right-4 top-[calc(100%-4px)] z-10 mt-2 w-[240px] rounded-card border border-border bg-surface-raised"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onAddLegacyHours();
            }}
            data-testid="legacy-hours-open"
            className="w-full text-left px-4 py-3 text-sm font-semibold text-text hover:bg-surface-soft rounded-t-card"
          >
            Add old-package hours
          </button>
          {onRefundLeftover !== null && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onRefundLeftover();
              }}
              data-testid="refund-leftover-open"
              className="w-full text-left px-4 py-3 text-sm font-semibold text-text hover:bg-surface-soft rounded-b-card border-t border-border"
            >
              Refund leftover balance
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ── Inline SVGs ───────────────────────────────────────────────────────

function BackArrowIcon() {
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
      <path d="M15 6l-6 6 6 6" />
    </svg>
  );
}

function InlinePersonIcon() {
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
    >
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  );
}

function InlineMailIcon() {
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
    >
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="M3 7l9 6 9-6" />
    </svg>
  );
}

function InlinePhoneIcon() {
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
    >
      <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />
    </svg>
  );
}

// Mirrors the CoachRoster AvatarCircle so the two swimmer tiles look
// identical. Female → cool tone (green countdown pill), male → warm
// tone (amber pending pill); both roles have AA contrast on the
// surface-raised card and the dark variant.
function SwimmerInitialsAvatar({ swimmer }: { swimmer: CoachSwimmer }) {
  const palette =
    swimmer.sex === "female"
      ? "bg-[color:var(--color-pill-countdown-background)] text-[color:var(--color-pill-countdown-text)]"
      : "bg-[color:var(--color-pending-soft)] text-[color:var(--color-pending-text)]";
  const initial = swimmer.firstName.trim().charAt(0).toUpperCase() || "?";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-9 w-9 flex-none items-center justify-center rounded-button text-sm font-extrabold ${palette}`}
    >
      {initial}
    </span>
  );
}

function ShieldIcon() {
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
      <path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6z" />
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

function PlusIcon() {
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
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function MoreDotsIcon() {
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
      <circle cx="5" cy="12" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="19" cy="12" r="1.6" />
    </svg>
  );
}
