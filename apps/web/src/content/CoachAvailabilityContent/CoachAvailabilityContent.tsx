"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { todayLA } from "@swim-app/shared";
import type {
  AvailabilityConfig,
  AvailabilityOverride,
  AvailabilityPreviewResponse,
  BlockedTime,
  CreateOverrideBody,
  CreatePoolClosureBody,
  CreateSeasonBody,
  ImpactWarning,
  LessonLocation,
  PatchAvailabilityConfigBody,
  PatchOverrideBody,
  PatchPoolClosureBody,
  PatchSeasonBody,
  PoolClosure,
  PoolClosureImpactLesson,
  PoolClosureImpactPreviewBody,
  SeasonWithIsCurrent,
} from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import {
  copyNextYearAction,
  createOverrideAction,
  createPoolClosureAction,
  createSeasonAction,
  deleteOverrideAction,
  deletePoolClosureAction,
  deleteSeasonAction,
  fetchAvailabilityPreviewAction,
  fetchSeasonDeleteImpactAction,
  fetchSeasonsAction,
  patchAvailabilityConfigAction,
  patchOverrideAction,
  patchPoolClosureAction,
  patchSeasonAction,
  previewPoolClosureImpactAction,
} from "./actions";
import { addDaysIso, withIsCurrent } from "./availabilityFormat";
import {
  formatSeasonTitle,
  formatWeekdayLine,
  formatWeekendLine,
} from "./seasonSummary";
import BookingNoticeCard from "./BookingNoticeCard";
import CopyToNextYearButton from "./CopyToNextYearButton";
import DefaultHoursCard from "./DefaultHoursCard";
import PoolsCard from "./PoolsCard";
import PoolClosureFormModal from "./PoolClosureFormModal";
import PoolClosureImpactModal from "./PoolClosureImpactModal";
import DefaultHoursModal from "./DefaultHoursModal";
import DeleteSeasonConfirmModal from "./DeleteSeasonConfirmModal";
import ImpactWarningModal from "./ImpactWarningModal";
import OverrideFormModal from "./OverrideFormModal";
import OverridesList from "./OverridesList";
import SeasonCard from "./SeasonCard";
import SeasonFormModal from "./SeasonFormModal";
import SeasonsTable from "./SeasonsTable";
import WeekPreview from "./WeekPreview";

interface Props {
  initialSeasons: SeasonWithIsCurrent[];
  initialOverrides: AvailabilityOverride[];
  initialBlockedTimes: BlockedTime[];
  initialPreview: AvailabilityPreviewResponse;
  initialWeekStart: string;
  initialConfig: AvailabilityConfig;
  initialLocations?: LessonLocation[];
  initialPoolClosures?: PoolClosure[];
  today: string;
}

type PendingDeleteSeason = {
  kind: "season";
  season: SeasonWithIsCurrent;
};

type PendingDeleteOverride = {
  kind: "override";
  override: AvailabilityOverride;
};

type PendingDelete = PendingDeleteSeason | PendingDeleteOverride;

