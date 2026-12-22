import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type {
  Course,
  PatchStandardCutBody,
  PatchStandardCutResponse,
  Sex,
  StandardsAdminAuditEntry,
  StandardsAdminAuditResponse,
  StandardsAdminCutCell,
  StandardsAdminGridQuery,
  StandardsAdminGridResponse,
  StandardsAdminGridRow,
  StandardsAdminOrderConflict,
  StandardsAdminSetSummary,
  StandardsAdminSetsResponse,
  StandardSetAgeGroupSummary,
  StandardSetLevelDetail,
  SwimStroke,
} from "@swim-app/shared";
import { formatSwimTime } from "@swim-app/shared";

import { db } from "../db/client";
import {
  profiles,
  standardCuts,
  standardCutsAudit,
  standardSetAgeGroups,
  standardSetLevels,
  standardSets,
} from "../db/schema";

// User-facing stroke labels; identical to the one in parentProgress.ts but
// local to this file so the admin grid doesn't take a dep on another route.
const STROKE_LABEL: Record<SwimStroke, string> = {
  free: "Free",
  back: "Back",
  breast: "Breast",
  fly: "Fly",
  im: "IM",
};
const STROKE_ORDER: Record<SwimStroke, number> = {
  free: 0,
  back: 1,
  breast: 2,
  fly: 3,
  im: 4,
};

function formatEventLabel(distance: number, stroke: SwimStroke): string {
  return `${distance} ${STROKE_LABEL[stroke]}`;
}

function toCell(row: {
  id: string;
  levelId: string;
  levelName: string;
  cutTimeHundredths: number;
  hasEdits: boolean;
  originalCutHundredths: number | null;
}): StandardsAdminCutCell {
  return {
    id: row.id,
    levelId: row.levelId,
    levelName: row.levelName,
    cutTimeHundredths: row.cutTimeHundredths,
    cutTimeString: formatSwimTime(row.cutTimeHundredths),
    hasEdits: row.hasEdits,
    originalCutHundredths: row.originalCutHundredths,
    originalCutString:
      row.originalCutHundredths !== null ? formatSwimTime(row.originalCutHundredths) : null,
  };
}

// ── Sets listing ─────────────────────────────────────────────────────────────

