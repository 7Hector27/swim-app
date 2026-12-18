"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import {
  DISTANCES_BY_COURSE,
  cutsForLevelsSet,
  cutsForQualifyingSet,
  formatDateRange,
  formatSwimTime,
  type CoachSwimmer,
  type Course,
  type CutLookup,
  type CutLookupKey,
  type MeetEntryResponse,
  type MeetSwimmerAgeGroupRow,
  type MeetWithSwimsResponse,
  type PbsBeforeMeetRow,
  type PersonalBest,
  type ResolvedSet,
  type StandardAgeGroup,
  type StandardSetDetail,
  type SwimStroke,
} from "@swim-app/shared";

import TimeInput from "@/components/TimeInput";

import { saveSwimmerBatch } from "./actions";

const COURSE_LABELS: Record<Course, string> = { scy: "SCY", scm: "SCM", lcm: "LCM" };
const STROKE_LABELS: Record<SwimStroke, string> = {
  free: "Free",
  back: "Back",
  breast: "Breast",
  fly: "Fly",
  im: "IM",
};
const STROKE_ORDER: readonly SwimStroke[] = ["free", "back", "breast", "fly", "im"];

// Look up a swimmer's age-group inside a set by the server-provided key.
// The server computes the key from the real birthDate against the meet's
// first day, so the client doesn't need to re-derive it from the coarser
// birthMonthYear.
function ageGroupFromKey(
  ageGroups: StandardAgeGroup[],
  key: string | null,
): StandardAgeGroup | null {
  if (key === null) return null;
  return ageGroups.find((group) => group.key === key) ?? null;
}

function newClientId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// A row the coach is editing for one swimmer. `savedSwimId` is set when the
// row corresponds to an already-saved swim at this meet — used to decide
// create vs. PATCH vs. DELETE when saving. `eventDistance` / `eventStroke`
// are null on a brand-new "+ Add event" row until the coach picks an event
// from the select; those rows block the Save button until picked.
interface EventRow {
  clientId: string;
  savedSwimId: string | null;
  eventDistance: number | null;
  eventStroke: SwimStroke | null;
  // null when empty or when the swim is a DQ with no measured time.
  timeHundredths: number | null;
  isDq: boolean;
  // Original state as of the last save, so we can detect edits vs. new rows
  // and build a precise PATCH/DELETE/batch payload. All four are null on
  // brand-new rows (nothing to diff against yet).
  originalTimeHundredths: number | null;
  originalIsDq: boolean;
  originalEventDistance: number | null;
  originalEventStroke: SwimStroke | null;
}

type SwimmerState = {
  rows: EventRow[];
  // Rows removed by the coach; present only for already-saved swims so the
  // save path can DELETE them. New rows that are then removed just disappear.
  deletedSavedIds: string[];
};

interface CoachEnterTimesContentProps {
  meet: MeetWithSwimsResponse;
  swimmers: CoachSwimmer[];
  entries: MeetEntryResponse[];
  standardSet: StandardSetDetail;
  pbsBefore: PbsBeforeMeetRow[];
  swimmerAgeGroups: MeetSwimmerAgeGroupRow[];
}

// ── Pure helpers (also exported for testing in the future) ──────────────────

// The `ResolvedSet` shape the shared cut logic expects. Built once per set.
function resolveSet(set: StandardSetDetail): ResolvedSet {
  return {
    id: set.id,
    key: set.key,
    kind: set.kind,
    levels: set.levels.map((level) => ({
      id: level.id,
      name: level.name,
      displayOrder: level.displayOrder,
    })),
    ageGroups: set.ageGroups.map((group) => ({
      id: group.id,
      key: group.key,
      label: group.label,
      minAge: group.minAge,
      maxAge: group.maxAge,
    })),
  };
}

function buildCutLookup(set: StandardSetDetail): CutLookup {
  const map = new Map<string, number>();
  const makeKey = (key: CutLookupKey): string =>
    `${key.ageGroupId}|${key.eventDistance}|${key.eventStroke}|${key.course}|${key.sex}|${key.levelId}`;
  for (const cut of set.cuts) {
    map.set(
      makeKey({
        ageGroupId: cut.ageGroupId,
        eventDistance: cut.eventDistance,
        eventStroke: cut.eventStroke,
        course: cut.course,
        sex: cut.sex,
        levelId: cut.levelId,
      }),
      cut.cutTimeHundredths,
    );
  }
  return { get: (key) => map.get(makeKey(key)) };
}

// How we present a time delta on a chip.
function formatDelta(hundredths: number): string {
  const abs = Math.abs(hundredths);
  if (abs >= 6000) return formatSwimTime(abs);
  return (abs / 100).toFixed(2);
}

// ── Main ────────────────────────────────────────────────────────────────────

