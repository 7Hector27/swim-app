"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type {
  Course,
  PatchStandardCutResponse,
  Sex,
  StandardsAdminAuditResponse,
  StandardsAdminCutCell,
  StandardsAdminGridResponse,
  StandardsAdminOrderConflict,
  StandardsAdminSetSummary,
  StandardSetAgeGroupSummary,
} from "@swim-app/shared";
import TimeInput from "@/components/TimeInput";
import type {
  FetchCoachStandardsGridResult,
  FetchCoachStandardsSetsResult,
} from "@/lib/api/coachStandards";

interface CoachStandardsContentProps {
  setsResult: FetchCoachStandardsSetsResult;
  gridResult: FetchCoachStandardsGridResult | null;
  activeSetId: string | null;
  activeCourse: Course;
  activeAgeGroupId: string | null;
  activeSex: Sex;
}

const COURSE_LABELS: Record<Course, string> = {
  scy: "SCY (yards)",
  scm: "SCM (meters)",
  lcm: "LCM (meters)",
};

const MONTH_FULL = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

function formatIsoDate(iso: string): string {
  const monthIdx = Number(iso.slice(5, 7)) - 1;
  const day = Number(iso.slice(8, 10));
  const year = iso.slice(0, 4);
  const month = MONTH_FULL[monthIdx] ?? "Jan";
  return `${month} ${day}, ${year}`;
}

function formatChangedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const month = MONTH_FULL[d.getMonth()] ?? "Jan";
  return `${month} ${d.getDate()}, ${d.getFullYear()}`;
}

export default function CoachStandardsContent(props: CoachStandardsContentProps) {
  if (!props.setsResult.ok) {
    return <ErrorState />;
  }
  if (props.setsResult.data.sets.length === 0) {
    return <EmptyState />;
  }
  const { setsResult: _setsResult, ...rest } = props;
  return <StandardsBody {...rest} sets={_setsResult.data.sets} />;
}

interface StandardsBodyProps extends Omit<CoachStandardsContentProps, "setsResult"> {
  sets: StandardsAdminSetSummary[];
}

function StandardsBody({
  sets,
  gridResult,
  activeSetId,
  activeCourse,
  activeAgeGroupId,
  activeSex,
}: StandardsBodyProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const activeSet =
    sets.find((set) => set.id === activeSetId) ?? sets[0]!;

  // Local, optimistically-updatable view of the grid so saves / resets
  // can flow back without a page refresh. Falls back to the server-
  // fetched payload on any filter change.
  const initialGrid = gridResult?.ok ? gridResult.data : null;
  const [grid, setGrid] = useState<StandardsAdminGridResponse | null>(initialGrid);
  useEffect(() => {
    setGrid(initialGrid);
  }, [initialGrid]);

  const [editingCutId, setEditingCutId] = useState<string | null>(null);
  const [historyCutId, setHistoryCutId] = useState<string | null>(null);

  const navigate = useCallback(
    (overrides: Partial<Record<"setId" | "course" | "ageGroupId" | "sex", string>>) => {
      const params = new URLSearchParams(searchParams?.toString() ?? "");
      for (const [key, value] of Object.entries(overrides)) {
        if (value === undefined) params.delete(key);
        else params.set(key, value);
      }
      const queryString = params.toString();
      router.push(queryString.length > 0 ? `${pathname}?${queryString}` : pathname);
    },
    [pathname, router, searchParams],
  );

  function handleSetChange(nextSetId: string) {
    // When the set changes, the current course / age group may not apply.
    // Reset those fields so the server can pick fresh defaults.
    const next = sets.find((set) => set.id === nextSetId);
    if (!next) return;
    const params = new URLSearchParams();
    params.set("setId", nextSetId);
    router.push(`${pathname}?${params.toString()}`);
  }

  function updateCellInPlace(updated: StandardsAdminCutCell) {
    setGrid((current) => {
      if (!current) return current;
      return {
        ...current,
        rows: current.rows.map((row) => {
          if (!row.cellsByLevelId[updated.id] && !row.cellsByLevelId[updated.levelId]) {
            return row;
          }
          const existingByLevel = Object.entries(row.cellsByLevelId).find(
            ([, cell]) => cell.id === updated.id,
          );
          if (!existingByLevel) return row;
          return {
            ...row,
            cellsByLevelId: {
              ...row.cellsByLevelId,
              [existingByLevel[0]]: updated,
            },
          };
        }),
      };
    });
  }

  const ageGroupOptions = activeSet.ageGroups;
  const activeAgeGroup: StandardSetAgeGroupSummary | undefined =
    ageGroupOptions.find((group) => group.id === activeAgeGroupId) ??
    ageGroupOptions[0];

  return (
    <div className="flex flex-col flex-1">
      <main className="flex-1 px-page py-8 pb-tab-safe tablet:py-12">
        <div className="mx-auto max-w-content flex flex-col gap-8">
          <Header activeSet={activeSet} />

          <SetPills
            sets={sets}
            activeSetId={activeSet.id}
            onSelect={handleSetChange}
          />

          <FilterBar
            activeSet={activeSet}
            activeCourse={activeCourse}
            activeAgeGroup={activeAgeGroup ?? null}
            activeSex={activeSex}
            onChangeCourse={(course) => navigate({ course })}
            onChangeAgeGroup={(ageGroupId) => navigate({ ageGroupId })}
            onChangeSex={(sex) => navigate({ sex })}
          />

          {grid !== null ? (
            <Grid
              data={grid}
              onEdit={(cell) => setEditingCutId(cell.id)}
              onShowHistory={(cell) => setHistoryCutId(cell.id)}
            />
          ) : (
            <EmptyCard>
              No cuts for this filter. Try a different course or age group.
            </EmptyCard>
          )}
        </div>
      </main>

      {editingCutId !== null && grid !== null && (
        <EditCutModal
          cutId={editingCutId}
          grid={grid}
          onClose={() => setEditingCutId(null)}
          onSaved={(updated) => {
            updateCellInPlace(updated);
            setEditingCutId(null);
          }}
          onViewHistory={(cell) => {
            // Close the edit modal before opening the drawer so there's
            // only one modal on screen at a time.
            setEditingCutId(null);
            setHistoryCutId(cell.id);
          }}
        />
      )}

      {historyCutId !== null && grid !== null && (
        <HistoryDrawer
          cutId={historyCutId}
          grid={grid}
          onClose={() => setHistoryCutId(null)}
          onReset={(updated) => {
            updateCellInPlace(updated);
            setHistoryCutId(null);
          }}
        />
      )}
    </div>
  );
}

