"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  resolveDefaultPool,
  type CreateLocationBody,
  type CreatePoolClosureBody,
  type CreatePoolClosureYearlyBody,
  type LessonLocation,
  type PatchLocationBody,
  type PatchPoolClosureBody,
  type PatchPoolClosureYearlyBody,
  type PoolAutoMoveMovedLesson,
  type PoolAutoMoveNeedsAttentionLesson,
  type PoolClosure,
  type PoolClosureImpactLesson,
  type PoolClosureImpactPreviewBody,
  type PoolClosureYearly,
} from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import PoolClosureFormModal from "@/content/CoachAvailabilityContent/PoolClosureFormModal";
import PoolClosureImpactModal from "@/content/CoachAvailabilityContent/PoolClosureImpactModal";
import {
  createPoolClosureAction,
  deletePoolClosureAction,
  patchAvailabilityConfigAction,
  patchPoolClosureAction,
  previewPoolClosureImpactAction,
} from "@/content/CoachAvailabilityContent/actions";

import {
  autoMoveLessonAction,
  createCoachLocationAction,
  createPoolClosureYearlyAction,
  deletePoolClosureYearlyAction,
  patchCoachLocationAction,
  patchLocationsOrderAction,
  patchPoolClosureYearlyAction,
  refreshCoachLocationsAction,
} from "./actions";
import DriveTimesSection from "./DriveTimesSection";
import HideBlockedDialog from "./HideBlockedDialog";
import PoolFormModal from "./PoolFormModal";
import YearlyClosureFormModal from "./YearlyClosureFormModal";
import styles from "./CoachPoolsContent.module.css";
import { formatDateRangeLA, formatYearlyRange, priorityLabel } from "./helpers";

interface Props {
  initialLocations: LessonLocation[];
  initialPoolClosures: PoolClosure[];
  initialYearlyClosures: PoolClosureYearly[];
  today: string;
  initialMaxFamilyPoolDriveMinutes: number;
  initialDriveTimeBufferMinutes: number;
}

type ToastKind = "info" | "warning";
interface ToastState {
  message: string;
  kind: ToastKind;
}

type PendingSave =
  | { mode: "create"; body: CreatePoolClosureBody }
  | { mode: "patch"; id: string; body: PatchPoolClosureBody };

// Priority is server-authoritative — the ordered list the Pools page sends
// in PATCH /coach/locations/order gets rewritten to priority = index + 1.
// We mirror that locally for the optimistic reorder.
function applyLocalOrder(pools: LessonLocation[], orderedIds: string[]): LessonLocation[] {
  const byId = new Map(pools.map((pool) => [pool.id, pool]));
  const reordered: LessonLocation[] = [];
  orderedIds.forEach((id, index) => {
    const pool = byId.get(id);
    if (pool) reordered.push({ ...pool, priority: index + 1 });
  });
  // Retain any ids the server-ordered list didn't include (e.g. inactive
  // home pools filtered upstream). This shouldn't fire for the current
  // Pools page because we only reorder shared pools, but it keeps the
  // function total.
  for (const pool of pools) {
    if (!orderedIds.includes(pool.id)) reordered.push(pool);
  }
  return reordered;
}