// Lists standards sets with their levels, age groups, and the courses that
// have at least one cut row. `onDate` (YYYY-MM-DD) optionally filters to
// sets whose validity window contains that date — used by the new-meet
// picker. Called without `onDate` by the /coach/meets Cuts tab, which
// wants every set regardless of validity so coaches can pre-load upcoming
// seasons.
export async function listStandardsAdminSets(
  onDate?: string,
): Promise<StandardsAdminSetsResponse> {
  const setRows = await db
    .select({
      id: standardSets.id,
      key: standardSets.key,
      name: standardSets.name,
      kind: standardSets.kind,
      validFrom: standardSets.validFrom,
      validTo: standardSets.validTo,
    })
    .from(standardSets)
    .where(
      onDate !== undefined
        ? sql`${onDate} between ${standardSets.validFrom} and ${standardSets.validTo}`
        : undefined,
    )
    // Deterministic ordering: name first, then valid_from so two sets
    // sharing a display label (an amended set with overlapping validity)
    // come out oldest-first, then id as a final tie-breaker so the result
    // never depends on Postgres row order.
    .orderBy(asc(standardSets.name), asc(standardSets.validFrom), asc(standardSets.id));

  if (setRows.length === 0) return { sets: [] };

  const setIds = setRows.map((row) => row.id);
  const [levelRows, ageGroupRows, courseRows] = await Promise.all([
    db
      .select({
        id: standardSetLevels.id,
        standardSetId: standardSetLevels.standardSetId,
        name: standardSetLevels.name,
        displayOrder: standardSetLevels.displayOrder,
      })
      .from(standardSetLevels)
      .where(inArray(standardSetLevels.standardSetId, setIds))
      .orderBy(asc(standardSetLevels.displayOrder)),
    db
      .select({
        id: standardSetAgeGroups.id,
        standardSetId: standardSetAgeGroups.standardSetId,
        key: standardSetAgeGroups.key,
        label: standardSetAgeGroups.label,
        minAge: standardSetAgeGroups.minAge,
        maxAge: standardSetAgeGroups.maxAge,
        displayOrder: standardSetAgeGroups.displayOrder,
      })
      .from(standardSetAgeGroups)
      .where(inArray(standardSetAgeGroups.standardSetId, setIds))
      .orderBy(asc(standardSetAgeGroups.displayOrder)),
    db
      .selectDistinct({
        standardSetId: standardCuts.standardSetId,
        course: standardCuts.course,
      })
      .from(standardCuts)
      .where(inArray(standardCuts.standardSetId, setIds)),
  ]);

  const levelsBySet = new Map<string, StandardSetLevelDetail[]>();
  for (const row of levelRows) {
    const list = levelsBySet.get(row.standardSetId) ?? [];
    list.push({ id: row.id, name: row.name, displayOrder: row.displayOrder });
    levelsBySet.set(row.standardSetId, list);
  }

  const ageGroupsBySet = new Map<string, StandardSetAgeGroupSummary[]>();
  for (const row of ageGroupRows) {
    const list = ageGroupsBySet.get(row.standardSetId) ?? [];
    list.push({
      id: row.id,
      key: row.key,
      label: row.label,
      minAge: row.minAge,
      maxAge: row.maxAge,
      displayOrder: row.displayOrder,
    });
    ageGroupsBySet.set(row.standardSetId, list);
  }

  const coursesBySet = new Map<string, Course[]>();
  for (const row of courseRows) {
    const list = coursesBySet.get(row.standardSetId) ?? [];
    list.push(row.course);
    coursesBySet.set(row.standardSetId, list);
  }

  const sets: StandardsAdminSetSummary[] = setRows.map((row) => ({
    id: row.id,
    key: row.key,
    name: row.name,
    kind: row.kind,
    validFrom: row.validFrom,
    validTo: row.validTo,
    availableCourses: (coursesBySet.get(row.id) ?? []).sort(),
    ageGroups: ageGroupsBySet.get(row.id) ?? [],
    levels: levelsBySet.get(row.id) ?? [],
  }));

  return { sets };
}

// ── Grid for a (set, course, age group, sex) ─────────────────────────────────