export default function CoachAvailabilityContent({
  initialSeasons,
  initialOverrides,
  initialBlockedTimes,
  initialPreview,
  initialWeekStart,
  initialConfig,
  initialLocations = [],
  initialPoolClosures = [],
  today,
}: Props) {
  const [seasons, setSeasons] = useState(initialSeasons);
  const [overrides, setOverrides] = useState(initialOverrides);
  const [blockedTimes] = useState(initialBlockedTimes);
  const [preview, setPreview] = useState(initialPreview);
  const [weekStart, setWeekStart] = useState(initialWeekStart);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [config, setConfig] = useState(initialConfig);

  const [seasonModalOpen, setSeasonModalOpen] = useState(false);
  const [editingSeason, setEditingSeason] =
    useState<SeasonWithIsCurrent | null>(null);
  const [seasonPending, setSeasonPending] = useState(false);

  const [overrideModalOpen, setOverrideModalOpen] = useState(false);
  const [editingOverride, setEditingOverride] =
    useState<AvailabilityOverride | null>(null);
  const [overridePending, setOverridePending] = useState(false);

  const [defaultHoursModalOpen, setDefaultHoursModalOpen] = useState(false);
  const [defaultHoursPending, setDefaultHoursPending] = useState(false);

  const [bookingNoticePending, setBookingNoticePending] = useState(false);

  const [warnings, setWarnings] = useState<ImpactWarning[]>([]);
  const [warningsOpen, setWarningsOpen] = useState(false);

  // Pool closure state
  const [closures, setClosures] = useState<PoolClosure[]>(initialPoolClosures);
  const [closureModalOpen, setClosureModalOpen] = useState(false);
  const [editingClosure, setEditingClosure] = useState<PoolClosure | null>(null);
  const [closureInitialLocationId, setClosureInitialLocationId] = useState<string | null>(null);
  // When the impact modal sends the user back to the form, reseed the form
  // with what they just submitted so they don't have to re-enter the dates.
  const [closureFormSeed, setClosureFormSeed] = useState<{
    locationId: string;
    startDate: string;
    endDate: string;
    note: string;
  } | null>(null);
  const [closurePending, setClosurePending] = useState(false);
  const [pendingClosureDelete, setPendingClosureDelete] = useState<PoolClosure | null>(null);
  const [closureDeletePending, setClosureDeletePending] = useState(false);
  const [closureDeleteError, setClosureDeleteError] = useState<string | null>(null);
  // A pre-save impact preview. `pendingSave` carries the body the coach just
  // submitted; the impact modal shows the overlapping lessons and only when
  // the coach confirms does the actual create/patch fire.
  type PendingSave =
    | { mode: "create"; body: CreatePoolClosureBody }
    | { mode: "patch"; id: string; body: PatchPoolClosureBody };
  const [pendingSave, setPendingSave] = useState<PendingSave | null>(null);
  const [closureImpactLessons, setClosureImpactLessons] = useState<PoolClosureImpactLesson[]>([]);
  const [closureImpactOpen, setClosureImpactOpen] = useState(false);
  const [closureImpactError, setClosureImpactError] = useState<string | null>(null);
  const closureDeleteDialogRef = useRef<HTMLDialogElement>(null);

  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(
    null,
  );
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const confirmDialogRef = useRef<HTMLDialogElement>(null);

  // Delete-from-modal flow (entered from the quiet Delete button inside
  // SeasonFormModal). Separate from `pendingDelete` because the parent
  // modal is already a `<dialog>` and nesting a ConfirmDialog inside it
  // misbehaves; a dedicated component previews the impact warnings
  // before confirming and runs the mutation itself.
  const [deleteModalSeason, setDeleteModalSeason] =
    useState<SeasonWithIsCurrent | null>(null);
  const [deleteModalWarnings, setDeleteModalWarnings] = useState<
    ImpactWarning[]
  >([]);
  const [deleteModalWarningsLoading, setDeleteModalWarningsLoading] =
    useState(false);
  const [deleteModalPending, setDeleteModalPending] = useState(false);
  const [deleteModalError, setDeleteModalError] = useState<string | null>(null);
  // Bumped every time a delete-from-modal flow opens. The in-flight
  // dry-run captures the current value and only applies its result if
  // the counter still matches on resolve, so a cancel/reopen before the
  // network settles never flashes stale warnings into the new modal.
  const deleteModalGeneration = useRef(0);

  const currentSeason = useMemo(
    () => seasons.find((season) => season.isCurrent) ?? null,
    [seasons],
  );
  const upcomingSeasons = useMemo(
    () => seasons.filter((season) => season.startDate > today),
    [seasons, today],
  );
  const firstSeasonDate = useMemo(() => {
    const future = seasons.filter((season) => season.startDate >= today);
    if (future.length === 0) return null;
    const sorted = [...future].sort((a, b) =>
      a.startDate.localeCompare(b.startDate),
    );
    return sorted[0]!.startDate;
  }, [seasons, today]);
  const { nextYearLabel, cycleLabel } = useMemo(() => {
    if (seasons.length === 0) {
      const nextYear = new Date().getUTCFullYear() + 1;
      return { nextYearLabel: `${nextYear}`, cycleLabel: "Seasons" };
    }
    const startYears = seasons.map((s) => Number(s.startDate.slice(0, 4)));
    const endYears = seasons.map((s) => Number(s.endDate.slice(0, 4)));
    const minYear = Math.min(...startYears);
    const maxYear = Math.max(...endYears);
    const latestStartYear = Math.max(...startYears);
    const nextYear = latestStartYear + 1;
    const label =
      minYear === maxYear
        ? `${minYear} seasons`
        : `${minYear} to ${String(maxYear).slice(2)} seasons`;
    return { nextYearLabel: `${nextYear}`, cycleLabel: label };
  }, [seasons]);

  async function refreshPreview(nextWeekStart: string) {
    setPreviewLoading(true);
    try {
      const result = await fetchAvailabilityPreviewAction(nextWeekStart, 7);
      // Preview refresh is best-effort inside the editor: on failure we
      // keep the previous preview rather than clobber it with an empty
      // calendar. A full page reload (the error-boundary CTA) is the
      // right recovery if the whole page is wedged.
      if (result.ok) setPreview(result.data);
    } finally {
      setPreviewLoading(false);
    }
  }

  useEffect(() => {
    if (warnings.length > 0) setWarningsOpen(true);
  }, [warnings]);

  useEffect(() => {
    const dialog = confirmDialogRef.current;
    if (!dialog) return;
    if (pendingDelete && !dialog.open) dialog.showModal();
    if (!pendingDelete && dialog.open) dialog.close();
  }, [pendingDelete]);

  async function refreshSeasons() {
    const result = await fetchSeasonsAction();
    // Season-list refresh is best-effort: a transient failure shouldn't
    // clobber the list on-screen. Keep the previous state and let the
    // next refresh (or the error boundary on hard reload) recover.
    if (result.ok && result.data.length > 0) {
      setSeasons(withIsCurrent(result.data, todayLA()));
    }
  }

  function openAddSeason() {
    void refreshSeasons();
    setEditingSeason(null);
    setSeasonModalOpen(true);
  }
  function openEditSeason(season: SeasonWithIsCurrent) {
    void refreshSeasons();
    setEditingSeason(season);
    setSeasonModalOpen(true);
  }
  function openAddOverride() {
    setEditingOverride(null);
    setOverrideModalOpen(true);
  }
  function openEditOverride(override: AvailabilityOverride) {
    setEditingOverride(override);
    setOverrideModalOpen(true);
  }

  async function handleSeasonSubmit(
    body: CreateSeasonBody | PatchSeasonBody,
    mode: "create" | "patch",
  ): Promise<string | null> {
    setSeasonPending(true);
    try {
      if (mode === "create") {
        const result = await createSeasonAction(body as CreateSeasonBody);
        if (!result.ok)
          return apiErrorMessage(result.code, result.conflictingSeasonName);
        setSeasons((prev) => {
          const next = [...prev, result.data.season].sort((a, b) =>
            a.startDate.localeCompare(b.startDate),
          );
          return withIsCurrent(next, today);
        });
        if (result.data.warnings.length > 0) setWarnings(result.data.warnings);
        setSeasonModalOpen(false);
        await refreshPreview(weekStart);
        return null;
      }
      if (!editingSeason) return "Season no longer exists.";
      const result = await patchSeasonAction(
        editingSeason.id,
        body as PatchSeasonBody,
      );
      if (!result.ok)
        return apiErrorMessage(result.code, result.conflictingSeasonName);
      setSeasons((prev) => {
        const next = prev
          .map((season) =>
            season.id === editingSeason.id ? result.data.season : season,
          )
          .sort((a, b) => a.startDate.localeCompare(b.startDate));
        return withIsCurrent(next, today);
      });
      if (result.data.warnings.length > 0) setWarnings(result.data.warnings);
      setSeasonModalOpen(false);
      await refreshPreview(weekStart);
      return null;
    } finally {
      setSeasonPending(false);
    }
  }

  function requestDeleteSeason(season: SeasonWithIsCurrent) {
    setDeleteError(null);
    setPendingDelete({ kind: "season", season });
  }

  function requestDeleteOverride(override: AvailabilityOverride) {
    setDeleteError(null);
    setPendingDelete({ kind: "override", override });
  }

  function cancelDelete() {
    if (deletePending) return;
    setPendingDelete(null);
    setDeleteError(null);
  }

  async function handleConfirmDelete(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pendingDelete) return;
    setDeleteError(null);
    setDeletePending(true);
    try {
      if (pendingDelete.kind === "season") {
        const result = await deleteSeasonAction(pendingDelete.season.id);
        if (!result.ok) {
          setDeleteError(apiErrorMessage(result.code));
          return;
        }
        setSeasons((prev) =>
          withIsCurrent(
            prev.filter((row) => row.id !== pendingDelete.season.id),
            today,
          ),
        );
        if (result.data.warnings.length > 0) setWarnings(result.data.warnings);
      } else {
        const result = await deleteOverrideAction(pendingDelete.override.id);
        if (!result.ok) {
          setDeleteError(apiErrorMessage(result.code));
          return;
        }
        setOverrides((prev) =>
          prev.filter((row) => row.id !== pendingDelete.override.id),
        );
        if (result.data.warnings.length > 0) setWarnings(result.data.warnings);
      }
      setPendingDelete(null);
      await refreshPreview(weekStart);
    } finally {
      setDeletePending(false);
    }
  }

  async function handleDeleteFromModal(season: SeasonWithIsCurrent) {
    // Close the edit modal first so the confirm step can own the
    // foreground. Warnings load inline; the modal shows a loading
    // state until they arrive so the coach never confirms before
    // seeing the impact.
    setSeasonModalOpen(false);
    setDeleteModalError(null);
    setDeleteModalWarnings([]);
    setDeleteModalWarningsLoading(true);
    setDeleteModalSeason(season);
    deleteModalGeneration.current += 1;
    const generation = deleteModalGeneration.current;
    const result = await fetchSeasonDeleteImpactAction(season.id);
    // A cancel-and-reopen between request-fire and resolve bumps the
    // generation; discard this response rather than letting its
    // warnings bleed into the new flow.
    if (deleteModalGeneration.current !== generation) return;
    if (result.ok) {
      setDeleteModalWarnings(result.data.warnings);
    } else {
      setDeleteModalError(apiErrorMessage(result.code));
    }
    setDeleteModalWarningsLoading(false);
  }

  function cancelDeleteFromModal() {
    if (deleteModalPending) return;
    // Invalidate any in-flight dry-run so its late resolve is dropped.
    deleteModalGeneration.current += 1;
    setDeleteModalSeason(null);
    setDeleteModalWarnings([]);
    setDeleteModalWarningsLoading(false);
    setDeleteModalError(null);
  }

  async function confirmDeleteFromModal() {
    if (!deleteModalSeason) return;
    setDeleteModalError(null);
    setDeleteModalPending(true);
    try {
      const result = await deleteSeasonAction(deleteModalSeason.id);
      if (!result.ok) {
        setDeleteModalError(apiErrorMessage(result.code));
        return;
      }
      setSeasons((prev) =>
        withIsCurrent(
          prev.filter((row) => row.id !== deleteModalSeason.id),
          today,
        ),
      );
      // The coach already saw the dry-run warnings in this modal; don't
      // pop the post-mutation ImpactWarningModal on top of itself.
      setDeleteModalSeason(null);
      setDeleteModalWarnings([]);
      await refreshPreview(weekStart);
    } finally {
      setDeleteModalPending(false);
    }
  }

  async function handleCopyNextYear(): Promise<
    { insertedCount: number } | { error: string }
  > {
    const result = await copyNextYearAction();
    if (!result.ok) return { error: apiErrorMessage(result.code) };
    const inserted = result.data.inserted;
    if (inserted.length > 0) {
      setSeasons((prev) => {
        const next = [...prev, ...inserted].sort((a, b) =>
          a.startDate.localeCompare(b.startDate),
        );
        return withIsCurrent(next, today);
      });
      await refreshPreview(weekStart);
    }
    return { insertedCount: inserted.length };
  }

  async function handleOverrideSubmit(
    body: CreateOverrideBody | PatchOverrideBody,
    mode: "create" | "patch",
  ): Promise<string | null> {
    setOverridePending(true);
    try {
      if (mode === "create") {
        const result = await createOverrideAction(body as CreateOverrideBody);
        if (!result.ok) return apiErrorMessage(result.code);
        setOverrides((prev) =>
          [...prev, result.data.override].sort((a, b) =>
            a.startDate.localeCompare(b.startDate),
          ),
        );
        if (result.data.warnings.length > 0) setWarnings(result.data.warnings);
        setOverrideModalOpen(false);
        await refreshPreview(weekStart);
        return null;
      }
      if (!editingOverride) return "That one-off change no longer exists.";
      const result = await patchOverrideAction(
        editingOverride.id,
        body as PatchOverrideBody,
      );
      if (!result.ok) return apiErrorMessage(result.code);
      setOverrides((prev) =>
        prev
          .map((row) =>
            row.id === editingOverride.id ? result.data.override : row,
          )
          .sort((a, b) => a.startDate.localeCompare(b.startDate)),
      );
      if (result.data.warnings.length > 0) setWarnings(result.data.warnings);
      setOverrideModalOpen(false);
      await refreshPreview(weekStart);
      return null;
    } finally {
      setOverridePending(false);
    }
  }

  async function handleDefaultHoursSubmit(
    body: PatchAvailabilityConfigBody,
  ): Promise<string | null> {
    setDefaultHoursPending(true);
    try {
      const result = await patchAvailabilityConfigAction(body);
      if (!result.ok) return apiErrorMessage(result.code);
      setConfig(result.data);
      setDefaultHoursModalOpen(false);
      await refreshPreview(weekStart);
      return null;
    } finally {
      setDefaultHoursPending(false);
    }
  }

  async function handleBookingNoticeSave(hours: number): Promise<string | null> {
    setBookingNoticePending(true);
    try {
      const result = await patchAvailabilityConfigAction({
        bookingMinAdvanceHours: hours,
      });
      if (!result.ok) return apiErrorMessage(result.code);
      setConfig(result.data);
      return null;
    } finally {
      setBookingNoticePending(false);
    }
  }

  async function shiftWeek(offset: number) {
    const next = addDaysIso(weekStart, offset);
    setWeekStart(next);
    await refreshPreview(next);
  }

  // ── Pool closure handlers ──────────────────────────────────────────────

  function openAddClosure(locationId: string) {
    setEditingClosure(null);
    setClosureInitialLocationId(locationId);
    setClosureModalOpen(true);
  }

  function openEditClosure(closure: PoolClosure) {
    setEditingClosure(closure);
    setClosureInitialLocationId(closure.locationId);
    setClosureModalOpen(true);
  }

  function requestDeleteClosure(closure: PoolClosure) {
    setPendingClosureDelete(closure);
    setClosureDeleteError(null);
  }

  function cancelDeleteClosure() {
    if (closureDeletePending) return;
    setPendingClosureDelete(null);
    setClosureDeleteError(null);
  }

  // Runs the actual create/patch after either the preview came back empty or
  // the coach confirmed through the impact modal. Returns an error message on
  // failure, or null on success. Caller is responsible for closing modals.
  async function executeClosureSave(save: PendingSave): Promise<string | null> {
    if (save.mode === "create") {
      const result = await createPoolClosureAction(save.body);
      if (!result.ok) return apiErrorMessage(result.code);
      setClosures((prev) =>
        [...prev, result.data.closure].sort((a, b) =>
          a.startDate.localeCompare(b.startDate),
        ),
      );
      return null;
    }
    const result = await patchPoolClosureAction(save.id, save.body);
    if (!result.ok) return apiErrorMessage(result.code);
    setClosures((prev) =>
      prev
        .map((row) => (row.id === save.id ? result.data.closure : row))
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    );
    return null;
  }

  // Form submit: preview overlap first so the coach sees who they'll disrupt
  // before the row lands. No overlap means save directly without the modal.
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

      const previewBody: PoolClosureImpactPreviewBody = { locationId, startDate, endDate };
      const preview = await previewPoolClosureImpactAction(previewBody);
      if (!preview.ok) return apiErrorMessage(preview.code);

      if (preview.data.impactedLessons.length === 0) {
        const error = await executeClosureSave(save);
        if (error) return error;
        setClosureModalOpen(false);
        setClosureFormSeed(null);
        setEditingClosure(null);
        return null;
      }

      // Overlap: stash the pending save and hand off to the impact modal.
      // The form closes but `closureFormSeed` keeps the entered values for
      // the "Back to edit" path.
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
    // Reopen the form with the just-entered values so the coach can adjust.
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

  useEffect(() => {
    const dialog = closureDeleteDialogRef.current;
    if (!dialog) return;
    if (pendingClosureDelete && !dialog.open) dialog.showModal();
    if (!pendingClosureDelete && dialog.open) dialog.close();
  }, [pendingClosureDelete]);

  const confirmTitle =
    pendingDelete?.kind === "season"
      ? `Delete ${pendingDelete.season.name}?`
      : "Delete this one-off change?";
  const confirmDescription =
    pendingDelete?.kind === "season"
      ? "Booked lessons stay on the calendar. If any fall outside the new hours, you'll see them next."
      : "The date returns to its season hours. Booked lessons stay on the calendar.";

  return (
    <main id="main-content" className="flex-1 pb-tab-safe">
      <div className="mx-auto max-w-content px-page pt-8 pb-16 tablet:pt-12 tablet:pb-24 flex flex-col gap-6 tablet:gap-8">
        {/* Header */}
        <div className="flex flex-col gap-3 tablet:flex-row tablet:items-start tablet:justify-between">
          <div>
            <h1 className="text-3xl tablet:text-4xl text-heading">
              Teaching hours
            </h1>
            <p className="mt-2 text-sm text-text-secondary">
              Your default hours apply all year. Add a season to change them for
              a set range of dates.{" "}
            </p>
          </div>
          <div className="hidden tablet:flex items-center gap-3 flex-shrink-0 flex-wrap">
            <CopyToNextYearButton
              nextYearLabel={nextYearLabel}
              onConfirm={handleCopyNextYear}
            />
            <button
              type="button"
              onClick={openAddSeason}
              className="inline-flex items-center justify-center h-11 px-5 rounded-button bg-button-primary-background text-button-primary-text font-bold text-sm transition-opacity duration-150 hover:opacity-90 active:scale-[0.97]"
            >
              + Add season
            </button>
          </div>
        </div>

        {/* ── Default hours ─────────────────────────────────────────────── */}
        <DefaultHoursCard
          config={config}
          firstSeasonDate={firstSeasonDate}
          onEdit={() => setDefaultHoursModalOpen(true)}
        />

        {/* ── Booking notice ────────────────────────────────────────────── */}
        <BookingNoticeCard
          bookingMinAdvanceHours={config.bookingMinAdvanceHours}
          onSave={handleBookingNoticeSave}
          isPending={bookingNoticePending}
        />

        {/* ── Pools (default selection + closures) ─────────────────────── */}
        <PoolsCard
          initialLocations={initialLocations}
          closures={closures}
          todayIso={today}
          onAddClosure={openAddClosure}
          onEditClosure={openEditClosure}
          onDeleteClosure={requestDeleteClosure}
        />

        {/* ── Seasons ───────────────────────────────────────────────────── */}
        <section aria-label="Seasons">
          {/* Phone: card with heading */}
          <div className="tablet:hidden rounded-card border border-border bg-background p-5 flex flex-col gap-5">
            <h2
              className="text-base font-heading font-semibold text-heading"
              style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
            >
              Seasons
            </h2>

            {currentSeason ? (
              <SeasonCard
                season={currentSeason}
                onEdit={() => openEditSeason(currentSeason)}
              />
            ) : (
              <p className="text-sm text-text-secondary">
                No season active right now. Your default hours above are in
                effect. Add a season to override them for a stretch.
              </p>
            )}

            {upcomingSeasons.length > 0 && (
              <div className="flex flex-col gap-3">
                <h3 className="text-sm font-semibold text-text-secondary uppercase tracking-widest">
                  Coming up
                </h3>
                <ul className="flex flex-col gap-2">
                  {upcomingSeasons.map((season) => (
                    <li key={season.id}>
                      <button
                        type="button"
                        onClick={() => openEditSeason(season)}
                        className="w-full text-left rounded-card border border-border bg-surface-soft p-4 min-h-[52px] flex items-center justify-between gap-3 hover:bg-border transition-colors duration-150 active:scale-[0.995]"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-text truncate">
                            {formatSeasonTitle(season)}
                          </p>
                          <p className="text-xs text-text-secondary truncate">
                            {formatWeekdayLine(season)}
                          </p>
                          <p className="text-xs text-text-secondary truncate">
                            {formatWeekendLine(season)}
                          </p>
                        </div>
                        <span
                          className="text-text-secondary"
                          aria-hidden="true"
                        >
                          ›
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <button
              type="button"
              onClick={openAddSeason}
              className="inline-flex items-center justify-center h-12 rounded-button bg-button-primary-background text-button-primary-text font-bold text-sm transition-opacity duration-150 hover:opacity-90 active:scale-[0.97]"
            >
              + Add season
            </button>
          </div>

          {/* Desktop: heading row + table */}
          <div className="hidden tablet:flex items-baseline justify-between mb-4">
            <h2
              className="text-xl font-heading text-text"
              style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
            >
              {cycleLabel}
            </h2>
          </div>
          <div className="hidden tablet:block">
            <SeasonsTable
              seasons={seasons}
              onEdit={openEditSeason}
              onDelete={requestDeleteSeason}
            />
          </div>
        </section>

        {/* ── One-off changes — phone card (always visible) ─────────────── */}
        <section
          aria-labelledby="overrides-heading-phone"
          className="tablet:hidden rounded-card border border-border bg-background p-5 flex flex-col gap-4"
        >
          <h2
            id="overrides-heading-phone"
            className="text-base font-heading font-semibold text-heading"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            One-off changes
          </h2>
          <OverridesList
            overrides={overrides}
            blockedTimes={blockedTimes}
            onEdit={openEditOverride}
            onDelete={requestDeleteOverride}
          />
          <button
            type="button"
            onClick={openAddOverride}
            className="inline-flex items-center justify-center h-11 px-5 rounded-button border-2 border-button-outline text-button-outline font-bold text-sm transition-opacity duration-150 hover:opacity-80 active:scale-[0.98]"
          >
            + Add a day off or custom hours
          </button>
        </section>

        {/* ── What parents see — phone (always visible) ─────────────────── */}
        <div className="tablet:hidden">
          <WeekPreview
            weekStart={weekStart}
            preview={preview}
            isLoading={previewLoading}
            onPrev={() => shiftWeek(-7)}
            onNext={() => shiftWeek(7)}
          />
        </div>

        {/* ── Desktop: week preview + overrides side-by-side ────────────── */}
        <div className="hidden tablet:grid tablet:grid-cols-[2fr_1fr] tablet:gap-6">
          <WeekPreview
            weekStart={weekStart}
            preview={preview}
            isLoading={previewLoading}
            onPrev={() => shiftWeek(-7)}
            onNext={() => shiftWeek(7)}
          />
          <section
            aria-labelledby="overrides-heading-desktop"
            className="rounded-card border border-border bg-background p-5 flex flex-col gap-4"
          >
            <h3
              id="overrides-heading-desktop"
              className="text-base font-heading text-text"
              style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
            >
              One-off changes
            </h3>
            <OverridesList
              overrides={overrides}
              blockedTimes={blockedTimes}
              onEdit={openEditOverride}
              onDelete={requestDeleteOverride}
            />
            <button
              type="button"
              onClick={openAddOverride}
              className="inline-flex items-center justify-center h-11 px-5 rounded-button border-2 border-button-outline text-button-outline font-bold text-sm transition-opacity duration-150 hover:opacity-80 active:scale-[0.98]"
            >
              + Add a day off or custom hours
            </button>
          </section>
        </div>
      </div>

      <DefaultHoursModal
        open={defaultHoursModalOpen}
        config={config}
        onCancel={() => setDefaultHoursModalOpen(false)}
        onSubmit={handleDefaultHoursSubmit}
        isPending={defaultHoursPending}
      />
      <SeasonFormModal
        open={seasonModalOpen}
        season={editingSeason}
        seasons={seasons}
        onCancel={() => setSeasonModalOpen(false)}
        onSubmit={handleSeasonSubmit}
        isPending={seasonPending}
        onDelete={handleDeleteFromModal}
      />
      <DeleteSeasonConfirmModal
        open={deleteModalSeason !== null}
        season={deleteModalSeason}
        warnings={deleteModalWarnings}
        warningsLoading={deleteModalWarningsLoading}
        isPending={deleteModalPending}
        errorMessage={deleteModalError}
        onCancel={cancelDeleteFromModal}
        onConfirm={confirmDeleteFromModal}
      />
      <OverrideFormModal
        open={overrideModalOpen}
        override={editingOverride}
        onCancel={() => setOverrideModalOpen(false)}
        onSubmit={handleOverrideSubmit}
        isPending={overridePending}
      />
      <ImpactWarningModal
        open={warningsOpen}
        warnings={warnings}
        onDismiss={() => {
          setWarningsOpen(false);
          setWarnings([]);
        }}
      />

      <PoolClosureFormModal
        open={closureModalOpen}
        closure={editingClosure}
        initialLocationId={closureInitialLocationId}
        initialValues={closureFormSeed}
        pools={initialLocations}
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
      <form
        id="pool-closure-delete-form"
        onSubmit={handleConfirmClosureDelete}
        className="hidden"
      />
      <ConfirmDialog
        dialogRef={closureDeleteDialogRef}
        title="Delete this closure?"
        description="Parents will be able to book this pool on those dates again. Existing lessons stay on the calendar."
        formId="pool-closure-delete-form"
        confirmLabel="Delete closure"
        confirmDanger
        cancelLabel="Keep it"
        isPending={closureDeletePending}
        {...(closureDeleteError && { errorMessage: closureDeleteError })}
        onCancel={cancelDeleteClosure}
      />

      {/* The form the ConfirmDialog's submit button targets. Lives outside the
          dialog so React keeps the handler attached across open/close cycles. */}
      <form
        id="availability-delete-form"
        onSubmit={handleConfirmDelete}
        className="hidden"
      />
      <ConfirmDialog
        dialogRef={confirmDialogRef}
        title={confirmTitle}
        description={confirmDescription}
        formId="availability-delete-form"
        confirmLabel="Delete"
        confirmDanger
        cancelLabel="Keep it"
        isPending={deletePending}
        {...(deleteError && { errorMessage: deleteError })}
        onCancel={cancelDelete}
      />
    </main>
  );
}