export default function CoachPoolsContent({
  initialLocations,
  initialPoolClosures,
  initialYearlyClosures,
  today,
  initialMaxFamilyPoolDriveMinutes,
  initialDriveTimeBufferMinutes,
}: Props) {
  const [maxFamilyPoolDriveMinutes, setMaxFamilyPoolDriveMinutes] = useState(
    initialMaxFamilyPoolDriveMinutes,
  );
  const [driveTimeBufferMinutes, setDriveTimeBufferMinutes] = useState(
    initialDriveTimeBufferMinutes,
  );
  const [driveTimePending, setDriveTimePending] = useState(false);

  async function handleDriveTimeSettingsSave(next: {
    maxFamilyPoolDriveMinutes: number;
    driveTimeBufferMinutes: number;
  }): Promise<string | null> {
    setDriveTimePending(true);
    try {
      const result = await patchAvailabilityConfigAction(next);
      if (!result.ok) return apiErrorMessage(result.code);
      setMaxFamilyPoolDriveMinutes(result.data.maxFamilyPoolDriveMinutes);
      setDriveTimeBufferMinutes(result.data.driveTimeBufferMinutes);
      return null;
    } finally {
      setDriveTimePending(false);
    }
  }

  const [locations, setLocations] = useState<LessonLocation[]>(
    [...initialLocations].sort((a, b) => a.priority - b.priority),
  );
  const [closures, setClosures] = useState<PoolClosure[]>(initialPoolClosures);
  const [yearlyClosures, setYearlyClosures] = useState<PoolClosureYearly[]>(
    initialYearlyClosures,
  );
  const [needsAttentionByPool, setNeedsAttentionByPool] = useState<
    Record<string, PoolAutoMoveNeedsAttentionLesson[]>
  >({});
  const [hiddenExpanded, setHiddenExpanded] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  // ── Pool form modal (create + edit) ────────────────────────────────────
  const [poolModalOpen, setPoolModalOpen] = useState(false);
  const [editingPool, setEditingPool] = useState<LessonLocation | null>(null);
  const [poolPending, setPoolPending] = useState(false);

  // ── One-off closure form + impact modal ────────────────────────────────
  const [closureModalOpen, setClosureModalOpen] = useState(false);
  const [editingClosure, setEditingClosure] = useState<PoolClosure | null>(null);
  const [closureInitialLocationId, setClosureInitialLocationId] = useState<string | null>(null);
  const [closureFormSeed, setClosureFormSeed] = useState<{
    locationId: string;
    startDate: string;
    endDate: string;
    note: string;
  } | null>(null);
  const [closurePending, setClosurePending] = useState(false);
  const [pendingSave, setPendingSave] = useState<PendingSave | null>(null);
  const [closureImpactOpen, setClosureImpactOpen] = useState(false);
  const [closureImpactLessons, setClosureImpactLessons] = useState<PoolClosureImpactLesson[]>([]);
  const [closureImpactError, setClosureImpactError] = useState<string | null>(null);
  const [pendingClosureDelete, setPendingClosureDelete] = useState<PoolClosure | null>(null);
  const [closureDeletePending, setClosureDeletePending] = useState(false);
  const [closureDeleteError, setClosureDeleteError] = useState<string | null>(null);
  const closureDeleteDialogRef = useRef<HTMLDialogElement>(null);

  // ── Yearly closure form + delete confirm ───────────────────────────────
  const [yearlyModalOpen, setYearlyModalOpen] = useState(false);
  const [editingYearly, setEditingYearly] = useState<PoolClosureYearly | null>(null);
  const [yearlyInitialLocationId, setYearlyInitialLocationId] = useState<string | null>(null);
  const [yearlyPending, setYearlyPending] = useState(false);
  const [pendingYearlyDelete, setPendingYearlyDelete] = useState<PoolClosureYearly | null>(null);
  const [yearlyDeletePending, setYearlyDeletePending] = useState(false);
  const [yearlyDeleteError, setYearlyDeleteError] = useState<string | null>(null);
  const yearlyDeleteDialogRef = useRef<HTMLDialogElement>(null);

  // ── Hide-blocked dialog ────────────────────────────────────────────────
  const [hideBlocked, setHideBlocked] = useState<{
    poolName: string;
    lessons: PoolAutoMoveNeedsAttentionLesson[];
  } | null>(null);

  // ── Reorder state ──────────────────────────────────────────────────────
  const [reorderPending, setReorderPending] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  // Lock the dialogs' show/close.
  useEffect(() => {
    const dialog = closureDeleteDialogRef.current;
    if (!dialog) return;
    if (pendingClosureDelete && !dialog.open) dialog.showModal();
    if (!pendingClosureDelete && dialog.open) dialog.close();
  }, [pendingClosureDelete]);
  useEffect(() => {
    const dialog = yearlyDeleteDialogRef.current;
    if (!dialog) return;
    if (pendingYearlyDelete && !dialog.open) dialog.showModal();
    if (!pendingYearlyDelete && dialog.open) dialog.close();
  }, [pendingYearlyDelete]);

  // Auto-dismiss the toast after ~5s so it doesn't stick when the coach
  // moves on to the next action. Hover/focus cancels the timer because the
  // toast isn't inside a landmark; the user may need a few seconds to read.
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const activePools = useMemo(
    () => locations.filter((pool) => pool.isActive),
    [locations],
  );
  const hiddenPools = useMemo(
    () => locations.filter((pool) => !pool.isActive),
    [locations],
  );

  // Default-for-today uses the resolver so the badge matches what new
  // bookings will land on. Only rebuilds when pools or closures change.
  const defaultForToday = useMemo(
    () =>
      resolveDefaultPool({
        pools: locations,
        oneOffClosures: closures,
        yearlyClosures,
        forDateLA: today,
      }),
    [locations, closures, yearlyClosures, today],
  );

  // Closures grouped per-pool, upcoming first. Past one-offs are hidden
  // because the Pools page is about what's still coming up.
  const oneOffsByPool = useMemo(() => {
    const map = new Map<string, PoolClosure[]>();
    for (const closure of closures) {
      if (closure.endDate < today) continue;
      const list = map.get(closure.locationId) ?? [];
      list.push(closure);
      map.set(closure.locationId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.startDate.localeCompare(b.startDate));
    }
    return map;
  }, [closures, today]);
  const yearlyByPool = useMemo(() => {
    const map = new Map<string, PoolClosureYearly[]>();
    for (const closure of yearlyClosures) {
      const list = map.get(closure.locationId) ?? [];
      list.push(closure);
      map.set(closure.locationId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) =>
        a.startMonth === b.startMonth ? a.startDay - b.startDay : a.startMonth - b.startMonth,
      );
    }
    return map;
  }, [yearlyClosures]);

  // ── Mutation handlers ──────────────────────────────────────────────────

  async function saveOrder(nextOrderedIds: string[]) {
    const previous = locations;
    const optimistic = applyLocalOrder(previous, nextOrderedIds);
    setLocations(optimistic);
    setReorderPending(true);
    const result = await patchLocationsOrderAction({ orderedIds: nextOrderedIds });
    setReorderPending(false);
    if (!result.ok) {
      setLocations(previous);
      setToast({ message: "Could not save the new order. Try again.", kind: "warning" });
      return;
    }
    setLocations([...result.data].sort((a, b) => a.priority - b.priority));
  }

  function movePool(id: string, offset: -1 | 1) {
    const currentActive = activePools.map((pool) => pool.id);
    const index = currentActive.indexOf(id);
    const target = index + offset;
    if (index < 0 || target < 0 || target >= currentActive.length) return;
    const next = [...currentActive];
    const held = next[index]!;
    next[index] = next[target]!;
    next[target] = held;
    // The server reorder endpoint takes every shared-pool id, including
    // hidden ones, so append them at the bottom in their current order.
    const hiddenIds = hiddenPools.map((pool) => pool.id);
    void saveOrder([...next, ...hiddenIds]);
  }

  function handleDragStart(index: number, event: React.DragEvent<HTMLLIElement>) {
    setDragIndex(index);
    event.dataTransfer.effectAllowed = "move";
    // Firefox requires setData for the drag to initiate.
    event.dataTransfer.setData("text/plain", String(index));
  }

  function handleDragOver(index: number, event: React.DragEvent<HTMLLIElement>) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dropIndex !== index) setDropIndex(index);
  }

  function handleDragEnd() {
    setDragIndex(null);
    setDropIndex(null);
  }

  function handleDrop(index: number, event: React.DragEvent<HTMLLIElement>) {
    event.preventDefault();
    if (dragIndex === null || dragIndex === index) {
      handleDragEnd();
      return;
    }
    const currentActive = activePools.map((pool) => pool.id);
    const next = [...currentActive];
    const [moved] = next.splice(dragIndex, 1);
    if (moved) next.splice(index, 0, moved);
    const hiddenIds = hiddenPools.map((pool) => pool.id);
    void saveOrder([...next, ...hiddenIds]);
    handleDragEnd();
  }

  // ── Pool create/edit ───────────────────────────────────────────────────
  function openAddPool() {
    setEditingPool(null);
    setPoolModalOpen(true);
  }
  function openEditPool(pool: LessonLocation) {
    setEditingPool(pool);
    setPoolModalOpen(true);
  }

  async function handlePoolSubmit(
    body: CreateLocationBody | PatchLocationBody,
    mode: "create" | "patch",
  ): Promise<string | null> {
    setPoolPending(true);
    try {
      if (mode === "create") {
        const result = await createCoachLocationAction(body as CreateLocationBody);
        if (!result.ok) return apiErrorMessage(result.code);
        setLocations((prev) =>
          [...prev, result.data].sort((a, b) => a.priority - b.priority),
        );
        setPoolModalOpen(false);
        setToast({ message: `Added ${result.data.name}.`, kind: "info" });
        return null;
      }
      if (!editingPool) return "That pool no longer exists.";
      const result = await patchCoachLocationAction(
        editingPool.id,
        body as PatchLocationBody,
      );
      if (!result.ok) {
        if (result.code === "pool_hide_blocked") {
          return "Hide the pool first to make changes to its listing.";
        }
        return apiErrorMessage("server");
      }
      const updated = result.location;
      setLocations((prev) =>
        prev
          .map((pool) => (pool.id === updated.id ? updated : pool))
          .sort((a, b) => a.priority - b.priority),
      );
      setPoolModalOpen(false);
      return null;
    } finally {
      setPoolPending(false);
    }
  }

  // ── Hide / unhide ──────────────────────────────────────────────────────
  async function handleToggleHidden(pool: LessonLocation) {
    const nextActive = !pool.isActive;
    const result = await patchCoachLocationAction(pool.id, { isActive: nextActive });
    if (!result.ok) {
      if (result.code === "pool_hide_blocked") {
        setHideBlocked({ poolName: pool.name, lessons: result.needsAttention });
        return;
      }
      setToast({ message: "Could not update the pool.", kind: "warning" });
      return;
    }
    setLocations((prev) =>
      prev
        .map((row) => (row.id === pool.id ? result.location : row))
        .sort((a, b) => a.priority - b.priority),
    );
    if (result.autoMove && result.autoMove.moved.length > 0) {
      setToast({
        message: autoMoveSummary(result.autoMove.moved, result.autoMove.needsAttention),
        kind: "info",
      });
      mergeNeedsAttention(pool.id, result.autoMove.needsAttention);
    } else if (nextActive) {
      setToast({ message: `${pool.name} is visible again.`, kind: "info" });
    } else {
      setToast({ message: `${pool.name} is hidden.`, kind: "info" });
    }
  }

  // ── One-off closure save (reuse Availability flow: preview, then mutate) ─
  function openAddClosure(locationId: string) {
    setEditingClosure(null);
    setClosureInitialLocationId(locationId);
    setClosureFormSeed(null);
    setClosureModalOpen(true);
  }
  function openEditClosure(closure: PoolClosure) {
    setEditingClosure(closure);
    setClosureInitialLocationId(closure.locationId);
    setClosureFormSeed(null);
    setClosureModalOpen(true);
  }

  async function executeClosureSave(save: PendingSave): Promise<string | null> {
    if (save.mode === "create") {
      const result = await createPoolClosureAction(save.body);
      if (!result.ok) return apiErrorMessage(result.code);
      setClosures((prev) =>
        [...prev, result.data.closure].sort((a, b) => a.startDate.localeCompare(b.startDate)),
      );
      const autoMove = result.data.autoMove;
      if (autoMove) {
        setToast({
          message: autoMoveSummary(autoMove.moved, autoMove.needsAttention),
          kind: autoMove.needsAttention.length > 0 ? "warning" : "info",
        });
        mergeNeedsAttention(save.body.locationId, autoMove.needsAttention);
      }
      return null;
    }
    const result = await patchPoolClosureAction(save.id, save.body);
    if (!result.ok) return apiErrorMessage(result.code);
    setClosures((prev) =>
      prev
        .map((row) => (row.id === save.id ? result.data.closure : row))
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    );
    // Only present when the edit expanded the window — the narrowing path
    // doesn't touch anything.
    const autoMove = result.data.autoMove;
    if (autoMove && (autoMove.moved.length > 0 || autoMove.needsAttention.length > 0)) {
      setToast({
        message: autoMoveSummary(autoMove.moved, autoMove.needsAttention),
        kind: autoMove.needsAttention.length > 0 ? "warning" : "info",
      });
      mergeNeedsAttention(result.data.closure.locationId, autoMove.needsAttention);
    }
    return null;
  }

  async function handleClosureSubmit(
    body: CreatePoolClosureBody | PatchPoolClosureBody,
    mode: "create" | "patch",
  ): Promise<string | null> {
    setClosurePending(true);
    try {
      const save: PendingSave =
        mode === "create"
          ? { mode: "create", body: body as CreatePoolClosureBody }
          : editingClosure
            ? { mode: "patch", id: editingClosure.id, body: body as PatchPoolClosureBody }
            : null!;
      if (save === null!) return "That closure no longer exists.";

      const locationId =
        save.mode === "create" ? save.body.locationId : editingClosure!.locationId;
      const startDate = body.startDate ?? editingClosure?.startDate;
      const endDate = body.endDate ?? editingClosure?.endDate;
      if (!startDate || !endDate) return "Pick a date range.";

      const previewBody: PoolClosureImpactPreviewBody = {
        locationId,
        startDate,
        endDate,
      };
      const preview = await previewPoolClosureImpactAction(previewBody);
      if (!preview.ok) return apiErrorMessage(preview.code);

      if (preview.data.impactedLessons.length === 0) {
        const error = await executeClosureSave(save);
        if (error) return error;
        setClosureModalOpen(false);
        setClosureFormSeed(null);
        setEditingClosure(null);
        setToast({
          message:
            save.mode === "create"
              ? "Closure added. No lessons were booked on those dates."
              : "Closure saved.",
          kind: "info",
        });
        return null;
      }

      setPendingSave(save);
      setClosureImpactLessons(preview.data.impactedLessons);
      setClosureImpactError(null);
      setClosureFormSeed({
        locationId,
        startDate,
        endDate,
        note:
          "note" in body && body.note !== null && body.note !== undefined
            ? body.note
            : "",
      });
      setClosureModalOpen(false);
      setClosureImpactOpen(true);
      return null;
    } finally {
      setClosurePending(false);
    }
  }

  async function confirmClosureImpactSave() {
    if (!pendingSave) return;
    setClosurePending(true);
    setClosureImpactError(null);
    try {
      const error = await executeClosureSave(pendingSave);
      if (error) {
        setClosureImpactError(error);
        return;
      }
      setClosureImpactOpen(false);
      setClosureImpactLessons([]);
      setPendingSave(null);
      setClosureFormSeed(null);
      setEditingClosure(null);
      setToast({ message: "Closure saved.", kind: "info" });
    } finally {
      setClosurePending(false);
    }
  }

  function cancelClosureImpact() {
    if (closurePending) return;
    setClosureImpactOpen(false);
    setClosureImpactLessons([]);
    setClosureImpactError(null);
    setPendingSave(null);
    setClosureModalOpen(true);
  }

  async function handleConfirmClosureDelete(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pendingClosureDelete) return;
    setClosureDeletePending(true);
    setClosureDeleteError(null);
    try {
      const result = await deletePoolClosureAction(pendingClosureDelete.id);
      if (!result.ok) {
        setClosureDeleteError(apiErrorMessage(result.code));
        return;
      }
      setClosures((prev) => prev.filter((row) => row.id !== pendingClosureDelete.id));
      setPendingClosureDelete(null);
    } finally {
      setClosureDeletePending(false);
    }
  }

  // ── Yearly closures ────────────────────────────────────────────────────
  function openAddYearly(locationId: string) {
    setEditingYearly(null);
    setYearlyInitialLocationId(locationId);
    setYearlyModalOpen(true);
  }
  function openEditYearly(closure: PoolClosureYearly) {
    setEditingYearly(closure);
    setYearlyInitialLocationId(closure.locationId);
    setYearlyModalOpen(true);
  }

  async function handleYearlySubmit(
    body: CreatePoolClosureYearlyBody | PatchPoolClosureYearlyBody,
    mode: "create" | "patch",
  ): Promise<string | null> {
    setYearlyPending(true);
    try {
      if (mode === "create") {
        const result = await createPoolClosureYearlyAction(
          body as CreatePoolClosureYearlyBody,
        );
        if (!result.ok) return apiErrorMessage(result.code);
        setYearlyClosures((prev) =>
          [...prev, result.data.closure].sort((a, b) =>
            a.startMonth === b.startMonth
              ? a.startDay - b.startDay
              : a.startMonth - b.startMonth,
          ),
        );
        setYearlyModalOpen(false);
        const autoMove = result.data.autoMove;
        if (autoMove) {
          setToast({
            message: autoMoveSummary(autoMove.moved, autoMove.needsAttention),
            kind: autoMove.needsAttention.length > 0 ? "warning" : "info",
          });
          mergeNeedsAttention(
            (body as CreatePoolClosureYearlyBody).locationId,
            autoMove.needsAttention,
          );
        } else {
          setToast({
            message: "Yearly closure added.",
            kind: "info",
          });
        }
        return null;
      }
      if (!editingYearly) return "That closure no longer exists.";
      const result = await patchPoolClosureYearlyAction(
        editingYearly.id,
        body as PatchPoolClosureYearlyBody,
      );
      if (!result.ok) return apiErrorMessage(result.code);
      setYearlyClosures((prev) =>
        prev
          .map((row) => (row.id === editingYearly.id ? result.data.closure : row))
          .sort((a, b) =>
            a.startMonth === b.startMonth
              ? a.startDay - b.startDay
              : a.startMonth - b.startMonth,
          ),
      );
      setYearlyModalOpen(false);
      const autoMove = result.data.autoMove;
      if (autoMove && (autoMove.moved.length > 0 || autoMove.needsAttention.length > 0)) {
        setToast({
          message: autoMoveSummary(autoMove.moved, autoMove.needsAttention),
          kind: autoMove.needsAttention.length > 0 ? "warning" : "info",
        });
        mergeNeedsAttention(result.data.closure.locationId, autoMove.needsAttention);
      } else {
        setToast({ message: "Yearly closure saved.", kind: "info" });
      }
      return null;
    } finally {
      setYearlyPending(false);
    }
  }

  async function handleConfirmYearlyDelete(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pendingYearlyDelete) return;
    setYearlyDeletePending(true);
    setYearlyDeleteError(null);
    try {
      const result = await deletePoolClosureYearlyAction(pendingYearlyDelete.id);
      if (!result.ok) {
        setYearlyDeleteError(apiErrorMessage(result.code));
        return;
      }
      setYearlyClosures((prev) => prev.filter((row) => row.id !== pendingYearlyDelete.id));
      setPendingYearlyDelete(null);
    } finally {
      setYearlyDeletePending(false);
    }
  }

  // ── Move single lesson (Needs attention button) ────────────────────────
  function mergeNeedsAttention(
    locationId: string,
    lessons: PoolAutoMoveNeedsAttentionLesson[],
  ) {
    if (lessons.length === 0) return;
    setNeedsAttentionByPool((prev) => {
      const next = { ...prev };
      const existing = next[locationId] ?? [];
      const dedupedIds = new Set(existing.map((row) => row.lessonId));
      const merged = [...existing];
      for (const lesson of lessons) {
        if (!dedupedIds.has(lesson.lessonId)) merged.push(lesson);
      }
      next[locationId] = merged;
      return next;
    });
  }

  function removeNeedsAttention(locationId: string, lessonId: string) {
    setNeedsAttentionByPool((prev) => {
      const next = { ...prev };
      const list = (next[locationId] ?? []).filter((row) => row.lessonId !== lessonId);
      if (list.length === 0) {
        delete next[locationId];
      } else {
        next[locationId] = list;
      }
      return next;
    });
  }

  async function refreshLocations() {
    // Refresh after a full recalculate so each pool's driveTimeFailedAt
    // flag updates. Non-critical: on failure keep the current list.
    const result = await refreshCoachLocationsAction();
    if (!result.ok) return;
    const sharedOnly = result.data.filter((pool) => !pool.isHomePool);
    setLocations([...sharedOnly].sort((a, b) => a.priority - b.priority));
  }

  async function handleMoveLesson(pool: LessonLocation, lessonId: string) {
    const result = await autoMoveLessonAction(lessonId);
    if (!result.ok) {
      setToast({ message: "Could not move the lesson.", kind: "warning" });
      return;
    }
    const body = result.data;
    if ("moved" in body) {
      removeNeedsAttention(pool.id, lessonId);
      setToast({
        message: `Moved to ${body.moved.toLocationName}.`,
        kind: "info",
      });
    } else {
      setToast({ message: "Still no open pool. Try again after closing one.", kind: "warning" });
    }
  }

  // ── Render ─────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col gap-6 tablet:gap-8">
      <div>
        <div className="hidden tablet:flex items-center justify-end gap-3 flex-wrap">
          <button
            type="button"
            onClick={openAddPool}
            className="inline-flex items-center justify-center h-11 px-5 rounded-button bg-button-primary-background text-button-primary-text font-bold text-sm transition-opacity duration-150 hover:opacity-90 active:scale-[0.97]"
          >
            + Add pool
          </button>
        </div>
        <p className="mt-2 text-xs text-text-secondary">
          Drag to set priority. Lessons default to the highest open pool.
        </p>
      </div>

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

        <ul className="flex flex-col gap-4">
          {activePools.map((pool, index) => {
            const isDragging = dragIndex === index;
            const isDropTarget = dropIndex === index && dragIndex !== index;
            const dropAbove = isDropTarget && dragIndex !== null && index < dragIndex;
            const dropBelow = isDropTarget && dragIndex !== null && index > dragIndex;
            const isDefaultToday = pool.id === defaultForToday;
            const onePool = oneOffsByPool.get(pool.id) ?? [];
            const yearlyPool = yearlyByPool.get(pool.id) ?? [];
            const needsAttentionList = needsAttentionByPool[pool.id] ?? [];

            return (
              <li
                key={pool.id}
                draggable={!reorderPending}
                onDragStart={(event) => handleDragStart(index, event)}
                onDragOver={(event) => handleDragOver(index, event)}
                onDragEnd={handleDragEnd}
                onDrop={(event) => handleDrop(index, event)}
                className={`rounded-card border border-border bg-background p-5 flex flex-col gap-4 ${
                  isDragging ? styles.dragging : ""
                } ${dropAbove ? styles.dropIndicatorTop : ""} ${
                  dropBelow ? styles.dropIndicatorBottom : ""
                }`}
              >
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="hidden tablet:inline-flex items-center justify-center w-6 h-10 text-text-secondary cursor-grab" aria-hidden="true" title="Drag to reorder">
                    ⋮⋮
                  </span>
                  <div className="flex flex-col min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2
                        className="text-base font-heading font-semibold text-heading"
                        style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
                      >
                        {pool.name}
                      </h2>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary bg-surface-soft rounded-full px-2 py-0.5">
                        {priorityLabel(pool.priority)}
                      </span>
                      {isDefaultToday && (
                        <span className="text-[10px] font-bold uppercase tracking-wider text-accent">
                          Default for today
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-text-secondary mt-0.5">
                      {pool.address}, {pool.city}, {pool.state} {pool.zip}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 tablet:hidden">
                    <button
                      type="button"
                      aria-label={`Move ${pool.name} up`}
                      disabled={index === 0 || reorderPending}
                      onClick={() => movePool(pool.id, -1)}
                      className="inline-flex items-center justify-center w-10 h-10 rounded-button border border-border text-text-secondary disabled:opacity-40 hover:text-text transition-colors duration-150"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${pool.name} down`}
                      disabled={index === activePools.length - 1 || reorderPending}
                      onClick={() => movePool(pool.id, 1)}
                      className="inline-flex items-center justify-center w-10 h-10 rounded-button border border-border text-text-secondary disabled:opacity-40 hover:text-text transition-colors duration-150"
                    >
                      ↓
                    </button>
                  </div>
                </div>

                <div className="flex gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => openEditPool(pool)}
                    className="inline-flex items-center justify-center h-9 px-3 rounded-button border border-border text-text-secondary text-xs font-semibold transition-colors duration-150 hover:border-text-secondary hover:text-text"
                  >
                    Edit name & address
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleHidden(pool)}
                    className="inline-flex items-center justify-center h-9 px-3 rounded-button border border-border text-text-secondary text-xs font-semibold transition-colors duration-150 hover:border-text-secondary hover:text-text"
                  >
                    Hide pool
                  </button>
                  <button
                    type="button"
                    onClick={() => openAddClosure(pool.id)}
                    className="inline-flex items-center justify-center h-9 px-3 rounded-button border border-border text-text-secondary text-xs font-semibold transition-colors duration-150 hover:border-text-secondary hover:text-text"
                  >
                    + One-off closure
                  </button>
                  <button
                    type="button"
                    onClick={() => openAddYearly(pool.id)}
                    className="inline-flex items-center justify-center h-9 px-3 rounded-button border border-border text-text-secondary text-xs font-semibold transition-colors duration-150 hover:border-text-secondary hover:text-text"
                  >
                    + Yearly closure
                  </button>
                </div>

                {(onePool.length > 0 || yearlyPool.length > 0) && (
                  <div className="flex flex-col gap-2 pl-4 tablet:pl-8">
                    {onePool.map((closure) => (
                      <div
                        key={closure.id}
                        className="rounded-card border border-border bg-surface-soft p-3 flex items-start gap-3"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-text">
                            {formatDateRangeLA(closure.startDate, closure.endDate)}
                          </p>
                          {closure.note !== null && closure.note.length > 0 && (
                            <p className="text-xs text-text-secondary mt-0.5">{closure.note}</p>
                          )}
                        </div>
                        <ClosureActions
                          onEdit={() => openEditClosure(closure)}
                          onDelete={() => setPendingClosureDelete(closure)}
                        />
                      </div>
                    ))}
                    {yearlyPool.map((closure) => (
                      <div
                        key={closure.id}
                        className="rounded-card border border-border bg-surface-soft p-3 flex items-start gap-3"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-text">
                            {formatYearlyRange(closure)}
                          </p>
                          {closure.note !== null && closure.note.length > 0 && (
                            <p className="text-xs text-text-secondary mt-0.5">{closure.note}</p>
                          )}
                        </div>
                        <ClosureActions
                          onEdit={() => openEditYearly(closure)}
                          onDelete={() => setPendingYearlyDelete(closure)}
                        />
                      </div>
                    ))}
                  </div>
                )}

                {needsAttentionList.length > 0 && (
                  <div className="rounded-card border border-danger bg-background p-3 flex flex-col gap-2">
                    <p className="text-sm font-semibold text-danger">
                      Needs attention
                    </p>
                    <p className="text-xs text-text-secondary">
                      No open pool could host these lessons. Try again after
                      another pool opens, or reschedule by hand.
                    </p>
                    <ul className="flex flex-col gap-2">
                      {needsAttentionList.map((lesson) => (
                        <li
                          key={lesson.lessonId}
                          className="flex items-center gap-3 flex-wrap"
                        >
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-text">
                              {lesson.swimmerFirstNames.join(", ") || "Lesson"}
                            </p>
                            <p className="text-xs text-text-secondary">
                              {formatStartsAt(lesson.startsAt)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleMoveLesson(pool, lesson.lessonId)}
                            className="inline-flex items-center justify-center h-9 px-3 rounded-button border border-border text-text text-xs font-semibold transition-colors duration-150 hover:border-text-secondary"
                          >
                            Move to next open pool
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        {/* Phone: Add-pool button at the bottom of the active list */}
        <div className="tablet:hidden">
          <button
            type="button"
            onClick={openAddPool}
            className="inline-flex items-center justify-center h-12 w-full rounded-button bg-button-primary-background text-button-primary-text font-bold text-sm transition-opacity duration-150 hover:opacity-90 active:scale-[0.97]"
          >
            + Add pool
          </button>
        </div>

        <DriveTimesSection
          pools={locations}
          onPoolRefresh={refreshLocations}
          maxFamilyPoolDriveMinutes={maxFamilyPoolDriveMinutes}
          driveTimeBufferMinutes={driveTimeBufferMinutes}
          onSaveSettings={handleDriveTimeSettingsSave}
          isSettingsPending={driveTimePending}
        />

        {hiddenPools.length > 0 && (
          <section
            aria-labelledby="hidden-pools-heading"
            className="rounded-card border border-border bg-background p-5 flex flex-col gap-3"
          >
            <button
              type="button"
              onClick={() => setHiddenExpanded((value) => !value)}
              className="flex items-center justify-between gap-3 text-left"
              aria-expanded={hiddenExpanded}
              aria-controls="hidden-pools-list"
            >
              <span
                id="hidden-pools-heading"
                className="text-base font-heading font-semibold text-heading"
                style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
              >
                Hidden ({hiddenPools.length})
              </span>
              <span aria-hidden="true" className="text-text-secondary">
                {hiddenExpanded ? "–" : "+"}
              </span>
            </button>
            {hiddenExpanded && (
              <ul id="hidden-pools-list" className="flex flex-col divide-y divide-border">
                {hiddenPools.map((pool) => (
                  <li key={pool.id} className="py-3 flex items-center gap-3 flex-wrap">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-text">{pool.name}</p>
                      <p className="text-xs text-text-secondary">
                        {pool.address}, {pool.city}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleHidden(pool)}
                      className="inline-flex items-center justify-center h-9 px-3 rounded-button border border-border text-text text-xs font-semibold transition-colors duration-150 hover:border-text-secondary"
                    >
                      Unhide
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditPool(pool)}
                      className="inline-flex items-center justify-center h-9 px-3 rounded-button border border-border text-text-secondary text-xs font-semibold transition-colors duration-150 hover:border-text-secondary hover:text-text"
                    >
                      Edit
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

      <PoolFormModal
        open={poolModalOpen}
        pool={editingPool}
        onCancel={() => setPoolModalOpen(false)}
        onSubmit={handlePoolSubmit}
        isPending={poolPending}
      />

      <PoolClosureFormModal
        open={closureModalOpen}
        closure={editingClosure}
        initialLocationId={closureInitialLocationId}
        initialValues={closureFormSeed}
        pools={locations.filter((pool) => pool.isActive)}
        onCancel={() => {
          setClosureModalOpen(false);
          setClosureFormSeed(null);
          setEditingClosure(null);
        }}
        onSubmit={handleClosureSubmit}
        isPending={closurePending}
      />
      <PoolClosureImpactModal
        open={closureImpactOpen}
        lessons={closureImpactLessons}
        isPending={closurePending}
        errorMessage={closureImpactError}
        onCancel={cancelClosureImpact}
        onConfirm={confirmClosureImpactSave}
      />
      <form id="pools-closure-delete-form" onSubmit={handleConfirmClosureDelete} className="hidden" />
      <ConfirmDialog
        dialogRef={closureDeleteDialogRef}
        title="Delete this closure?"
        description="Parents will be able to book this pool on those dates again. Existing lessons stay on the calendar."
        formId="pools-closure-delete-form"
        confirmLabel="Delete closure"
        confirmDanger
        cancelLabel="Keep it"
        isPending={closureDeletePending}
        {...(closureDeleteError && { errorMessage: closureDeleteError })}
        onCancel={() => {
          if (closureDeletePending) return;
          setPendingClosureDelete(null);
          setClosureDeleteError(null);
        }}
      />

      <YearlyClosureFormModal
        open={yearlyModalOpen}
        closure={editingYearly}
        initialLocationId={yearlyInitialLocationId}
        pools={locations.filter((pool) => pool.isActive)}
        onCancel={() => {
          setYearlyModalOpen(false);
          setEditingYearly(null);
        }}
        onSubmit={handleYearlySubmit}
        isPending={yearlyPending}
      />
      <form id="pools-yearly-delete-form" onSubmit={handleConfirmYearlyDelete} className="hidden" />
      <ConfirmDialog
        dialogRef={yearlyDeleteDialogRef}
        title="Delete yearly closure?"
        description="The pool will be bookable on those dates again next year."
        formId="pools-yearly-delete-form"
        confirmLabel="Delete closure"
        confirmDanger
        cancelLabel="Keep it"
        isPending={yearlyDeletePending}
        {...(yearlyDeleteError && { errorMessage: yearlyDeleteError })}
        onCancel={() => {
          if (yearlyDeletePending) return;
          setPendingYearlyDelete(null);
          setYearlyDeleteError(null);
        }}
      />

      {hideBlocked && (
        <HideBlockedDialog
          open={true}
          poolName={hideBlocked.poolName}
          lessons={hideBlocked.lessons}
          onClose={() => setHideBlocked(null)}
        />
      )}
    </div>
  );
}

function formatStartsAt(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Los_Angeles",
  }).format(date);
}

function autoMoveSummary(
  moved: PoolAutoMoveMovedLesson[],
  needsAttention: PoolAutoMoveNeedsAttentionLesson[],
): string {
  if (moved.length === 0 && needsAttention.length === 0) {
    return "Saved. No lessons needed to move.";
  }
  const movedByDest = new Map<string, number>();
  for (const row of moved) {
    const count = movedByDest.get(row.toLocationName) ?? 0;
    movedByDest.set(row.toLocationName, count + 1);
  }
  const movedParts = Array.from(movedByDest.entries()).map(
    ([name, count]) => `${count} lesson${count === 1 ? "" : "s"} moved to ${name}`,
  );
  const parts = [...movedParts];
  if (needsAttention.length > 0) {
    parts.push(
      `${needsAttention.length} need${needsAttention.length === 1 ? "s" : ""} attention`,
    );
  } else if (moved.length > 0) {
    parts.push("0 need attention");
  }
  return parts.join(", ") + ".";
}

function ClosureActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  return (
    <div className="flex items-center gap-2 shrink-0">
      <button
        type="button"
        onClick={onEdit}
        className="text-xs font-semibold text-link hover:text-link-hover transition-colors duration-150"
      >
        Edit
      </button>
      <span aria-hidden="true" className="text-text-secondary">
        ·
      </span>
      <button
        type="button"
        onClick={onDelete}
        className="text-xs font-semibold text-danger hover:opacity-80 transition-opacity duration-150"
      >
        Delete
      </button>
    </div>
  );
}