export async function getStandardsAdminGrid(
  query: StandardsAdminGridQuery,
): Promise<StandardsAdminGridResponse | null> {
  const setRow = await db
    .select({
      id: standardSets.id,
      key: standardSets.key,
      name: standardSets.name,
      kind: standardSets.kind,
      validFrom: standardSets.validFrom,
      validTo: standardSets.validTo,
    })
    .from(standardSets)
    .where(eq(standardSets.id, query.setId))
    .limit(1);
  const set = setRow[0];
  if (!set) return null;

  const [levelRows, ageGroupRows] = await Promise.all([
    db
      .select({
        id: standardSetLevels.id,
        name: standardSetLevels.name,
        displayOrder: standardSetLevels.displayOrder,
      })
      .from(standardSetLevels)
      .where(eq(standardSetLevels.standardSetId, set.id))
      .orderBy(asc(standardSetLevels.displayOrder)),
    db
      .select({
        id: standardSetAgeGroups.id,
        standardSetId: standardSetAgeGroups.standardSetId,
        key: standardSetAgeGroups.key,
        label: standardSetAgeGroups.label,
        minAge: standardSetAgeGroups.minAge,
        maxAge: standardSetAgeGroups.maxAge,
        displayOrder: standardSetAgeGroups.displayOrder,
      })
      .from(standardSetAgeGroups)
      .where(eq(standardSetAgeGroups.standardSetId, set.id))
      .orderBy(asc(standardSetAgeGroups.displayOrder)),
  ]);

  const ageGroup = ageGroupRows.find((row) => row.id === query.ageGroupId);
  if (!ageGroup) return null;

  // Cuts for this slice. Join audit so we can mark `hasEdits` + original
  // value without a second roundtrip (small counts — one slice is ~15
  // events × 1-6 levels = 90 rows worst case).
  const cutRows = await db
    .select({
      id: standardCuts.id,
      levelId: standardCuts.standardLevelId,
      levelName: standardSetLevels.name,
      levelOrder: standardSetLevels.displayOrder,
      eventDistance: standardCuts.eventDistance,
      eventStroke: standardCuts.eventStroke,
      cutTimeHundredths: standardCuts.cutTimeHundredths,
    })
    .from(standardCuts)
    .innerJoin(standardSetLevels, eq(standardSetLevels.id, standardCuts.standardLevelId))
    .where(
      and(
        eq(standardCuts.standardSetId, set.id),
        eq(standardCuts.ageGroupId, ageGroup.id),
        eq(standardCuts.course, query.course),
        eq(standardCuts.sex, query.sex),
      ),
    );

  const cutIds = cutRows.map((row) => row.id);
  const auditRows = cutIds.length
    ? await db
        .select({
          standardCutId: standardCutsAudit.standardCutId,
          previousCutHundredths: standardCutsAudit.previousCutHundredths,
          changedAt: standardCutsAudit.changedAt,
        })
        .from(standardCutsAudit)
        .where(inArray(standardCutsAudit.standardCutId, cutIds))
        .orderBy(asc(standardCutsAudit.changedAt))
    : [];

  // First audit row (chronologically) per cut is the "original" value: its
  // `previous_cut_hundredths` is what we'd reset to. Second+ audit rows
  // only change `hasEdits` to true (which it already is after the first).
  const originalByCutId = new Map<string, number>();
  for (const row of auditRows) {
    if (!originalByCutId.has(row.standardCutId)) {
      originalByCutId.set(row.standardCutId, row.previousCutHundredths);
    }
  }

  // Group by event; sort events by (stroke order, distance).
  type Key = string;
  const makeKey = (distance: number, stroke: SwimStroke): Key => `${stroke}:${distance}`;
  const byEvent = new Map<Key, StandardsAdminGridRow>();
  for (const row of cutRows) {
    const key = makeKey(row.eventDistance, row.eventStroke);
    const existing = byEvent.get(key);
    const hasEdits = originalByCutId.has(row.id);
    const cell = toCell({
      id: row.id,
      levelId: row.levelId,
      levelName: row.levelName,
      cutTimeHundredths: row.cutTimeHundredths,
      hasEdits,
      originalCutHundredths: hasEdits ? (originalByCutId.get(row.id) ?? null) : null,
    });
    if (existing) {
      existing.cellsByLevelId[row.levelId] = cell;
    } else {
      byEvent.set(key, {
        eventDistance: row.eventDistance,
        eventStroke: row.eventStroke,
        eventLabel: formatEventLabel(row.eventDistance, row.eventStroke),
        cellsByLevelId: { [row.levelId]: cell },
      });
    }
  }

  const rows = [...byEvent.values()].sort((a, b) => {
    const strokeDiff = STROKE_ORDER[a.eventStroke] - STROKE_ORDER[b.eventStroke];
    if (strokeDiff !== 0) return strokeDiff;
    return a.eventDistance - b.eventDistance;
  });

  // Distinct courses for the set-summary echo. Cheap: the UI mainly uses
  // the list-sets endpoint for this, but the grid response is self-contained
  // so a direct-link / refresh renders without a second fetch.
  const courseRows = await db
    .selectDistinct({ course: standardCuts.course })
    .from(standardCuts)
    .where(eq(standardCuts.standardSetId, set.id));

  const setSummary: StandardsAdminSetSummary = {
    id: set.id,
    key: set.key,
    name: set.name,
    kind: set.kind,
    validFrom: set.validFrom,
    validTo: set.validTo,
    availableCourses: courseRows.map((row) => row.course).sort(),
    ageGroups: ageGroupRows.map((row) => ({
      id: row.id,
      key: row.key,
      label: row.label,
      minAge: row.minAge,
      maxAge: row.maxAge,
      displayOrder: row.displayOrder,
    })),
    levels: levelRows,
  };

  return {
    set: setSummary,
    ageGroup: {
      id: ageGroup.id,
      key: ageGroup.key,
      label: ageGroup.label,
      minAge: ageGroup.minAge,
      maxAge: ageGroup.maxAge,
      displayOrder: ageGroup.displayOrder,
    },
    course: query.course,
    sex: query.sex,
    levels: levelRows,
    rows,
  };
}

