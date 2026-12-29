"use client";

import { useEffect, useMemo, useState } from "react";
import type { DriveTime, LessonLocation } from "@swim-app/shared";

import {
  deleteManualDriveTimeAction,
  fetchCoachPoolRosterAction,
  fetchDriveTimesAction,
  recalculateDriveTimesAction,
  upsertManualDriveTimeAction,
} from "./actions";

const DEFAULT_MINUTES = 30;

interface Props {
  // Seed from the parent so the first render has shared pools without
  // waiting for the roster fetch. The section then fetches
  // /coach/pool-roster on mount to pick up home pools too.
  pools: LessonLocation[];
  onPoolRefresh: () => void;
}

interface Row {
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
  minutes: number;
  source: "google" | "manual" | "default";
  computedAt: string | null;
}

interface Group {
  fromId: string;
  fromName: string;
  rows: Row[];
  manualCount: number;
  lastComputedAt: string | null;
}

type ToastKind = "info" | "warning";
interface Toast {
  message: string;
  kind: ToastKind;
}

interface OverrideState {
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
  currentMinutes: number;
  currentSource: "google" | "manual" | "default";
  input: string;
  submitting: boolean;
  errorMessage: string | null;
}

function keyFor(fromId: string, toId: string): string {
  return `${fromId}|${toId}`;
}