// ── Header ───────────────────────────────────────────────────────────────────

function Header({ activeSet }: { activeSet: StandardsAdminSetSummary }) {
  return (
    <div className="flex flex-col gap-3">
      <Link
        href="/coach/times"
        className="text-xs font-semibold text-link hover:text-link-hover"
      >
        &lsaquo; Times &amp; cuts
      </Link>
      <div className="flex flex-col gap-1">
        <h1
          className="text-heading font-heading font-semibold text-3xl tablet:text-4xl"
          style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
        >
          Time standards
        </h1>
        <p className="text-sm text-text-secondary">
          Tap a cut to edit it. Every change is audited and takes effect
          everywhere cuts are used.
        </p>
        <p className="text-xs text-text-secondary">
          Valid {formatIsoDate(activeSet.validFrom)} to {formatIsoDate(activeSet.validTo)}
        </p>
      </div>
    </div>
  );
}

// ── Set pills ────────────────────────────────────────────────────────────────

function SetPills({
  sets,
  activeSetId,
  onSelect,
}: {
  sets: StandardsAdminSetSummary[];
  activeSetId: string;
  onSelect: (setId: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {sets.map((set) => {
        const selected = set.id === activeSetId;
        return (
          <button
            key={set.id}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(set.id)}
            className={
              selected
                ? "inline-flex items-center justify-center min-h-[44px] px-4 rounded-full text-sm font-semibold bg-button-primary-background text-button-primary-text transition-colors duration-150"
                : "inline-flex items-center justify-center min-h-[44px] px-4 rounded-full text-sm bg-surface-soft text-text-secondary hover:text-text transition-colors duration-150"
            }
          >
            {set.name}
          </button>
        );
      })}
    </div>
  );
}

// ── Filter bar ───────────────────────────────────────────────────────────────

