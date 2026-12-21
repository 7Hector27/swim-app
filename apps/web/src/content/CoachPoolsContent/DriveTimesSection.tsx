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
import DriveTimeSettingsPanel from "./DriveTimeSettingsPanel";

const DEFAULT_MINUTES = 30;

interface Props {
  // Seed from the parent so the first render has shared pools without
  // waiting for the roster fetch. The section then fetches
  // /coach/pool-roster on mount to pick up home pools too.
  pools: LessonLocation[];
  onPoolRefresh: () => void;
  maxFamilyPoolDriveMinutes: number;
  driveTimeBufferMinutes: number;
  onSaveSettings: (
    next: { maxFamilyPoolDriveMinutes: number; driveTimeBufferMinutes: number },
  ) => Promise<string | null>;
  isSettingsPending: boolean;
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
  maxFamilyPoolDriveMinutes,
  driveTimeBufferMinutes,
  onSaveSettings,
  isSettingsPending,
}: Props) {
  const [driveTimes, setDriveTimes] = useState<DriveTime[]>([]);
  const [rosterPools, setRosterPools] = useState<LessonLocation[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [recalcPending, setRecalcPending] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [override, setOverride] = useState<OverrideState | null>(null);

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

  // Prefer the roster fetch (shared + home); fall back to the parent's
  // shared-only list while the fetch is in flight or if it failed.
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

  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    for (const fromPool of activePools) {
      for (const toPool of activePools) {
        if (fromPool.id === toPool.id) continue;
        const stored = driveTimesByPair.get(keyFor(fromPool.id, toPool.id));
        if (stored) {
          out.push({
            fromId: fromPool.id,
            toId: toPool.id,
            fromName: fromPool.name,
            toName: toPool.name,
            minutes: stored.minutes,
            source: stored.source,
            computedAt: stored.computedAt,
          });
        } else {
          out.push({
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
    }
    out.sort((a, b) => {
      if (a.fromName !== b.fromName) return a.fromName.localeCompare(b.fromName);
      return a.toName.localeCompare(b.toName);
    });
    return out;
  }, [activePools, driveTimesByPair]);

  const failedPools = useMemo(
    () => activePools.filter((pool) => pool.driveTimeFailedAt !== null),
    [activePools],
  );

  async function handleRecalculate() {
    setRecalcPending(true);
    setToast(null);
    try {
      const result = await recalculateDriveTimesAction();
      if (!result.ok) {
        // Surface Google's actual error (status + message) when the
        // backend passed it through so the coach has something
        // actionable instead of a generic failure.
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
    // Per-row shortcut for "clear this manual override so the next
    // recalculate fills it from Google". No prompt — the Override
    // dialog's "Clear override" button is the long-form path.
    const result = await deleteManualDriveTimeAction(row.fromId, row.toId);
    if (!result.ok) {
      setToast({
        message: "Could not clear the override.",
        kind: "warning",
      });
      return;
    }
    setDriveTimes((prev) =>
      prev.filter(
        (stored) =>
          !(stored.fromLocationId === row.fromId && stored.toLocationId === row.toId),
      ),
    );
    setToast({
      message: "Override cleared. Click Recalculate drive times to pull from Google.",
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
    setDriveTimes((prev) => {
      const next = prev.filter(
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
    setDriveTimes((prev) =>
      prev.filter(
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
      className="rounded-card border border-border bg-background p-5 flex flex-col gap-4"
    >
      <header className="flex flex-col gap-2 tablet:flex-row tablet:items-start tablet:justify-between">
        <div className="flex flex-col gap-1">
          <h2
            id="drive-times-heading"
            className="text-base font-heading font-semibold text-heading"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            Drive times
          </h2>
          <p className="text-xs text-text-secondary">
            Google drive times between every pair of active pools. Manual
            overrides win over Google. Pairs with no row fall back to{" "}
            {DEFAULT_MINUTES} minutes.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRecalculate}
          disabled={recalcPending || activePools.length < 2}
          className="inline-flex items-center justify-center h-11 px-5 rounded-button border-2 border-button-outline text-button-outline font-bold text-sm transition-opacity duration-150 hover:opacity-80 active:scale-[0.98] disabled:opacity-40 disabled:cursor-default self-start"
        >
          {recalcPending ? "Recalculating…" : "Recalculate drive times"}
        </button>
      </header>

      <DriveTimeSettingsPanel
        maxFamilyPoolDriveMinutes={maxFamilyPoolDriveMinutes}
        driveTimeBufferMinutes={driveTimeBufferMinutes}
        onSave={onSaveSettings}
        isPending={isSettingsPending}
      />

      <div className="border-t border-border" />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-card border px-4 py-3 text-sm ${
            toast.kind === "warning"
              ? "border-danger text-danger bg-background"
              : "border-border text-text bg-surface-soft"
          }`}
        >
          {toast.message}
        </div>
      )}

      {failedPools.length > 0 && (
        <div className="flex flex-col gap-2">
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
                  className="inline-flex items-center justify-center min-h-[36px] px-3 rounded-full border border-danger text-danger text-xs font-semibold transition-opacity duration-150 hover:opacity-80 disabled:opacity-40 disabled:cursor-default"
                >
                  {pool.name}: Retry
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {loading ? (
        <p className="text-sm text-text-secondary">Loading drive times…</p>
      ) : loadError !== null ? (
        <p role="alert" className="text-sm text-danger">
          {loadError}
        </p>
      ) : activePools.length < 2 ? (
        <p className="text-sm text-text-secondary">
          Add at least two pools to see drive times.
        </p>
      ) : (
        <>
          {/* Desktop: table */}
          <div className="hidden tablet:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs font-semibold text-text-secondary uppercase tracking-wider">
                  <th className="py-2 pr-3">From</th>
                  <th className="py-2 pr-3">To</th>
                  <th className="py-2 pr-3 text-right">Minutes</th>
                  <th className="py-2 pr-3">Source</th>
                  <th className="py-2 pr-3">Computed</th>
                  <th className="py-2 pr-0 text-right"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={`${row.fromId}-${row.toId}`}
                    className="border-b border-border last:border-0"
                  >
                    <td className="py-2 pr-3 text-text">{row.fromName}</td>
                    <td className="py-2 pr-3 text-text">{row.toName}</td>
                    <td className="py-2 pr-3 text-right text-text tabular-nums">
                      {row.minutes}
                    </td>
                    <td className="py-2 pr-3">
                      <SourceBadge source={row.source} />
                    </td>
                    <td className="py-2 pr-3 text-text-secondary text-xs">
                      {formatComputedAt(row.computedAt)}
                    </td>
                    <td className="py-2 pr-0 text-right">
                      <div className="flex items-center gap-3 justify-end">
                        <button
                          type="button"
                          onClick={() => openOverride(row)}
                          className="text-xs font-semibold text-link hover:text-link-hover transition-colors duration-150"
                        >
                          {row.source === "manual" ? "Edit" : "Override"}
                        </button>
                        {row.source === "manual" && (
                          <button
                            type="button"
                            onClick={() => resetToGoogle(row)}
                            className="text-xs font-semibold text-text-secondary hover:text-text transition-colors duration-150"
                          >
                            Reset to Google
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone: cards */}
          <ul className="flex flex-col gap-2 tablet:hidden">
            {rows.map((row) => (
              <li
                key={`${row.fromId}-${row.toId}`}
                className="rounded-card border border-border bg-surface-soft p-3 flex flex-col gap-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-text truncate">
                      {row.fromName} → {row.toName}
                    </p>
                    <p className="text-xs text-text-secondary">
                      {formatComputedAt(row.computedAt)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-semibold text-text tabular-nums">
                      {row.minutes} min
                    </p>
                    <SourceBadge source={row.source} />
                  </div>
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  <button
                    type="button"
                    onClick={() => openOverride(row)}
                    className="text-xs font-semibold text-link hover:text-link-hover transition-colors duration-150"
                  >
                    {row.source === "manual" ? "Edit override" : "Override"}
                  </button>
                  {row.source === "manual" && (
                    <button
                      type="button"
                      onClick={() => resetToGoogle(row)}
                      className="text-xs font-semibold text-text-secondary hover:text-text transition-colors duration-150"
                    >
                      Reset to Google
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {override && (
        <OverrideDialog
          state={override}
          onInput={(value) =>
            setOverride((prev) =>
              prev === null ? prev : { ...prev, input: value, errorMessage: null },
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

function SourceBadge({ source }: { source: "google" | "manual" | "default" }) {
  const label =
    source === "google" ? "Google" : source === "manual" ? "Manual" : "Default";
  const classes =
    source === "manual"
      ? "border-accent text-accent"
      : source === "google"
        ? "border-border text-text-secondary"
        : "border-border text-text-secondary opacity-80";
  return (
    <span
      className={`inline-flex items-center justify-center text-[10px] font-bold uppercase tracking-wider rounded-full px-2 py-0.5 border ${classes}`}
    >
      {label}
    </span>
  );
}

function formatComputedAt(iso: string | null): string {
  if (iso === null) return "Default";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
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
      <div className="w-full max-w-[480px] bg-background rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4">
        <h2
          id="drive-time-override-title"
          className="font-heading text-xl text-heading"
        >
          Override drive time
        </h2>
        <p className="text-sm text-text-secondary">
          {state.fromName} → {state.toName}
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
            className="h-11 w-28 rounded-button border border-border bg-background px-3 text-base text-text focus:outline-none focus:border-text disabled:opacity-60"
          />
          <span className="text-[11px] text-text-secondary">
            Whole minutes from 0 to 60. Overrides win over Google.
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
              className="min-h-[44px] px-4 rounded-full border border-danger text-danger font-semibold disabled:opacity-60"
            >
              Clear override
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            disabled={state.submitting}
            className="min-h-[44px] px-4 rounded-full border border-border text-text font-semibold disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={state.submitting}
            className="min-h-[44px] px-4 rounded-full bg-accent text-on-accent font-bold disabled:opacity-60"
          >
            {state.submitting ? "Saving…" : "Save override"}
          </button>
        </div>
      </div>
    </div>
  );
}
