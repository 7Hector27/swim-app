"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { todayLA } from "@swim-app/shared";
import type {
  AvailabilityConfig,
  AvailabilityOverride,
  AvailabilityPreviewResponse,
  BlockedTime,
  CreateOverrideBody,
  CreateSeasonBody,
  ImpactWarning,
  PatchAvailabilityConfigBody,
  PatchOverrideBody,
  PatchSeasonBody,
  SeasonWithIsCurrent,
} from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import { apiErrorMessage } from "@/lib/apiErrorMessage";
import {
  createOverrideAction,
  createSeasonAction,
  deleteOverrideAction,
  deleteSeasonAction,
  fetchAvailabilityPreviewAction,
  fetchSeasonDeleteImpactAction,
  fetchSeasonsAction,
  patchAvailabilityConfigAction,
  patchOverrideAction,
  patchSeasonAction,
} from "./actions";
import { addDaysIso, withIsCurrent } from "./availabilityFormat";
import BookingNoticeCard from "./BookingNoticeCard";
import DefaultHoursCard from "./DefaultHoursCard";
import DefaultHoursModal from "./DefaultHoursModal";
import DeleteSeasonConfirmModal from "./DeleteSeasonConfirmModal";
import ImpactWarningModal from "./ImpactWarningModal";
import OverrideFormModal from "./OverrideFormModal";
import OverridesList from "./OverridesList";
import SeasonCard from "./SeasonCard";
import SeasonFormModal from "./SeasonFormModal";
import WeekPreview from "./WeekPreview";