// ── PATCH /coach/standards/:cutId ────────────────────────────────────────────

export type PatchStandardCutResult =
  | { kind: "ok"; body: PatchStandardCutResponse }
  | { kind: "not_found" }
  | { kind: "order_violation"; body: StandardsAdminOrderConflict };

// Transaction alias so helpers can accept either the global db client or a
// running transaction without widening the public surface.
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Fetches the slice (current row + all siblings in the same set / age
// group / event / course / sex) with a row-level write lock. Called at the
// top of every edit transaction so two concurrent PATCHes on the same slice
// serialize at the DB — the second one blocks until the first commits and
// then re-reads the updated values, which stops an order-violating pair
// from both passing their individual checks.
async function lockSliceCuts(
  tx: Tx,
  args: {
    standardSetId: string;
    ageGroupId: string;
    eventDistance: number;
    eventStroke: SwimStroke;
    course: Course;
    sex: Sex;
  },
): Promise<
  Array<{
    id: string;
    standardLevelId: string;
    cutTimeHundredths: number;
    levelName: string;
    levelOrder: number;
  }>
> {
  return await tx
    .select({
      id: standardCuts.id,
      standardLevelId: standardCuts.standardLevelId,
      cutTimeHundredths: standardCuts.cutTimeHundredths,
      levelName: standardSetLevels.name,
      levelOrder: standardSetLevels.displayOrder,
    })
    .from(standardCuts)
    .innerJoin(standardSetLevels, eq(standardSetLevels.id, standardCuts.standardLevelId))
    .where(
      and(
        eq(standardCuts.standardSetId, args.standardSetId),
        eq(standardCuts.ageGroupId, args.ageGroupId),
        eq(standardCuts.eventDistance, args.eventDistance),
        eq(standardCuts.eventStroke, args.eventStroke),
        eq(standardCuts.course, args.course),
        eq(standardCuts.sex, args.sex),
      ),
    )
    // FOR UPDATE on standardCuts only — the join is on standardSetLevels,
    // which drizzle's `.for("update")` with `.of()` skips so we don't lock
    // the levels catalogue rows (they're immutable once seeded).
    .for("update", { of: standardCuts });
}

// Checks the strictly-faster invariant for a `levels` set given an already-
// locked slice. Returns the closest neighbour that breaks the invariant, or
// null if the proposed value fits.
function findOrderConflictInSlice(args: {
  cutId: string;
  standardLevelId: string;
  newCutHundredths: number;
  slice: Awaited<ReturnType<typeof lockSliceCuts>>;
}): StandardsAdminOrderConflict | null {
  const thisRow = args.slice.find((row) => row.id === args.cutId);
  if (!thisRow) return null;
  const thisOrder = thisRow.levelOrder;

  // Slower neighbour (lower displayOrder): their time must be > newValue.
  // Pick the closest slower neighbour (the max displayOrder below ours).
  let slowerNeighbour: { levelName: string; cutTimeHundredths: number; order: number } | null =
    null;
  // Faster neighbour (higher displayOrder): their time must be < newValue.
  let fasterNeighbour: { levelName: string; cutTimeHundredths: number; order: number } | null =
    null;

  for (const row of args.slice) {
    if (row.id === args.cutId) continue;
    if (row.levelOrder < thisOrder) {
      if (!slowerNeighbour || row.levelOrder > slowerNeighbour.order) {
        slowerNeighbour = {
          levelName: row.levelName,
          cutTimeHundredths: row.cutTimeHundredths,
          order: row.levelOrder,
        };
      }
    } else if (row.levelOrder > thisOrder) {
      if (!fasterNeighbour || row.levelOrder < fasterNeighbour.order) {
        fasterNeighbour = {
          levelName: row.levelName,
          cutTimeHundredths: row.cutTimeHundredths,
          order: row.levelOrder,
        };
      }
    }
  }

  // Slower neighbour anchors the upper bound: new must be strictly below it.
  if (slowerNeighbour && args.newCutHundredths >= slowerNeighbour.cutTimeHundredths) {
    return {
      error: "order_violation",
      conflictLevelName: slowerNeighbour.levelName,
      conflictCutHundredths: slowerNeighbour.cutTimeHundredths,
      conflictCutString: formatSwimTime(slowerNeighbour.cutTimeHundredths),
      direction: "slower-than-neighbour",
    };
  }
  // Faster neighbour anchors the lower bound: new must be strictly above it.
  if (fasterNeighbour && args.newCutHundredths <= fasterNeighbour.cutTimeHundredths) {
    return {
      error: "order_violation",
      conflictLevelName: fasterNeighbour.levelName,
      conflictCutHundredths: fasterNeighbour.cutTimeHundredths,
      conflictCutString: formatSwimTime(fasterNeighbour.cutTimeHundredths),
      direction: "faster-than-neighbour",
    };
  }

  return null;
}

// Writes the cut update + audit row atomically. The slice (the current
// row + every sibling in the same set/age-group/event/course/sex bucket)
// is locked with SELECT ... FOR UPDATE inside the transaction before the
// order check runs, so two concurrent PATCHes on the same slice serialize
// and the second one re-checks against the first's committed values. Audit
// row is written in the same transaction (CLAUDE.md audit-log rule).
export async function patchStandardCut(args: {
  cutId: string;
  body: PatchStandardCutBody;
  changedBy: string;
}): Promise<PatchStandardCutResult> {
  // Catalogue lookups outside the tx are safe: setKind and level identity
  // are immutable once seeded, and the heavy lifting (slice lock, order
  // check, update, audit) runs inside.
  const existing = await db
    .select({
      id: standardCuts.id,
      standardSetId: standardCuts.standardSetId,
      standardLevelId: standardCuts.standardLevelId,
      ageGroupId: standardCuts.ageGroupId,
      eventDistance: standardCuts.eventDistance,
      eventStroke: standardCuts.eventStroke,
      course: standardCuts.course,
      sex: standardCuts.sex,
      setKind: standardSets.kind,
      levelId: standardSetLevels.id,
      levelName: standardSetLevels.name,
    })
    .from(standardCuts)
    .innerJoin(standardSets, eq(standardSets.id, standardCuts.standardSetId))
    .innerJoin(standardSetLevels, eq(standardSetLevels.id, standardCuts.standardLevelId))
    .where(eq(standardCuts.id, args.cutId))
    .limit(1);

  const row = existing[0];
  if (!row) return { kind: "not_found" };

  const result = await db.transaction(async (tx) => {
    const slice = await lockSliceCuts(tx, {
      standardSetId: row.standardSetId,
      ageGroupId: row.ageGroupId,
      eventDistance: row.eventDistance,
      eventStroke: row.eventStroke,
      course: row.course,
      sex: row.sex,
    });
    const current = slice.find((entry) => entry.id === row.id);
    if (!current) return { kind: "not_found" as const };

    // No-op: locked value already equals the body. Skip the write + audit
    // row (audit should reflect actual changes).
    if (current.cutTimeHundredths === args.body.cutTimeHundredths) {
      return { kind: "noop" as const };
    }

    // `levels` sets enforce the strictly-faster invariant. `qualifying`
    // sets have one level per slice, so there's no order to break.
    if (row.setKind === "levels") {
      const conflict = findOrderConflictInSlice({
        cutId: row.id,
        standardLevelId: row.standardLevelId,
        newCutHundredths: args.body.cutTimeHundredths,
        slice,
      });
      if (conflict) return { kind: "order_violation" as const, body: conflict };
    }

    const updated = await tx
      .update(standardCuts)
      .set({ cutTimeHundredths: args.body.cutTimeHundredths })
      .where(eq(standardCuts.id, row.id))
      .returning({
        id: standardCuts.id,
        cutTimeHundredths: standardCuts.cutTimeHundredths,
      });

    await tx.insert(standardCutsAudit).values({
      standardCutId: row.id,
      previousCutHundredths: current.cutTimeHundredths,
      newCutHundredths: args.body.cutTimeHundredths,
      changedBy: args.changedBy,
      reason: args.body.reason ?? null,
    });

    return { kind: "updated" as const, row: updated[0]! };
  });

  if (result.kind === "not_found") return { kind: "not_found" };
  if (result.kind === "order_violation") {
    return { kind: "order_violation", body: result.body };
  }

  // Recompute `originalCutHundredths` (the earliest audit row's previous
  // value) for the response. This is cheap and runs after the transaction
  // commits; the returned cell is still the one we just wrote.
  const firstAudit = await db
    .select({ previousCutHundredths: standardCutsAudit.previousCutHundredths })
    .from(standardCutsAudit)
    .where(eq(standardCutsAudit.standardCutId, row.id))
    .orderBy(asc(standardCutsAudit.changedAt))
    .limit(1);
  const originalCutHundredths = firstAudit[0]?.previousCutHundredths ?? null;

  const cutTimeHundredths =
    result.kind === "updated" ? result.row.cutTimeHundredths : args.body.cutTimeHundredths;

  return {
    kind: "ok",
    body: {
      cut: toCell({
        id: row.id,
        levelId: row.levelId,
        levelName: row.levelName,
        cutTimeHundredths,
        hasEdits: originalCutHundredths !== null,
        originalCutHundredths,
      }),
    },
  };
}

// ── Audit history for a cut (for the "edit history" drawer) ──────────────────

export async function getStandardCutAudit(
  cutId: string,
): Promise<StandardsAdminAuditResponse | null> {
  const row = await db
    .select({
      id: standardCuts.id,
      levelId: standardCuts.standardLevelId,
      levelName: standardSetLevels.name,
      cutTimeHundredths: standardCuts.cutTimeHundredths,
    })
    .from(standardCuts)
    .innerJoin(standardSetLevels, eq(standardSetLevels.id, standardCuts.standardLevelId))
    .where(eq(standardCuts.id, cutId))
    .limit(1);

  const cut = row[0];
  if (!cut) return null;

  const auditRows = await db
    .select({
      id: standardCutsAudit.id,
      previousCutHundredths: standardCutsAudit.previousCutHundredths,
      newCutHundredths: standardCutsAudit.newCutHundredths,
      changedAt: standardCutsAudit.changedAt,
      reason: standardCutsAudit.reason,
      actorName: profiles.fullName,
    })
    .from(standardCutsAudit)
    .leftJoin(profiles, eq(profiles.id, standardCutsAudit.changedBy))
    .where(eq(standardCutsAudit.standardCutId, cutId))
    .orderBy(desc(standardCutsAudit.changedAt));

  const firstAudit = auditRows[auditRows.length - 1];
  const originalCutHundredths = firstAudit?.previousCutHundredths ?? null;

  const entries: StandardsAdminAuditEntry[] = auditRows.map((entry) => ({
    id: entry.id,
    previousCutHundredths: entry.previousCutHundredths,
    previousCutString: formatSwimTime(entry.previousCutHundredths),
    newCutHundredths: entry.newCutHundredths,
    newCutString: formatSwimTime(entry.newCutHundredths),
    changedAt: entry.changedAt.toISOString(),
    reason: entry.reason,
    actorName: entry.actorName,
  }));

  return {
    cut: toCell({
      id: cut.id,
      levelId: cut.levelId,
      levelName: cut.levelName,
      cutTimeHundredths: cut.cutTimeHundredths,
      hasEdits: originalCutHundredths !== null,
      originalCutHundredths,
    }),
    entries,
  };
}

// ── POST /coach/standards/:cutId/reset ───────────────────────────────────────

export type ResetStandardCutResult =
  | { kind: "ok"; body: PatchStandardCutResponse }
  | { kind: "not_found" }
  | { kind: "no_edits" }
  | { kind: "order_violation"; body: StandardsAdminOrderConflict };

// Reset to the "original" value — the earliest audit row's previous value.
// This is itself audited (it's a user action with a before/after on the
// cut). Runs inside a transaction that locks the full slice so a concurrent
// edit to a neighbour can't sneak a value past the order check. If
// restoring the original would break order, the reset is rejected with
// the same shape as a normal edit.
export async function resetStandardCut(args: {
  cutId: string;
  changedBy: string;
}): Promise<ResetStandardCutResult> {
  const existing = await db
    .select({
      id: standardCuts.id,
      standardSetId: standardCuts.standardSetId,
      standardLevelId: standardCuts.standardLevelId,
      ageGroupId: standardCuts.ageGroupId,
      eventDistance: standardCuts.eventDistance,
      eventStroke: standardCuts.eventStroke,
      course: standardCuts.course,
      sex: standardCuts.sex,
      setKind: standardSets.kind,
      levelId: standardSetLevels.id,
      levelName: standardSetLevels.name,
    })
    .from(standardCuts)
    .innerJoin(standardSets, eq(standardSets.id, standardCuts.standardSetId))
    .innerJoin(standardSetLevels, eq(standardSetLevels.id, standardCuts.standardLevelId))
    .where(eq(standardCuts.id, args.cutId))
    .limit(1);
  const row = existing[0];
  if (!row) return { kind: "not_found" };

  const firstAuditPre = await db
    .select({ previousCutHundredths: standardCutsAudit.previousCutHundredths })
    .from(standardCutsAudit)
    .where(eq(standardCutsAudit.standardCutId, row.id))
    .orderBy(asc(standardCutsAudit.changedAt))
    .limit(1);
  const originalCutHundredths = firstAuditPre[0]?.previousCutHundredths;
  if (originalCutHundredths === undefined) return { kind: "no_edits" };

  const result = await db.transaction(async (tx) => {
    const slice = await lockSliceCuts(tx, {
      standardSetId: row.standardSetId,
      ageGroupId: row.ageGroupId,
      eventDistance: row.eventDistance,
      eventStroke: row.eventStroke,
      course: row.course,
      sex: row.sex,
    });
    const current = slice.find((entry) => entry.id === row.id);
    if (!current) return { kind: "not_found" as const };

    // Already at the original (concurrent reset, or never diverged after
    // the first commit landed). Nothing to do; no audit row.
    if (current.cutTimeHundredths === originalCutHundredths) {
      return { kind: "noop" as const, currentValue: current.cutTimeHundredths };
    }

    if (row.setKind === "levels") {
      const conflict = findOrderConflictInSlice({
        cutId: row.id,
        standardLevelId: row.standardLevelId,
        newCutHundredths: originalCutHundredths,
        slice,
      });
      if (conflict) return { kind: "order_violation" as const, body: conflict };
    }

    const updated = await tx
      .update(standardCuts)
      .set({ cutTimeHundredths: originalCutHundredths })
      .where(eq(standardCuts.id, row.id))
      .returning({
        id: standardCuts.id,
        cutTimeHundredths: standardCuts.cutTimeHundredths,
      });

    await tx.insert(standardCutsAudit).values({
      standardCutId: row.id,
      previousCutHundredths: current.cutTimeHundredths,
      newCutHundredths: originalCutHundredths,
      changedBy: args.changedBy,
      reason: "reset_to_original",
    });

    return { kind: "updated" as const, row: updated[0]! };
  });

  if (result.kind === "not_found") return { kind: "not_found" };
  if (result.kind === "order_violation") {
    return { kind: "order_violation", body: result.body };
  }

  const cutTimeHundredths =
    result.kind === "updated" ? result.row.cutTimeHundredths : result.currentValue;

  return {
    kind: "ok",
    body: {
      cut: toCell({
        id: row.id,
        levelId: row.levelId,
        levelName: row.levelName,
        cutTimeHundredths,
        hasEdits: true,
        originalCutHundredths,
      }),
    },
  };
}