function FilterBar({
  activeSet,
  activeCourse,
  activeAgeGroup,
  activeSex,
  onChangeCourse,
  onChangeAgeGroup,
  onChangeSex,
}: {
  activeSet: StandardsAdminSetSummary;
  activeCourse: Course;
  activeAgeGroup: StandardSetAgeGroupSummary | null;
  activeSex: Sex;
  onChangeCourse: (course: Course) => void;
  onChangeAgeGroup: (ageGroupId: string) => void;
  onChangeSex: (sex: Sex) => void;
}) {
  const selectClass =
    "min-h-[44px] rounded-lg border border-border bg-background text-text text-sm px-3 focus:outline focus:outline-2 focus:outline-focus-ring";

  return (
    <div className="grid grid-cols-2 gap-3 tablet:grid-cols-4">
      <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
        Course
        <select
          className={selectClass}
          value={activeCourse}
          onChange={(event) => onChangeCourse(event.target.value as Course)}
        >
          {activeSet.availableCourses.map((course) => (
            <option key={course} value={course}>
              {COURSE_LABELS[course]}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
        Age group
        <select
          className={selectClass}
          value={activeAgeGroup?.id ?? ""}
          onChange={(event) => onChangeAgeGroup(event.target.value)}
        >
          {activeSet.ageGroups.map((group) => (
            <option key={group.id} value={group.id}>
              {group.label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary col-span-2 tablet:col-span-2">
        Who
        <div className="grid grid-cols-2 gap-2">
          <SexPill
            label="Girls"
            selected={activeSex === "female"}
            onClick={() => onChangeSex("female")}
          />
          <SexPill
            label="Boys"
            selected={activeSex === "male"}
            onClick={() => onChangeSex("male")}
          />
        </div>
      </label>
    </div>
  );
}

function SexPill({
  label,
  selected,
  onClick,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={
        selected
          ? "inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg text-sm font-semibold bg-button-primary-background text-button-primary-text transition-colors duration-150"
          : "inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg text-sm bg-surface-soft text-text-secondary hover:text-text transition-colors duration-150"
      }
    >
      {label}
    </button>
  );
}

// ── Grid ─────────────────────────────────────────────────────────────────────

// A cell "differs from original" (visible marker) only when the current cut
// doesn't match the stashed original. After a reset the two values match
// and the marker is hidden — but `originalCutHundredths` stays non-null so
// the edit modal can still surface a "View history" link.
function isModified(cell: StandardsAdminCutCell): boolean {
  return (
    cell.originalCutHundredths !== null &&
    cell.originalCutHundredths !== cell.cutTimeHundredths
  );
}

function Grid({
  data,
  onEdit,
  onShowHistory,
}: {
  data: StandardsAdminGridResponse;
  onEdit: (cell: StandardsAdminCutCell) => void;
  onShowHistory: (cell: StandardsAdminCutCell) => void;
}) {
  if (data.rows.length === 0) {
    return <EmptyCard>No cuts loaded for this filter.</EmptyCard>;
  }
  const sexLabel = data.sex === "female" ? "Girls" : "Boys";
  const courseLabel = data.course.toUpperCase();
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2
          className="font-heading font-semibold text-xl text-heading"
          style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
        >
          {sexLabel} {data.ageGroup.label} &middot; {courseLabel}
        </h2>
        <span className="text-xs text-text-secondary">Tap a time to edit</span>
      </div>

      {/* Horizontal scroll on narrow phones so the fastest levels remain
          reachable. Desktop caps width via the parent container's
          max-w-content, so no extra desktop styling needed. */}
      <div className="overflow-x-auto bg-surface-soft rounded-card border border-border">
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="text-left font-semibold text-text-secondary text-xs px-4 py-3">
                Event
              </th>
              {data.levels.map((level) => (
                <th
                  key={level.id}
                  scope="col"
                  className="text-right font-semibold text-text-secondary text-xs px-3 py-3"
                >
                  {level.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => (
              <tr
                key={`${row.eventStroke}-${row.eventDistance}`}
                className="border-b border-border last:border-b-0"
              >
                <th
                  scope="row"
                  className="text-left font-semibold text-text text-sm px-4 py-3"
                >
                  {row.eventLabel}
                </th>
                {data.levels.map((level) => {
                  const cell = row.cellsByLevelId[level.id];
                  if (!cell) {
                    return (
                      <td
                        key={level.id}
                        className="text-right text-text-secondary text-sm px-3 py-3 tabular-nums"
                      >
                        &mdash;
                      </td>
                    );
                  }
                  return (
                    <td
                      key={level.id}
                      className="text-right text-sm px-3 py-3 tabular-nums"
                    >
                      <div className="flex items-center justify-end gap-1.5">
                        {isModified(cell) && (
                          <button
                            type="button"
                            onClick={() => onShowHistory(cell)}
                            aria-label={`Edit history for ${row.eventLabel} ${level.name}`}
                            className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-button-primary-background text-on-accent text-[10px] font-bold hover:opacity-90"
                            title="View edit history"
                          >
                            &bull;
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onEdit(cell)}
                          className="text-text font-medium hover:text-link focus:outline focus:outline-2 focus:outline-focus-ring rounded px-1"
                        >
                          {cell.cutTimeString}
                        </button>
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-text-secondary">
        Cuts must stay strictly faster from left to right. Changed cells show
        a marker &mdash; tap it for the original value and history.
      </p>
    </section>
  );
}

// ── Edit modal ───────────────────────────────────────────────────────────────

function findCellWithContext(
  grid: StandardsAdminGridResponse,
  cutId: string,
): { cell: StandardsAdminCutCell; eventLabel: string } | null {
  for (const row of grid.rows) {
    for (const cell of Object.values(row.cellsByLevelId)) {
      if (cell.id === cutId) return { cell, eventLabel: row.eventLabel };
    }
  }
  return null;
}

function EditCutModal({
  cutId,
  grid,
  onClose,
  onSaved,
  onViewHistory,
}: {
  cutId: string;
  grid: StandardsAdminGridResponse;
  onClose: () => void;
  onSaved: (updated: StandardsAdminCutCell) => void;
  onViewHistory: (cell: StandardsAdminCutCell) => void;
}) {
  const context = findCellWithContext(grid, cutId);
  const [value, setValue] = useState<number | null>(
    context?.cell.cutTimeHundredths ?? null,
  );
  const [reason, setReason] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    if (value === null || value <= 0) {
      setError("Enter a positive time.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/coach/standards/${cutId}`,
        {
          method: "PATCH",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            cutTimeHundredths: value,
            ...(reason.trim().length > 0 && { reason: reason.trim() }),
          }),
        },
      );
      if (response.status === 422) {
        const body = (await response.json()) as StandardsAdminOrderConflict;
        if (body.error === "order_violation") {
          const direction =
            body.direction === "slower-than-neighbour" ? "faster than" : "slower than";
          setError(
            `Must be ${direction} ${body.conflictLevelName} (${body.conflictCutString}).`,
          );
          return;
        }
        setError("Could not save. Try a different value.");
        return;
      }
      if (!response.ok) {
        setError("Could not save. Try again.");
        return;
      }
      const body = (await response.json()) as PatchStandardCutResponse;
      onSaved(body.cut);
    } catch {
      setError("Network error. Try again.");
    } finally {
      setSaving(false);
    }
  }

  if (!context) return null;

  return (
    <ModalShell title={`${context.eventLabel} \u00b7 ${context.cell.levelName}`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <TimeInput value={value} onChange={setValue} label="Cut time" size="lg" autoFocus />

        <label className="flex flex-col gap-1 text-xs font-semibold text-text-secondary">
          Reason (optional)
          <input
            type="text"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="e.g. Updated to match 2026-27 publication"
            className="min-h-[44px] rounded-lg border border-border bg-background text-text text-sm px-3 focus:outline focus:outline-2 focus:outline-focus-ring"
          />
        </label>

        {error !== null && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between gap-2">
          {/* The marker is gated on "current != original", so a cut that was
              edited then reset shows no marker on the grid — this link keeps
              the history reachable from the edit modal. */}
          {context.cell.originalCutHundredths !== null ? (
            <button
              type="button"
              onClick={() => onViewHistory(context.cell)}
              disabled={saving}
              className="text-xs font-semibold text-link hover:text-link-hover"
            >
              View history
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg text-sm font-semibold text-text-secondary hover:text-text"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-lg text-sm font-semibold bg-button-primary-background text-button-primary-text hover:opacity-90 disabled:opacity-60"
            >
              {saving ? "Saving\u2026" : "Save"}
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}

// ── History drawer ───────────────────────────────────────────────────────────

function HistoryDrawer({
  cutId,
  grid,
  onClose,
  onReset,
}: {
  cutId: string;
  grid: StandardsAdminGridResponse;
  onClose: () => void;
  onReset: (updated: StandardsAdminCutCell) => void;
}) {
  const context = findCellWithContext(grid, cutId);
  const [data, setData] = useState<StandardsAdminAuditResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch(
          `${process.env.NEXT_PUBLIC_API_URL}/coach/standards/${cutId}/audit`,
          { credentials: "include" },
        );
        if (!response.ok) {
          if (!cancelled) setLoadError("Could not load history.");
          return;
        }
        const body = (await response.json()) as StandardsAdminAuditResponse;
        if (!cancelled) setData(body);
      } catch {
        if (!cancelled) setLoadError("Network error loading history.");
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [cutId]);

  async function handleReset() {
    setResetting(true);
    setResetError(null);
    try {
      const response = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/coach/standards/${cutId}/reset`,
        { method: "POST", credentials: "include" },
      );
      if (response.status === 422) {
        const body = (await response.json()) as
          | StandardsAdminOrderConflict
          | { error: "no_edits" };
        if ("direction" in body) {
          const direction =
            body.direction === "slower-than-neighbour" ? "faster than" : "slower than";
          setResetError(
            `Reset blocked: original would be ${direction} ${body.conflictLevelName} (${body.conflictCutString}).`,
          );
          return;
        }
        setResetError("Nothing to reset.");
        return;
      }
      if (!response.ok) {
        setResetError("Could not reset.");
        return;
      }
      const body = (await response.json()) as PatchStandardCutResponse;
      onReset(body.cut);
    } catch {
      setResetError("Network error.");
    } finally {
      setResetting(false);
    }
  }

  if (!context) return null;
  const title = `${context.eventLabel} \u00b7 ${context.cell.levelName}`;

  return (
    <ModalShell title={title} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {loadError !== null && <p className="text-sm text-danger">{loadError}</p>}
        {data !== null && (
          <>
            <div className="flex flex-col gap-1 text-sm">
              <span className="text-xs text-text-secondary font-semibold">Current</span>
              <span className="text-base font-semibold tabular-nums">
                {data.cut.cutTimeString}
              </span>
            </div>
            {data.cut.originalCutString !== null && (
              <div className="flex flex-col gap-1 text-sm">
                <span className="text-xs text-text-secondary font-semibold">Original</span>
                <span className="text-base font-semibold tabular-nums">
                  {data.cut.originalCutString}
                </span>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <span className="text-xs text-text-secondary font-semibold">
                Edit history
              </span>
              {data.entries.length === 0 ? (
                <p className="text-sm text-text-secondary">No edits yet.</p>
              ) : (
                <ul className="flex flex-col gap-2 text-sm">
                  {data.entries.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex flex-col gap-0.5 rounded-lg border border-border px-3 py-2"
                    >
                      <span className="text-xs text-text-secondary">
                        {entry.actorName ?? "Unknown coach"} &middot;{" "}
                        {formatChangedAt(entry.changedAt)}
                      </span>
                      <span className="tabular-nums">
                        {entry.previousCutString} &rarr; {entry.newCutString}
                      </span>
                      {entry.reason !== null && (
                        <span className="text-xs text-text-secondary">
                          {entry.reason}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {resetError !== null && (
              <p className="text-sm text-danger" role="alert">
                {resetError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg text-sm font-semibold text-text-secondary hover:text-text"
              >
                Close
              </button>
              {isModified(data.cut) && (
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={resetting}
                  className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-lg text-sm font-semibold bg-button-primary-background text-button-primary-text hover:opacity-90 disabled:opacity-60"
                >
                  {resetting ? "Resetting\u2026" : "Reset to original"}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </ModalShell>
  );
}

// ── Shared pieces ────────────────────────────────────────────────────────────

function ModalShell({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  // Close on Escape so keyboard users can dismiss without hunting for Cancel.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      aria-modal="true"
      role="dialog"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-end tablet:items-center justify-center bg-black/40"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-card text-text-on-section rounded-t-card tablet:rounded-card p-5 flex flex-col gap-4 shadow-lg"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <h3
            className="text-heading font-heading font-semibold text-lg"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex items-center justify-center w-10 h-10 rounded-full text-text-secondary hover:text-text"
          >
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function EmptyCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-surface-soft rounded-card p-4 text-sm text-text-secondary">
      {children}
    </div>
  );
}

function ErrorState() {
  return (
    <div className="flex flex-col flex-1">
      <main className="flex-1 px-page py-12">
        <div className="mx-auto max-w-content flex flex-col gap-3">
          <h1
            className="text-heading font-heading font-semibold text-3xl"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            Time standards
          </h1>
          <p className="text-sm text-text-secondary">
            Could not load the standards. Refresh to try again.
          </p>
        </div>
      </main>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col flex-1">
      <main className="flex-1 px-page py-12">
        <div className="mx-auto max-w-content flex flex-col gap-3">
          <h1
            className="text-heading font-heading font-semibold text-3xl"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            Time standards
          </h1>
          <p className="text-sm text-text-secondary">
            No standards sets loaded yet.
          </p>
        </div>
      </main>
    </div>
  );
}