interface Props {
  initialSeasons: SeasonWithIsCurrent[];
  initialOverrides: AvailabilityOverride[];
  initialBlockedTimes: BlockedTime[];
  initialPreview: AvailabilityPreviewResponse;
  initialWeekStart: string;
  initialConfig: AvailabilityConfig;
  today: string;
  openAddTimeOffNonce?: number;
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

type SeasonStatus = "current" | "upcoming" | "ended";

interface SeasonRowView {
  season: SeasonWithIsCurrent;
  status: SeasonStatus;
}

interface SeasonYearGroup {
  year: string;
  rows: SeasonRowView[];
}

// Buckets seasons by their start year, newest year first. Each season gets a
// status pill derived from its date vs. today so the card can draw it without
// repeating the comparison. Ended seasons are dropped unless `includeEnded`
// is true (the "Past seasons" reveal).
function groupSeasonsByYear(
  seasons: readonly SeasonWithIsCurrent[],
  today: string,
  includeEnded: boolean,
): SeasonYearGroup[] {
  const byYear = new Map<string, SeasonRowView[]>();
  for (const season of seasons) {
    let status: SeasonStatus = "ended";
    if (season.isCurrent) status = "current";
    else if (season.startDate > today) status = "upcoming";
    if (status === "ended" && !includeEnded) continue;
    const year = season.startDate.slice(0, 4);
    const list = byYear.get(year) ?? [];
    list.push({ season, status });
    byYear.set(year, list);
  }
  const years = Array.from(byYear.keys()).sort((a, b) => b.localeCompare(a));
  return years.map((year) => ({
    year,
    rows: (byYear.get(year) ?? []).sort((a, b) =>
      b.season.startDate.localeCompare(a.season.startDate),
    ),
  }));
}

function anyEndedSeasons(
  seasons: readonly SeasonWithIsCurrent[],
  today: string,
): boolean {
  for (const season of seasons) {
    if (!season.isCurrent && season.endDate < today) return true;
  }
  return false;
}

export default function HoursTab({
  initialSeasons,
  initialOverrides,
  initialBlockedTimes,
  initialPreview,
  initialWeekStart,
  initialConfig,
  today,
  openAddTimeOffNonce = 0,
}: Props) {
  // The server flags isCurrent on startDate only (see @swim-app/shared's
  // findActiveSeasonId), so an already-ended season stays current until
  // the next one starts. Recompute on mount with the real range check and
  // keep our own copy in state; mutations re-run withIsCurrent too.
  const [seasons, setSeasons] = useState(() =>
    withIsCurrent(initialSeasons, today),
  );
  const [overrides, setOverrides] = useState(initialOverrides);
  const [showPastSeasons, setShowPastSeasons] = useState(false);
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

  // Parent CoachAvailabilityContent bumps this when the hero "+ Add time off"
  // is clicked. Skip the mount value so the modal doesn't auto-open on load.
  useEffect(() => {
    if (openAddTimeOffNonce === 0) return;
    setEditingOverride(null);
    setOverrideModalOpen(true);
  }, [openAddTimeOffNonce]);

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

  const confirmTitle =
    pendingDelete?.kind === "season"
      ? `Delete ${pendingDelete.season.name}?`
      : "Delete this one-off change?";
  const confirmDescription =
    pendingDelete?.kind === "season"
      ? "Booked lessons stay on the calendar. If any fall outside the new hours, you'll see them next."
      : "The date returns to its season hours. Booked lessons stay on the calendar.";

  const seasonsByYear = groupSeasonsByYear(seasons, today, showPastSeasons);
  const hasPastSeasons = anyEndedSeasons(seasons, today);

  return (
    <div className="flex flex-col gap-5 tablet:flex-row tablet:items-start tablet:gap-5">
      {/* Left column: What parents see + Time off and changes */}
      <div className="flex w-full min-w-0 flex-1 flex-col gap-5">
        <WeekPreview
          weekStart={weekStart}
          preview={preview}
          overrides={overrides}
          today={today}
          isLoading={previewLoading}
          onPrev={() => shiftWeek(-7)}
          onNext={() => shiftWeek(7)}
        />
        <OverridesList
          overrides={overrides}
          blockedTimes={blockedTimes}
          defaultStartTime={config.defaultStartTime}
          defaultEndTime={config.defaultEndTime}
          onEdit={openEditOverride}
          onDelete={requestDeleteOverride}
          onAddClick={openAddOverride}
        />
      </div>

      {/* Right column: Default hours, Seasons, Booking notice */}
      <div className="flex w-full flex-col gap-5 tablet:w-[360px] tablet:flex-none">
        <DefaultHoursCard
          config={config}
          hasActiveSeason={currentSeason !== null}
          onEdit={() => setDefaultHoursModalOpen(true)}
        />

        <section
          aria-labelledby="seasons-heading"
          className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6"
        >
          <div className="flex items-center justify-between mb-1">
            <h2
              id="seasons-heading"
              className="text-xl font-heading font-semibold text-heading"
              style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
            >
              Seasons
            </h2>
            <button
              type="button"
              onClick={openAddSeason}
              className="inline-flex items-center gap-1.5 text-sm font-extrabold text-accent hover:opacity-80 transition-opacity duration-150"
              aria-label={`Add season for ${nextYearLabel}`}
            >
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
              Add
            </button>
          </div>
          <p className="text-xs text-text-secondary mb-2.5">
            A season replaces your default hours for a stretch of dates.
          </p>

          {seasonsByYear.length === 0 ? (
            <p className="py-4 border-t border-border text-sm text-text-secondary">
              No seasons yet. {cycleLabel} will appear here once you add one.
            </p>
          ) : (
            seasonsByYear.map(({ year, rows }) => (
              <div key={year}>
                <div className="flex items-center justify-between py-2 border-t border-border">
                  <span className="text-xs font-extrabold tracking-[0.1em] text-text-secondary">
                    {year}
                  </span>
                </div>
                <div className="flex flex-col gap-2.5 pb-2.5">
                  {rows.map((row) => (
                    <SeasonCard
                      key={row.season.id}
                      season={row.season}
                      status={row.status}
                      onEdit={() => openEditSeason(row.season)}
                    />
                  ))}
                </div>
              </div>
            ))
          )}

          {hasPastSeasons && (
            <div className="flex justify-end items-center mt-1">
              <button
                type="button"
                onClick={() => setShowPastSeasons((value) => !value)}
                aria-expanded={showPastSeasons}
                className="text-sm font-bold text-text-secondary hover:text-text transition-colors duration-150"
              >
                {showPastSeasons ? "Hide past seasons" : "Past seasons ›"}
              </button>
            </div>
          )}
        </section>

        <BookingNoticeCard
          bookingMinAdvanceHours={config.bookingMinAdvanceHours}
          onSave={handleBookingNoticeSave}
          isPending={bookingNoticePending}
        />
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
    </div>
  );
}