export default function CoachEnterTimesContent({
  meet,
  swimmers,
  entries,
  standardSet,
  pbsBefore,
  swimmerAgeGroups,
}: CoachEnterTimesContentProps) {
  const router = useRouter();

  const resolvedSet = useMemo(() => resolveSet(standardSet), [standardSet]);
  const cutLookup = useMemo(() => buildCutLookup(standardSet), [standardSet]);

  // Server-computed age-group key per swimmer, scoped to this meet's set and
  // startDate. Null for swimmers whose age on the meet's first day lands
  // outside every bracket.
  const ageGroupKeyBySwimmer = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const row of swimmerAgeGroups) map.set(row.swimmerId, row.ageGroupKey);
    return map;
  }, [swimmerAgeGroups]);

  // Swimmer lookup by id (full CoachSwimmer, so we have first/last/sex/dob).
  const swimmerById = useMemo(() => {
    const map = new Map<string, CoachSwimmer>();
    for (const swimmer of swimmers) map.set(swimmer.id, swimmer);
    return map;
  }, [swimmers]);

  // PBs-before-meet per swimmer, pre-indexed by (event, stroke, course).
  const pbsBySwimmer = useMemo(() => {
    const map = new Map<string, Map<string, PersonalBest>>();
    for (const row of pbsBefore) {
      const byEvent = new Map<string, PersonalBest>();
      for (const pb of row.personalBests) {
        byEvent.set(`${pb.eventDistance}|${pb.eventStroke}|${pb.course}`, pb);
      }
      map.set(row.swimmerId, byEvent);
    }
    return map;
  }, [pbsBefore]);

  // Pre-group saved swims at this meet by swimmer.
  const swimsAtMeet = meet.swims;
  const savedBySwimmer = useMemo(() => {
    const map = new Map<string, typeof swimsAtMeet>();
    for (const swim of swimsAtMeet) {
      const list = map.get(swim.swimmerId) ?? [];
      list.push(swim);
      map.set(swim.swimmerId, list);
    }
    return map;
  }, [swimsAtMeet]);

  // Ordered swimmer list for the pill strip: entered-but-not-yet-swum first
  // (those are the "still to enter"), then entered-with-swims (done), then
  // anyone-with-swims-not-on-entries at the end. Falls back to entries order.
  const orderedSwimmerIds = useMemo(() => {
    const entered = entries.map((entry) => entry.swimmerId);
    const enteredSet = new Set(entered);
    const extras: string[] = [];
    for (const swim of meet.swims) {
      if (!enteredSet.has(swim.swimmerId) && !extras.includes(swim.swimmerId)) {
        extras.push(swim.swimmerId);
      }
    }
    return [...entered, ...extras].filter((id) => swimmerById.has(id));
  }, [entries, meet.swims, swimmerById]);

  const notEnteredIds = useMemo(
    () => orderedSwimmerIds.filter((id) => !savedBySwimmer.has(id)),
    [orderedSwimmerIds, savedBySwimmer],
  );
  const enteredIds = useMemo(
    () => orderedSwimmerIds.filter((id) => savedBySwimmer.has(id)),
    [orderedSwimmerIds, savedBySwimmer],
  );

  // ?swimmer=<id> deep-links to one swimmer (used by the results page's Edit
  // buttons and Still-to-enter list). ?mode=edit flips the save flow to
  // "Save changes" + route back to the results page after save.
  const searchParams = useSearchParams();
  const requestedSwimmerId = searchParams?.get("swimmer") ?? null;
  const mode: "edit" | "entry" =
    searchParams?.get("mode") === "edit" ? "edit" : "entry";

  // Per-swimmer edit state. Keyed by swimmer id; initialized lazily on first
  // selection so swimmers the coach never touches don't allocate state.
  const [stateById, setStateById] = useState<Map<string, SwimmerState>>(new Map());
  // Which swimmer is on screen. Prefers the ?swimmer= param when it's a
  // valid id in the strip; falls back to the first not-entered swimmer
  // (entry flow) or any swimmer with saved results.
  const [activeId, setActiveId] = useState<string | null>(() => {
    if (requestedSwimmerId && orderedSwimmerIds.includes(requestedSwimmerId)) {
      return requestedSwimmerId;
    }
    return notEnteredIds[0] ?? enteredIds[0] ?? null;
  });
  // Ref on the currently-active pill button so we can scroll it into the
  // horizontal pill strip on mount when the deep link lands mid-list.
  const activePillRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!activePillRef.current) return;
    activePillRef.current.scrollIntoView({
      behavior: "auto",
      block: "nearest",
      inline: "center",
    });
  }, [activeId]);
  const [showAddSwimmer, setShowAddSwimmer] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [isSaving, startSaving] = useTransition();

  function initStateFor(swimmerId: string): SwimmerState {
    const saved = savedBySwimmer.get(swimmerId) ?? [];
    const rows: EventRow[] = saved.map((swim) => ({
      clientId: newClientId(),
      savedSwimId: swim.id,
      eventDistance: swim.eventDistance,
      eventStroke: swim.eventStroke,
      timeHundredths: swim.timeHundredths,
      isDq: swim.isDq,
      originalTimeHundredths: swim.timeHundredths,
      originalIsDq: swim.isDq,
      originalEventDistance: swim.eventDistance,
      originalEventStroke: swim.eventStroke,
    }));
    return { rows, deletedSavedIds: [] };
  }

  function ensureState(swimmerId: string): SwimmerState {
    const existing = stateById.get(swimmerId);
    if (existing) return existing;
    const next = initStateFor(swimmerId);
    setStateById((prev) => {
      if (prev.has(swimmerId)) return prev;
      const copy = new Map(prev);
      copy.set(swimmerId, next);
      return copy;
    });
    return next;
  }

  const activeSwimmer = activeId ? swimmerById.get(activeId) ?? null : null;
  const activeState: SwimmerState =
    activeId !== null
      ? stateById.get(activeId) ?? initStateFor(activeId)
      : { rows: [], deletedSavedIds: [] };

  // Make sure the active swimmer has state in the map (so edits are stable).
  useEffect(() => {
    if (activeId !== null && !stateById.has(activeId)) {
      setStateById((prev) => {
        if (prev.has(activeId)) return prev;
        const copy = new Map(prev);
        copy.set(activeId, initStateFor(activeId));
        return copy;
      });
    }
    // initStateFor depends on savedBySwimmer; we deliberately don't
    // reinitialize when saved data changes (that happens on router.refresh
    // after save, which we handle by moving to the next swimmer).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  // Dirty check: any swimmer with a non-empty row list, a row whose time
  // or DQ differs from its original, or any deleted-saved entry.
  const hasUnsaved = useMemo(() => {
    for (const [, state] of stateById) {
      if (state.deletedSavedIds.length > 0) return true;
      for (const row of state.rows) {
        if (row.savedSwimId === null) return true; // new row
        if (row.timeHundredths !== row.originalTimeHundredths) return true;
        if (row.isDq !== row.originalIsDq) return true;
      }
    }
    return false;
  }, [stateById]);

  // Warn on unload with unsaved edits. Covers tab close + refresh.
  useEffect(() => {
    function handler(event: BeforeUnloadEvent): void {
      if (!hasUnsaved) return;
      event.preventDefault();
      // Modern browsers ignore the returned string but still show a prompt.
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [hasUnsaved]);

  // Entered-progress count: entries list (Y) vs. swimmers with ≥1 saved swim (X).
  const totalEntered = enteredIds.length;
  const totalEntries = entries.length;
  const progressPercent =
    totalEntries === 0 ? 0 : Math.min(100, Math.round((totalEntered / totalEntries) * 100));

  function patchActive(mutator: (state: SwimmerState) => SwimmerState): void {
    if (activeId === null) return;
    setStateById((prev) => {
      const current = prev.get(activeId) ?? initStateFor(activeId);
      const next = mutator(current);
      if (next === current) return prev;
      const copy = new Map(prev);
      copy.set(activeId, next);
      return copy;
    });
  }

  function handleAddEvent(): void {
    patchActive((state) => ({
      ...state,
      rows: [
        ...state.rows,
        {
          clientId: newClientId(),
          savedSwimId: null,
          eventDistance: null,
          eventStroke: null,
          timeHundredths: null,
          isDq: false,
          originalTimeHundredths: null,
          originalIsDq: false,
          originalEventDistance: null,
          originalEventStroke: null,
        },
      ],
    }));
  }

  function handleEditRow(clientId: string, next: Partial<EventRow>): void {
    patchActive((state) => ({
      ...state,
      rows: state.rows.map((row) => (row.clientId === clientId ? { ...row, ...next } : row)),
    }));
  }

  function handleRemoveRow(clientId: string): void {
    patchActive((state) => {
      const row = state.rows.find((r) => r.clientId === clientId);
      if (!row) return state;
      const nextRows = state.rows.filter((r) => r.clientId !== clientId);
      const nextDeleted =
        row.savedSwimId === null
          ? state.deletedSavedIds
          : [...state.deletedSavedIds, row.savedSwimId];
      return { rows: nextRows, deletedSavedIds: nextDeleted };
    });
  }

  function selectSwimmer(swimmerId: string): void {
    ensureState(swimmerId);
    setActiveId(swimmerId);
    setBannerError(null);
  }

  // Candidate swimmers to add via the "add swimmer not on the list" affordance.
  const addableSwimmers = useMemo(
    () =>
      swimmers
        .filter((swimmer) => !orderedSwimmerIds.includes(swimmer.id))
        .sort((a, b) => {
          const last = a.lastName.localeCompare(b.lastName);
          if (last !== 0) return last;
          return a.firstName.localeCompare(b.firstName);
        }),
    [swimmers, orderedSwimmerIds],
  );

  function handleSaveAndNext(): void {
    if (activeId === null) return;
    setBannerError(null);
    const state = stateById.get(activeId) ?? initStateFor(activeId);

    // Build create / patch / delete batches.
    const creates: Array<{
      eventDistance: number;
      eventStroke: SwimStroke;
      course: Course;
      timeString: string | undefined;
      isDq: boolean;
    }> = [];
    const patches: Array<{
      swimId: string;
      timeString: string | undefined;
      isDq: boolean;
      eventDistance?: number;
      eventStroke?: SwimStroke;
    }> = [];
    const deletes: string[] = [...state.deletedSavedIds];

    for (const row of state.rows) {
      // The row-level hint blocks the Save button on empty-event rows
      // already — this is a defense-in-depth bail-out so a malformed state
      // can't slip into the server payload.
      if (row.eventDistance === null || row.eventStroke === null) {
        setBannerError("Pick an event for every new row before saving.");
        return;
      }
      const eventDistance = row.eventDistance;
      const eventStroke = row.eventStroke;
      const timeString =
        row.timeHundredths === null ? undefined : formatSwimTime(row.timeHundredths);
      if (!row.isDq && row.timeHundredths === null) {
        setBannerError(
          `Enter a time for ${eventDistance} ${STROKE_LABELS[eventStroke]} or mark it DQ.`,
        );
        return;
      }
      if (row.savedSwimId === null) {
        creates.push({
          eventDistance,
          eventStroke,
          course: meet.course,
          timeString,
          isDq: row.isDq,
        });
      } else {
        const eventChanged =
          eventDistance !== row.originalEventDistance ||
          eventStroke !== row.originalEventStroke;
        const timeChanged = row.timeHundredths !== row.originalTimeHundredths;
        const dqChanged = row.isDq !== row.originalIsDq;
        if (eventChanged || timeChanged || dqChanged) {
          patches.push({
            swimId: row.savedSwimId,
            timeString,
            isDq: row.isDq,
            ...(eventChanged && {
              eventDistance,
              eventStroke,
            }),
          });
        }
      }
    }

    startSaving(async () => {
      const result = await saveSwimmerBatch({
        meetId: meet.id,
        swimmerId: activeId,
        creates,
        patches,
        deletes,
      });
      if (result.status === "error") {
        setBannerError(result.message);
        return;
      }
      // Clear this swimmer's local state; the next refresh will reseed it
      // from fresh server data.
      setStateById((prev) => {
        const copy = new Map(prev);
        copy.delete(activeId);
        return copy;
      });
      // Edit mode (coming from a swimmer card on the results page): the
      // coach came in to fix one swimmer's entries, so take them back to
      // the results page after save. Entry flow (no mode): advance to the
      // next not-entered swimmer so the coach can march through the roster.
      if (mode === "edit") {
        router.push(`/coach/meets/${meet.id}`);
        return;
      }
      const stillUnentered = notEnteredIds.filter((id) => id !== activeId);
      const next = stillUnentered[0] ?? null;
      setActiveId(next);
      router.refresh();
    });
  }

  // ── Render ───────────────────────────────────────────────────────────────

  if (orderedSwimmerIds.length === 0 && addableSwimmers.length === 0) {
    return (
      <div className="flex flex-col flex-1">
        <main className="flex-1 px-page py-16">
          <div className="mx-auto max-w-content desktop:max-w-[720px] flex flex-col gap-6">
            <Link href={`/coach/meets/${meet.id}`} className="text-sm text-link hover:text-link-hover">
              ‹ {meet.name}
            </Link>
            <p className="text-sm text-text-secondary">No swimmers available to enter yet.</p>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1">
      <main className="flex-1 px-page py-8 tablet:py-16">
        <div className="mx-auto max-w-content desktop:max-w-[720px] flex flex-col gap-6">
          <div className="flex flex-col gap-3">
            <Link
              href={`/coach/meets/${meet.id}`}
              className="text-sm text-link hover:text-link-hover"
            >
              ‹ Back to meet
            </Link>
            <div className="flex flex-col gap-1">
              <h1
                className="text-heading font-heading font-semibold text-3xl break-words"
                style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
              >
                {meet.name}
              </h1>
              <p className="text-sm text-text-secondary">
                {formatDateRange(meet.startDate, meet.endDate)} · {COURSE_LABELS[meet.course]}
              </p>
            </div>
            {totalEntries > 0 && (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between text-xs text-text-secondary">
                  <span className="font-semibold text-text">
                    {totalEntered} of {totalEntries} swimmers entered
                  </span>
                  <span>
                    {totalEntries - totalEntered} {totalEntries - totalEntered === 1 ? "left" : "left"}
                  </span>
                </div>
                <div className="relative h-2 rounded-full bg-surface-soft overflow-hidden">
                  <div
                    className="absolute inset-y-0 left-0 bg-button-primary-background"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          <SwimmerStrip
            orderedIds={orderedSwimmerIds}
            notEnteredIds={notEnteredIds}
            activeId={activeId}
            swimmerById={swimmerById}
            onSelect={selectSwimmer}
            onAddSwimmer={() => setShowAddSwimmer(true)}
            canAddSwimmer={addableSwimmers.length > 0}
            activePillRef={activePillRef}
          />

          {showAddSwimmer && (
            <AddSwimmerPicker
              addable={addableSwimmers}
              onCancel={() => setShowAddSwimmer(false)}
              onPick={(swimmerId) => {
                setShowAddSwimmer(false);
                selectSwimmer(swimmerId);
              }}
            />
          )}

          {activeSwimmer !== null && activeId !== null ? (
            <SwimmerPanel
              swimmer={activeSwimmer}
              rows={activeState.rows}
              meetCourse={meet.course}
              ageGroupKey={ageGroupKeyBySwimmer.get(activeId) ?? null}
              resolvedSet={resolvedSet}
              cutLookup={cutLookup}
              pbForEvent={pbsBySwimmer.get(activeId) ?? new Map()}
              onEdit={handleEditRow}
              onRemove={handleRemoveRow}
              onAddEvent={handleAddEvent}
            />
          ) : (
            <p className="text-sm text-text-secondary">
              All entered swimmers have at least one swim saved. Tap one to edit, or add a swimmer.
            </p>
          )}

          {bannerError !== null && (
            <p role="alert" className="text-sm text-danger">
              {bannerError}
            </p>
          )}

          {activeId !== null && (
            <div className="flex flex-col gap-2 desktop:flex-row-reverse desktop:items-center desktop:justify-between">
              <button
                type="button"
                onClick={handleSaveAndNext}
                disabled={
                  isSaving ||
                  (activeState.rows.length === 0 &&
                    activeState.deletedSavedIds.length === 0) ||
                  activeState.rows.some(
                    (row) => row.eventDistance === null || row.eventStroke === null,
                  )
                }
                className="inline-flex items-center justify-center w-full desktop:w-auto px-6 min-h-12 font-bold text-sm rounded-button bg-button-primary-background text-button-primary-text disabled:opacity-60"
              >
                {isSaving
                  ? "Saving…"
                  : mode === "edit"
                    ? "Save changes"
                    : "Save, next swimmer"}
              </button>
              <p className="text-xs text-text-secondary text-center desktop:text-left">
                PBs and cuts update as you type. Nothing saves until you tap Save.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

// ── Swimmer strip (pills) ───────────────────────────────────────────────────

interface SwimmerStripProps {
  orderedIds: string[];
  notEnteredIds: string[];
  activeId: string | null;
  swimmerById: Map<string, CoachSwimmer>;
  onSelect: (swimmerId: string) => void;
  onAddSwimmer: () => void;
  canAddSwimmer: boolean;
  // The active pill's DOM node — the parent uses this to scroll it into
  // the horizontal strip when a deep link lands mid-list.
  activePillRef: React.MutableRefObject<HTMLButtonElement | null>;
}

function SwimmerStrip({
  orderedIds,
  notEnteredIds,
  activeId,
  swimmerById,
  onSelect,
  onAddSwimmer,
  canAddSwimmer,
  activePillRef,
}: SwimmerStripProps) {
  const notEnteredSet = useMemo(() => new Set(notEnteredIds), [notEnteredIds]);
  // Not-entered first, then entered.
  const ordered = useMemo(() => {
    const notEntered: string[] = [];
    const entered: string[] = [];
    for (const id of orderedIds) {
      if (notEnteredSet.has(id)) notEntered.push(id);
      else entered.push(id);
    }
    return [...notEntered, ...entered];
  }, [orderedIds, notEnteredSet]);

  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-semibold text-text">Still to enter</span>
      <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
        {ordered.map((swimmerId) => {
          const swimmer = swimmerById.get(swimmerId);
          if (!swimmer) return null;
          const isActive = activeId === swimmerId;
          const isDone = !notEnteredSet.has(swimmerId);
          const baseClasses =
            "inline-flex items-center gap-1.5 px-3.5 min-h-11 text-xs font-semibold rounded-full border whitespace-nowrap";
          const activeClasses = isActive
            ? "bg-button-primary-background border-button-primary-background text-button-primary-text"
            : isDone
              ? "bg-surface-soft border-border text-text-secondary"
              : "bg-background border-border text-text";
          return (
            <button
              key={swimmerId}
              type="button"
              aria-pressed={isActive}
              ref={isActive ? activePillRef : undefined}
              onClick={() => onSelect(swimmerId)}
              className={`${baseClasses} ${activeClasses}`}
            >
              <span>{swimmer.firstName}</span>
              {isDone && <span aria-hidden="true">✓</span>}
            </button>
          );
        })}
        {canAddSwimmer && (
          <button
            type="button"
            onClick={onAddSwimmer}
            className="inline-flex items-center justify-center px-3.5 min-h-11 text-xs font-semibold rounded-full border border-dashed border-border text-text-secondary whitespace-nowrap"
          >
            + Add swimmer
          </button>
        )}
      </div>
    </div>
  );
}

// Swimmer picker shown when "+ Add swimmer" is tapped. Lists swimmers not
// on the entry roster; selecting one makes them active (added to the strip).
function AddSwimmerPicker({
  addable,
  onCancel,
  onPick,
}: {
  addable: CoachSwimmer[];
  onCancel: () => void;
  onPick: (swimmerId: string) => void;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-card border border-border bg-background p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold text-text">Add swimmer</h2>
        <button
          type="button"
          onClick={onCancel}
          className="text-xs font-semibold text-link hover:text-link-hover min-h-11 px-1"
        >
          Cancel
        </button>
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {addable.map((swimmer) => (
          <li key={swimmer.id}>
            <button
              type="button"
              onClick={() => onPick(swimmer.id)}
              className="flex items-center gap-3 w-full min-h-12 text-sm text-text text-left"
            >
              <span className="flex-1">
                {swimmer.firstName} {swimmer.lastName}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── One swimmer's event rows ────────────────────────────────────────────────

interface SwimmerPanelProps {
  swimmer: CoachSwimmer;
  rows: EventRow[];
  meetCourse: Course;
  ageGroupKey: string | null;
  resolvedSet: ResolvedSet;
  cutLookup: CutLookup;
  pbForEvent: Map<string, PersonalBest>;
  onEdit: (clientId: string, next: Partial<EventRow>) => void;
  onRemove: (clientId: string) => void;
  onAddEvent: () => void;
}

function SwimmerPanel({
  swimmer,
  rows,
  meetCourse,
  ageGroupKey,
  resolvedSet,
  cutLookup,
  pbForEvent,
  onEdit,
  onRemove,
  onAddEvent,
}: SwimmerPanelProps) {
  const ageGroup = useMemo(
    () => ageGroupFromKey(resolvedSet.ageGroups, ageGroupKey),
    [resolvedSet.ageGroups, ageGroupKey],
  );

  const ageGroupLabel =
    ageGroup !== null
      ? `${swimmer.sex === "female" ? "Girls" : "Boys"} ${ageGroup.label}`
      : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2
          className="font-heading font-semibold text-xl text-heading"
          style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
        >
          {swimmer.firstName}'s swims
        </h2>
        {ageGroupLabel !== null && (
          <span className="text-xs text-text-secondary">{ageGroupLabel}</span>
        )}
      </div>
      <div className="flex flex-col gap-3 rounded-card border border-border bg-background p-4">
        {rows.length === 0 ? (
          <p className="text-sm text-text-secondary">
            No events yet. Tap "Add event" below.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {rows.map((row) => (
              <li key={row.clientId} className="py-3 first:pt-0 last:pb-0">
                <EventRowView
                  row={row}
                  rows={rows}
                  swimmer={swimmer}
                  meetCourse={meetCourse}
                  ageGroup={ageGroup}
                  resolvedSet={resolvedSet}
                  cutLookup={cutLookup}
                  pbForEvent={pbForEvent}
                  onEdit={onEdit}
                  onRemove={onRemove}
                />
              </li>
            ))}
          </ul>
        )}

        <AddEventButton
          course={meetCourse}
          existing={rows.flatMap((row) =>
            row.eventDistance !== null && row.eventStroke !== null
              ? [{ distance: row.eventDistance, stroke: row.eventStroke }]
              : [],
          )}
          onAdd={onAddEvent}
        />
      </div>
    </div>
  );
}

// ── Event row (one event entry, with time input, DQ, chips) ─────────────────

interface EventRowViewProps {
  row: EventRow;
  rows: EventRow[];
  swimmer: CoachSwimmer;
  meetCourse: Course;
  ageGroup: StandardAgeGroup | null;
  resolvedSet: ResolvedSet;
  cutLookup: CutLookup;
  pbForEvent: Map<string, PersonalBest>;
  onEdit: (clientId: string, next: Partial<EventRow>) => void;
  onRemove: (clientId: string) => void;
}

interface Chip {
  tone: "info" | "success" | "accent" | "muted" | "warning";
  label: string;
  bold?: boolean;
}

function chipClass(tone: Chip["tone"], bold?: boolean): string {
  const weight = bold === true ? "font-semibold" : "";
  switch (tone) {
    case "success":
      return `inline-flex items-center px-2.5 py-1 rounded-full text-xs bg-success/15 text-success ${weight}`;
    case "accent":
      return `inline-flex items-center px-2.5 py-1 rounded-full text-xs bg-button-primary-background text-button-primary-text ${weight}`;
    case "warning":
      return `inline-flex items-center px-2.5 py-1 rounded-full text-xs bg-warning/15 text-warning ${weight}`;
    case "muted":
      return `inline-flex items-center px-2.5 py-1 rounded-full text-xs bg-surface-soft text-text-secondary ${weight}`;
    case "info":
    default:
      return `inline-flex items-center px-2.5 py-1 rounded-full text-xs bg-surface-soft text-text ${weight}`;
  }
}

function EventRowView({
  row,
  rows,
  swimmer,
  meetCourse,
  ageGroup,
  resolvedSet,
  cutLookup,
  pbForEvent,
  onEdit,
  onRemove,
}: EventRowViewProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Only rows with a picked event participate in the "existing events for
  // this swimmer" set — an unpicked row shouldn't disable any option in
  // another row's select.
  const otherEvents = useMemo(
    () =>
      rows.flatMap((other) =>
        other.clientId !== row.clientId &&
        other.eventDistance !== null &&
        other.eventStroke !== null
          ? [{ distance: other.eventDistance, stroke: other.eventStroke }]
          : [],
      ),
    [rows, row.clientId],
  );
  // A saved row counts as "unsaved" once any of its user-editable fields
  // diverges from what the server last confirmed. New rows (no savedSwimId)
  // are always unsaved by definition and get their own "New" marker.
  const isDirty =
    row.savedSwimId !== null &&
    (row.timeHundredths !== row.originalTimeHundredths ||
      row.isDq !== row.originalIsDq ||
      row.eventDistance !== row.originalEventDistance ||
      row.eventStroke !== row.originalEventStroke);
  const hasEvent = row.eventDistance !== null && row.eventStroke !== null;
  const pbBefore = hasEvent
    ? pbForEvent.get(`${row.eventDistance}|${row.eventStroke}|${meetCourse}`) ?? null
    : null;

  const chips: Chip[] = [];

  if (row.isDq) {
    chips.push({ tone: "warning", label: "Disqualified · doesn't count" });
  } else if (hasEvent && row.timeHundredths !== null) {
    const eventDistance = row.eventDistance as number;
    const eventStroke = row.eventStroke as SwimStroke;
    // PB vs. going-in chip.
    if (pbBefore === null) {
      chips.push({ tone: "info", label: "First time swum" });
    } else if (row.timeHundredths < pbBefore.timeHundredths) {
      chips.push({
        tone: "success",
        bold: true,
        label: `New PB, down ${formatDelta(pbBefore.timeHundredths - row.timeHundredths)}`,
      });
    } else if (row.timeHundredths > pbBefore.timeHundredths) {
      chips.push({
        tone: "muted",
        label: `Up ${formatDelta(row.timeHundredths - pbBefore.timeHundredths)} · PB stays ${pbBefore.timeString}`,
      });
    } else {
      chips.push({ tone: "muted", label: `Matches PB ${pbBefore.timeString}` });
    }

    // Standards: levels vs. qualifying, using the meet's set only. Age group
    // is server-computed from the real birthDate against the meet's first
    // day, passed in by the parent panel.
    if (ageGroup !== null) {
      const common = {
        pbHundredths: row.timeHundredths,
        ageGroup,
        eventDistance,
        eventStroke,
        course: meetCourse,
        sex: swimmer.sex,
        set: resolvedSet,
        cuts: cutLookup,
      };
      if (resolvedSet.kind === "levels") {
        const result = cutsForLevelsSet(common);
        const previousBest =
          pbBefore !== null
            ? cutsForLevelsSet({ ...common, pbHundredths: pbBefore.timeHundredths })
            : null;
        const previousOrder = previousBest?.reached?.displayOrder ?? 0;
        const reachedOrder = result.reached?.displayOrder ?? 0;
        if (result.reached !== null && reachedOrder > previousOrder) {
          chips.push({
            tone: "accent",
            bold: true,
            label: `New ${result.reached.name} cut`,
          });
        }
        if (result.next !== null) {
          chips.push({
            tone: "info",
            label: `${result.next.secondsAway.toFixed(2)} s to ${result.next.level.name}`,
          });
        }
      } else {
        const result = cutsForQualifyingSet(common);
        if (result.qualified && result.cut !== null) {
          const previousBest =
            pbBefore !== null
              ? cutsForQualifyingSet({ ...common, pbHundredths: pbBefore.timeHundredths })
              : null;
          if (previousBest === null || !previousBest.qualified) {
            chips.push({ tone: "accent", bold: true, label: `${result.cut.level.name} qualified` });
          } else {
            chips.push({ tone: "muted", label: `${result.cut.level.name} qualified` });
          }
        } else if (result.cut !== null && result.secondsAway !== null) {
          chips.push({
            tone: "info",
            label: `${result.secondsAway.toFixed(2)} s to ${result.cut.level.name}`,
          });
        }
      }
    }
  }

  function handleDqToggle(): void {
    const next = !row.isDq;
    onEdit(row.clientId, { isDq: next });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3">
        <EventSelect
          course={meetCourse}
          value={
            hasEvent
              ? {
                  distance: row.eventDistance as number,
                  stroke: row.eventStroke as SwimStroke,
                }
              : null
          }
          existing={otherEvents}
          ariaLabel={`Event for row ${row.clientId}`}
          onChange={(next) =>
            onEdit(row.clientId, {
              eventDistance: next.distance,
              eventStroke: next.stroke,
            })
          }
        />
        <div className="flex items-center gap-2 flex-wrap justify-end pt-1">
          {pbBefore !== null && (
            <span className="text-xs text-text-secondary tabular-nums whitespace-nowrap">
              PB going in {pbBefore.timeString}
            </span>
          )}
          {row.savedSwimId === null ? (
            <span className="text-[10px] uppercase tracking-wide font-semibold text-link">
              New
            </span>
          ) : isDirty ? (
            <span className="text-[10px] uppercase tracking-wide font-semibold text-warning">
              Unsaved
            </span>
          ) : (
            <span className="text-[10px] uppercase tracking-wide font-semibold text-text-secondary">
              Saved
            </span>
          )}
        </div>
      </div>
      {!hasEvent && (
        <p className="text-xs text-text-secondary">
          Pick an event to save this swim.
        </p>
      )}
      <div className="flex items-end gap-3 flex-wrap">
        <TimeInput
          size="lg"
          label=""
          value={row.timeHundredths}
          disabled={row.isDq && row.timeHundredths === null}
          onChange={(next) => onEdit(row.clientId, { timeHundredths: next })}
        />
        <button
          type="button"
          onClick={handleDqToggle}
          aria-pressed={row.isDq}
          className={`inline-flex items-center justify-center px-3 min-h-11 text-xs font-semibold rounded-button border ${
            row.isDq
              ? "bg-warning/15 border-warning text-warning"
              : "border-border text-text-secondary"
          }`}
        >
          DQ
        </button>
        {confirmingDelete ? (
          <div className="flex items-center gap-2" role="group" aria-label="Confirm delete">
            <span className="text-xs text-text-secondary">Delete this swim?</span>
            <button
              type="button"
              onClick={() => {
                onRemove(row.clientId);
                setConfirmingDelete(false);
              }}
              className="inline-flex items-center justify-center px-3 min-h-11 text-xs font-semibold rounded-button bg-danger text-button-primary-text"
            >
              Delete
            </button>
            <button
              type="button"
              onClick={() => setConfirmingDelete(false)}
              className="inline-flex items-center justify-center px-3 min-h-11 text-xs font-semibold rounded-button border border-border text-text"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            className="text-xs font-semibold text-text-secondary hover:text-text min-h-11 px-2"
          >
            Delete
          </button>
        )}
      </div>
      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {chips.map((chip, index) => (
            <span key={`${chip.label}-${index}`} className={chipClass(chip.tone, chip.bold)}>
              {chip.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// Native <select> for event, grouped by stroke. Options the swimmer
// already has on another row at this meet are disabled so one row can
// never be retagged to collide with another. The row's own current value
// is always selectable (otherwise a row's event value would be blocked
// by itself). `value` is null on a fresh "+ Add event" row until the coach
// picks — a disabled "Choose event" placeholder sits in slot zero and the
// Save button stays blocked while that's the active selection.
function EventSelect({
  course,
  value,
  existing,
  onChange,
  ariaLabel,
}: {
  course: Course;
  value: { distance: number; stroke: SwimStroke } | null;
  existing: Array<{ distance: number; stroke: SwimStroke }>;
  onChange: (next: { distance: number; stroke: SwimStroke }) => void;
  ariaLabel: string;
}) {
  const existingSet = useMemo(
    () => new Set(existing.map((entry) => `${entry.distance}|${entry.stroke}`)),
    [existing],
  );
  const currentKey = value === null ? "" : `${value.distance}|${value.stroke}`;
  return (
    <select
      value={currentKey}
      aria-label={ariaLabel}
      onChange={(event) => {
        const raw = event.target.value;
        if (raw === "") return;
        const [distanceRaw, strokeRaw] = raw.split("|");
        if (distanceRaw === undefined || strokeRaw === undefined) return;
        const distance = Number(distanceRaw);
        if (Number.isNaN(distance)) return;
        onChange({ distance, stroke: strokeRaw as SwimStroke });
      }}
      className="h-10 min-w-[8rem] max-w-full px-2 rounded-lg border border-border bg-background text-text text-sm font-semibold focus:outline focus:outline-2 focus:outline-focus-ring"
    >
      <option value="" disabled>
        Choose event
      </option>
      {STROKE_ORDER.map((stroke) => (
        <optgroup key={stroke} label={STROKE_LABELS[stroke]}>
          {DISTANCES_BY_COURSE[course][stroke].map((distance) => {
            const key = `${distance}|${stroke}`;
            const isCurrent = key === currentKey;
            const taken = !isCurrent && existingSet.has(key);
            return (
              <option key={key} value={key} disabled={taken}>
                {distance} {STROKE_LABELS[stroke]}
              </option>
            );
          })}
        </optgroup>
      ))}
    </select>
  );
}

// ── Add event button ────────────────────────────────────────────────────────

// Appends a fresh row whose event select starts at the "Choose event"
// placeholder. The Save button stays disabled until the coach picks an
// event on every such row, so a mid-form cancel is just a Remove tap away.
// Disabled when every event for the course is already on this swimmer —
// there'd be nothing left to pick anyway.
function AddEventButton({
  course,
  existing,
  onAdd,
}: {
  course: Course;
  existing: Array<{ distance: number; stroke: SwimStroke }>;
  onAdd: () => void;
}) {
  const existingSet = useMemo(
    () => new Set(existing.map((entry) => `${entry.distance}|${entry.stroke}`)),
    [existing],
  );
  const hasAvailable = useMemo(() => {
    for (const stroke of STROKE_ORDER) {
      for (const distance of DISTANCES_BY_COURSE[course][stroke]) {
        if (!existingSet.has(`${distance}|${stroke}`)) return true;
      }
    }
    return false;
  }, [course, existingSet]);

  return (
    <button
      type="button"
      disabled={!hasAvailable}
      onClick={onAdd}
      className="w-full desktop:w-auto desktop:self-start min-h-12 px-4 text-sm font-semibold rounded-button border border-dashed border-border text-link hover:text-link-hover disabled:opacity-60 disabled:cursor-not-allowed"
    >
      {hasAvailable ? "+ Add event" : "All events added"}
    </button>
  );
}