export default function DriveTimesSection({
  pools,
  onPoolRefresh,
}: Props) {
  const [driveTimes, setDriveTimes] = useState<DriveTime[]>([]);
  const [rosterPools, setRosterPools] = useState<LessonLocation[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [recalcPending, setRecalcPending] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [override, setOverride] = useState<OverrideState | null>(null);
  // Which "From <pool>" groups are expanded. Collapsed by default. Keyed
  // by pool id so the state survives roster changes for unaffected pools.
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(
    () => new Set<string>(),
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setLoadError(null);
      const [driveResult, rosterResult] = await Promise.all([
        fetchDriveTimesAction(),
        fetchCoachPoolRosterAction(),
      ]);
      if (cancelled) return;
      if (driveResult.ok) {
        setDriveTimes(driveResult.data);
      } else {
        setLoadError("Could not load drive times.");
      }
      if (rosterResult.ok) {
        setRosterPools(rosterResult.data);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function refreshRoster() {
    const result = await fetchCoachPoolRosterAction();
    if (result.ok) setRosterPools(result.data);
  }

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const activePools = useMemo(() => {
    const source = rosterPools ?? pools;
    return source.filter(
      (pool) => pool.isActive && pool.approvalStatus === "approved",
    );
  }, [rosterPools, pools]);

  const driveTimesByPair = useMemo(() => {
    const map = new Map<string, DriveTime>();
    for (const row of driveTimes) {
      map.set(keyFor(row.fromLocationId, row.toLocationId), row);
    }
    return map;
  }, [driveTimes]);

  const groups: Group[] = useMemo(() => {
    const out: Group[] = [];
    for (const fromPool of activePools) {
      const rows: Row[] = [];
      let manualCount = 0;
      let newestComputedAt: string | null = null;
      for (const toPool of activePools) {
        if (fromPool.id === toPool.id) continue;
        const stored = driveTimesByPair.get(keyFor(fromPool.id, toPool.id));
        if (stored) {
          rows.push({
            fromId: fromPool.id,
            toId: toPool.id,
            fromName: fromPool.name,
            toName: toPool.name,
            minutes: stored.minutes,
            source: stored.source,
            computedAt: stored.computedAt,
          });
          if (stored.source === "manual") manualCount += 1;
          if (
            stored.source === "google" &&
            stored.computedAt !== null &&
            (newestComputedAt === null || stored.computedAt > newestComputedAt)
          ) {
            newestComputedAt = stored.computedAt;
          }
        } else {
          rows.push({
            fromId: fromPool.id,
            toId: toPool.id,
            fromName: fromPool.name,
            toName: toPool.name,
            minutes: DEFAULT_MINUTES,
            source: "default",
            computedAt: null,
          });
        }
      }
      rows.sort((a, b) => a.toName.localeCompare(b.toName));
      out.push({
        fromId: fromPool.id,
        fromName: fromPool.name,
        rows,
        manualCount,
        lastComputedAt: newestComputedAt,
      });
    }
    out.sort((a, b) => a.fromName.localeCompare(b.fromName));
    return out;
  }, [activePools, driveTimesByPair]);

  const legendDate = useMemo(() => {
    let newest: string | null = null;
    for (const row of driveTimes) {
      if (
        row.source === "google" &&
        row.computedAt !== null &&
        (newest === null || row.computedAt > newest)
      ) {
        newest = row.computedAt;
      }
    }
    return newest === null ? null : formatComputedAt(newest);
  }, [driveTimes]);

  const failedPools = useMemo(
    () => activePools.filter((pool) => pool.driveTimeFailedAt !== null),
    [activePools],
  );

  function toggleGroup(fromId: string) {
    setExpandedGroups((previous) => {
      const next = new Set(previous);
      if (next.has(fromId)) next.delete(fromId);
      else next.add(fromId);
      return next;
    });
  }

  async function handleRecalculate() {
    setRecalcPending(true);
    setToast(null);
    try {
      const result = await recalculateDriveTimesAction();
      if (!result.ok) {
        const detail = result.detail ?? "";
        const trimmed = detail.length > 240 ? `${detail.slice(0, 240)}…` : detail;
        setToast({
          message:
            trimmed.length > 0
              ? `Could not recalculate drive times. ${trimmed}`
              : "Could not recalculate drive times. Try again in a minute.",
          kind: "warning",
        });
        return;
      }
      setToast({
        message: `Recalculated ${result.data.cellCount} drive time${result.data.cellCount === 1 ? "" : "s"}.`,
        kind: "info",
      });
      const refreshed = await fetchDriveTimesAction();
      if (refreshed.ok) setDriveTimes(refreshed.data);
      await refreshRoster();
      onPoolRefresh();
    } finally {
      setRecalcPending(false);
    }
  }

  async function resetToGoogle(row: Row) {
    const result = await deleteManualDriveTimeAction(row.fromId, row.toId);
    if (!result.ok) {
      setToast({
        message: "Could not clear the override.",
        kind: "warning",
      });
      return;
    }
    setDriveTimes((previous) =>
      previous.filter(
        (stored) =>
          !(stored.fromLocationId === row.fromId && stored.toLocationId === row.toId),
      ),
    );
    setToast({
      message:
        "Override cleared. Recalculate drive times to pull the latest from Google.",
      kind: "info",
    });
  }

  function openOverride(row: Row) {
    setOverride({
      fromId: row.fromId,
      toId: row.toId,
      fromName: row.fromName,
      toName: row.toName,
      currentMinutes: row.minutes,
      currentSource: row.source,
      input: row.source === "manual" ? String(row.minutes) : "",
      submitting: false,
      errorMessage: null,
    });
  }

  function closeOverride() {
    if (override?.submitting) return;
    setOverride(null);
  }

  async function submitOverride() {
    if (!override) return;
    const parsed = Number(override.input);
    if (
      override.input.trim() === "" ||
      !Number.isInteger(parsed) ||
      parsed < 0 ||
      parsed > 60
    ) {
      setOverride({
        ...override,
        errorMessage: "Enter a whole number of minutes from 0 to 60.",
      });
      return;
    }
    setOverride({ ...override, submitting: true, errorMessage: null });
    const result = await upsertManualDriveTimeAction(
      override.fromId,
      override.toId,
      { minutes: parsed },
    );
    if (!result.ok) {
      setOverride({
        ...override,
        submitting: false,
        errorMessage: "Could not save the override.",
      });
      return;
    }
    setDriveTimes((previous) => {
      const next = previous.filter(
        (row) =>
          !(row.fromLocationId === override.fromId && row.toLocationId === override.toId),
      );
      next.push(result.data);
      return next;
    });
    setOverride(null);
    setToast({ message: "Override saved.", kind: "info" });
  }

  async function clearOverride() {
    if (!override) return;
    setOverride({ ...override, submitting: true, errorMessage: null });
    const result = await deleteManualDriveTimeAction(override.fromId, override.toId);
    if (!result.ok) {
      setOverride({
        ...override,
        submitting: false,
        errorMessage: "Could not clear the override.",
      });
      return;
    }
    setDriveTimes((previous) =>
      previous.filter(
        (row) =>
          !(row.fromLocationId === override.fromId && row.toLocationId === override.toId),
      ),
    );
    setOverride(null);
    setToast({ message: "Override cleared.", kind: "info" });
  }

  return (
    <section
      aria-labelledby="drive-times-heading"
      className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6"
    >
      <div className="flex items-start justify-between gap-3 flex-wrap mb-1">
        <div className="flex flex-col gap-1 min-w-0">
          <h2
            id="drive-times-heading"
            className="text-xl font-heading font-semibold text-heading"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            Drive times
          </h2>
          <p className="text-xs text-text-secondary">
            Minutes between pools, from Google. Change any you know are off.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRecalculate}
          disabled={recalcPending || activePools.length < 2}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-button border border-border text-heading text-xs font-bold hover:border-text-secondary transition-colors duration-150 enabled:cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <svg
            aria-hidden="true"
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M20 11a8 8 0 1 0-2.3 5.7" />
            <path d="M20 5v6h-6" />
          </svg>
          {recalcPending ? "Recalculating…" : "Recalculate"}
        </button>
      </div>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-card border px-4 py-3 text-sm mt-3 ${
            toast.kind === "warning"
              ? "border-danger text-danger bg-surface-raised"
              : "border-border text-text bg-surface-soft"
          }`}
        >
          {toast.message}
        </div>
      )}

      {failedPools.length > 0 && (
        <div className="flex flex-col gap-2 mt-3">
          <p className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
            Drive times unavailable
          </p>
          <ul className="flex flex-wrap gap-2">
            {failedPools.map((pool) => (
              <li key={pool.id}>
                <button
                  type="button"
                  onClick={handleRecalculate}
                  disabled={recalcPending}
                  className="inline-flex items-center justify-center min-h-[36px] px-3 rounded-full border border-danger text-danger text-xs font-semibold transition-opacity duration-150 hover:opacity-80 enabled:cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {pool.name}: Retry
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {loading ? (
        <p className="text-sm text-text-secondary mt-3">Loading drive times…</p>
      ) : loadError !== null ? (
        <p role="alert" className="text-sm text-danger mt-3">
          {loadError}
        </p>
      ) : activePools.length < 2 ? (
        <p className="text-sm text-text-secondary mt-3">
          Add at least two pools to see drive times.
        </p>
      ) : (
        <ul className="mt-2" aria-label="Drive times grouped by origin pool">
          {groups.map((group) => {
            const isExpanded = expandedGroups.has(group.fromId);
            return (
              <li
                key={group.fromId}
                className={`border-t border-border ${isExpanded ? "pb-2.5" : ""}`}
              >
                <button
                  type="button"
                  onClick={() => toggleGroup(group.fromId)}
                  aria-expanded={isExpanded}
                  aria-controls={`drive-group-${group.fromId}`}
                  className="w-full py-3 flex items-center justify-between gap-3 text-left cursor-pointer"
                >
                  <span className="text-sm font-extrabold text-heading">
                    From {group.fromName}
                    <span className="font-semibold text-xs text-text-secondary ml-2">
                      {group.rows.length === 1
                        ? "1 pool"
                        : `${group.rows.length} pools`}
                      {group.manualCount > 0
                        ? ` · ${group.manualCount} set by you`
                        : ""}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={`text-text-secondary inline-flex transition-transform duration-150 ${isExpanded ? "rotate-90" : ""}`}
                  >
                    <svg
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
                  </span>
                </button>

                {isExpanded && (
                  <ul
                    id={`drive-group-${group.fromId}`}
                    className="flex flex-col"
                  >
                    {group.rows.map((row) => (
                      <li
                        key={row.toId}
                        className="grid grid-cols-[1fr_auto] gap-x-3 tablet:grid-cols-[1fr_96px_120px_120px] tablet:items-center gap-y-1 py-2 pl-4 border-t border-dashed border-border"
                      >
                        <span className="text-sm text-text">
                          to {row.toName}
                        </span>
                        <span className="inline-flex items-center justify-self-end tablet:justify-self-start gap-1.5">
                          <MinutesBadge
                            minutes={row.minutes}
                            isManual={row.source === "manual"}
                          />
                          <span className="text-xs text-text-secondary">min</span>
                        </span>
                        <span
                          className={`text-xs tablet:col-start-3 ${
                            row.source === "manual"
                              ? "font-bold text-accent"
                              : "text-text-secondary"
                          }`}
                        >
                          {row.source === "manual" ? "Set by you" : "Google"}
                        </span>
                        <div className="tablet:col-start-4 tablet:text-right col-span-2 tablet:col-span-1">
                          {row.source === "manual" ? (
                            <button
                              type="button"
                              onClick={() => resetToGoogle(row)}
                              className="text-xs font-bold text-text-secondary hover:text-text transition-colors duration-150 cursor-pointer"
                            >
                              Reset to Google
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openOverride(row)}
                              className="text-xs font-bold text-accent hover:opacity-80 transition-opacity duration-150 cursor-pointer"
                            >
                              Change
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!loading && activePools.length >= 2 && (
        <div className="flex flex-wrap gap-4 mt-3 text-xs text-text-secondary">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 h-3 rounded bg-surface-soft" />
            From Google{legendDate ? ` · updated ${legendDate}` : ""}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 h-3 rounded border-[1.5px] border-accent bg-surface-raised" />
            Set by you
          </span>
        </div>
      )}

      {override && (
        <OverrideDialog
          state={override}
          onInput={(value) =>
            setOverride((previous) =>
              previous === null ? previous : { ...previous, input: value, errorMessage: null },
            )
          }
          onSubmit={submitOverride}
          onClear={clearOverride}
          onClose={closeOverride}
        />
      )}
    </section>
  );
}

function MinutesBadge({
  minutes,
  isManual,
}: {
  minutes: number;
  isManual: boolean;
}) {
  // Accent-outlined when set by you, soft gray otherwise. Tabular-nums
  // keeps "9" and "13" aligned under each other in the grouped list.
  if (isManual) {
    return (
      <span
        className="inline-flex items-center justify-center min-w-[44px] h-8 px-2 rounded-lg text-sm font-bold tabular-nums border-[1.5px] border-accent text-accent bg-surface-raised"
        data-testid="drive-time-minutes-manual"
      >
        {minutes}
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center justify-center min-w-[44px] h-8 px-2 rounded-lg text-sm font-bold tabular-nums text-heading bg-surface-soft"
      data-testid="drive-time-minutes-google"
    >
      {minutes}
    </span>
  );
}

function formatComputedAt(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "America/Los_Angeles",
  }).format(new Date(iso));
}

interface OverrideDialogProps {
  state: OverrideState;
  onInput: (value: string) => void;
  onSubmit: () => void;
  onClear: () => void;
  onClose: () => void;
}

function OverrideDialog({
  state,
  onInput,
  onSubmit,
  onClear,
  onClose,
}: OverrideDialogProps) {
  const hasExistingManual = state.currentSource === "manual";
  return (
    <div
      className="fixed inset-0 z-50 flex items-end tablet:items-center justify-center bg-ink/60 p-0 tablet:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drive-time-override-title"
    >
      <div className="w-full max-w-[480px] bg-surface-raised rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4">
        <h2
          id="drive-time-override-title"
          className="font-heading text-xl text-heading"
        >
          Change drive time
        </h2>
        <p className="text-sm text-text-secondary">
          From {state.fromName} to {state.toName}
        </p>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-text-secondary">
            Minutes
          </span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={60}
            step={1}
            value={state.input}
            onChange={(event) => onInput(event.target.value)}
            disabled={state.submitting}
            className="h-11 w-28 rounded-xl border border-border bg-surface-raised px-3 text-base text-heading focus:outline-none focus:border-text disabled:opacity-60"
          />
          <span className="text-xs text-text-secondary">
            Whole minutes from 0 to 60. What you set wins over Google.
          </span>
        </label>
        {state.errorMessage !== null && (
          <p role="alert" className="text-sm text-danger">
            {state.errorMessage}
          </p>
        )}
        <div className="flex flex-wrap gap-2 justify-end">
          {hasExistingManual && (
            <button
              type="button"
              onClick={onClear}
              disabled={state.submitting}
              className="min-h-[44px] px-4 rounded-full border border-danger text-danger font-semibold enabled:cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              Clear override
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            disabled={state.submitting}
            className="min-h-[44px] px-4 rounded-full border border-border text-text font-semibold enabled:cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={state.submitting}
            className="min-h-[44px] px-4 rounded-full bg-accent text-on-accent font-bold enabled:cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {state.submitting ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
