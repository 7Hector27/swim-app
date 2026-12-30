"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type {
  CoachSwimmer,
  MeetEntryResponse,
  MeetSwimmerAgeGroupRow,
  MeetSwimResponse,
  MeetWithSwimsResponse,
  PbsBeforeMeetRow,
  StandardSetDetail,
} from "@swim-app/shared";

import BackLink from "@/components/BackLink";
import CoachPageHeader from "@/components/CoachPageHeader";
import { cutSetLabel, meetDatesLabel, meetGroupLabel } from "@/lib/meetLabels";
import { courseShort, eventKeyOf } from "@/lib/swimLabels";

import { saveSwimmerBatch, skipSwimmer } from "./actions";
import AddSwimmerSheet from "./AddSwimmerSheet";
import {
  buildSaveChanges,
  draftFromSwims,
  hasUnsavedChanges,
  nextSwimmerId,
  type SwimmerDraft,
} from "./eventRows";
import { buildCutLookup, resolveSet } from "./eventTags";
import SwimmerPanel from "./SwimmerPanel";
import SwimmerRail from "./SwimmerRail";

interface CoachEnterTimesContentProps {
  meet: MeetWithSwimsResponse;
  swimmers: CoachSwimmer[];
  entries: MeetEntryResponse[];
  standardSet: StandardSetDetail;
  pbsBefore: PbsBeforeMeetRow[];
  swimmerAgeGroups: MeetSwimmerAgeGroupRow[];
}

function groupBySwimmer(swims: readonly MeetSwimResponse[]): Map<string, MeetSwimResponse[]> {
  const grouped = new Map<string, MeetSwimResponse[]>();
  for (const swim of swims) {
    grouped.set(swim.swimmerId, [...(grouped.get(swim.swimmerId) ?? []), swim]);
  }
  return grouped;
}

export default function CoachEnterTimesContent({
  meet,
  swimmers,
  entries,
  standardSet,
  pbsBefore,
  swimmerAgeGroups,
}: CoachEnterTimesContentProps) {
  const router = useRouter();
  // The results page links here with ?swimmer=<id>&mode=edit to fix one
  // swimmer's times and go straight back.
  const searchParams = useSearchParams();
  const isEditMode = searchParams?.get("mode") === "edit";
  const requestedId = searchParams?.get("swimmer") ?? null;
  const meetHref = `/coach/meets/${meet.id}`;

  const set = useMemo(() => resolveSet(standardSet), [standardSet]);
  const cuts = useMemo(() => buildCutLookup(standardSet), [standardSet]);
  const swimmerById = useMemo(
    () => new Map(swimmers.map((swimmer) => [swimmer.id, swimmer])),
    [swimmers],
  );
  const savedSwims = useMemo(() => groupBySwimmer(meet.swims), [meet.swims]);
  const bestsBySwimmer = useMemo(
    () =>
      new Map(
        pbsBefore.map((row) => [
          row.swimmerId,
          new Map(row.personalBests.map((best) => [`${eventKeyOf(best)}|${best.course}`, best])),
        ]),
      ),
    [pbsBefore],
  );

  // Added here but not saved yet, and skipped but not refreshed yet.
  const [addedIds, setAddedIds] = useState<string[]>([]);
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const railIds = useMemo(
    () =>
      [
        ...new Set([
          ...entries.map((entry) => entry.swimmerId),
          ...savedSwims.keys(),
          ...addedIds,
        ]),
      ].filter((swimmerId) => swimmerById.has(swimmerId) && !skippedIds.includes(swimmerId)),
    [entries, savedSwims, addedIds, skippedIds, swimmerById],
  );

  const needsTimes = (swimmerId: string) => !savedSwims.has(swimmerId);
  const [activeId, setActiveId] = useState<string | null>(() =>
    requestedId !== null && railIds.includes(requestedId)
      ? requestedId
      : (railIds.find(needsTimes) ?? railIds[0] ?? null),
  );
  const [drafts, setDrafts] = useState<ReadonlyMap<string, SwimmerDraft>>(new Map());
  const [isAdding, setIsAdding] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaving, startSaving] = useTransition();

  const unsavedIds = [...drafts]
    .filter(([, draft]) => hasUnsavedChanges(draft))
    .map(([swimmerId]) => swimmerId);
  const hasUnsaved = unsavedIds.length > 0;
  useEffect(() => {
    if (!hasUnsaved) return;
    function warnBeforeLeaving(event: BeforeUnloadEvent): void {
      event.preventDefault();
    }
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [hasUnsaved]);

  const activeSwimmer = activeId === null ? undefined : swimmerById.get(activeId);
  const draft =
    activeId === null
      ? { rows: [], removedSwimIds: [] }
      : (drafts.get(activeId) ?? draftFromSwims(savedSwims.get(activeId) ?? []));

  // Swimmers without times come first, then anyone left with unsaved edits.
  // Editing from the results page only goes on to someone with unsaved edits.
  const otherUnsavedId = unsavedIds.find((swimmerId) => swimmerId !== activeId) ?? null;
  const upNextId = isEditMode
    ? otherUnsavedId
    : (nextSwimmerId(railIds, needsTimes, activeId) ?? otherUnsavedId);
  const upNextName = upNextId === null ? undefined : swimmerById.get(upNextId)?.firstName;

  const pbCount = meet.swims.filter((swim) => {
    if (swim.isDq || swim.timeHundredths === null) return false;
    const best = bestsBySwimmer.get(swim.swimmerId)?.get(`${eventKeyOf(swim)}|${swim.course}`);
    return best !== undefined && swim.timeHundredths < best.timeHundredths;
  }).length;

  const addableSwimmers = swimmers
    .filter((swimmer) => !railIds.includes(swimmer.id))
    .sort(
      (left, right) =>
        left.lastName.localeCompare(right.lastName) ||
        left.firstName.localeCompare(right.firstName),
    );

  const typedTimes = draft.rows.some((row) => row.isDq || row.timeHundredths !== null);
  const canSkip =
    !isEditMode && activeId !== null && !savedSwims.has(activeId) && !typedTimes;
  const canSave = !isSaving && hasUnsavedChanges(draft);

  function selectSwimmer(swimmerId: string): void {
    setActiveId(swimmerId);
    setErrorMessage(null);
  }

  function changeDraft(next: SwimmerDraft): void {
    if (activeId !== null) setDrafts((current) => new Map(current).set(activeId, next));
  }

  function leaveSwimmer(swimmerId: string): void {
    setDrafts((current) => {
      const next = new Map(current);
      next.delete(swimmerId);
      return next;
    });
    if (upNextId === null) {
      router.push(meetHref);
      return;
    }
    setActiveId(upNextId);
    router.refresh();
  }

  function handleSave(): void {
    if (activeId === null) return;
    const result = buildSaveChanges(draft, meet.course);
    setErrorMessage(result.ok ? null : result.message);
    if (!result.ok) return;
    startSaving(async () => {
      const saved = await saveSwimmerBatch({
        meetId: meet.id,
        swimmerId: activeId,
        ...result.changes,
      });
      if (saved.status === "error") setErrorMessage(saved.message);
      else leaveSwimmer(activeId);
    });
  }

  function handleSkip(): void {
    if (activeId === null) return;
    setErrorMessage(null);
    startSaving(async () => {
      const skipped = await skipSwimmer(meet.id, activeId);
      if (skipped.status === "error") {
        setErrorMessage(skipped.message);
        return;
      }
      setSkippedIds((current) => [...current, activeId]);
      leaveSwimmer(activeId);
    });
  }

  function handleAdd(swimmerId: string): void {
    setIsAdding(false);
    setSkippedIds((current) => current.filter((skippedId) => skippedId !== swimmerId));
    setAddedIds((current) => [...current, swimmerId]);
    selectSwimmer(swimmerId);
  }

  function saveLabel(): string {
    if (isSaving) return "Saving…";
    if (upNextName !== undefined) return `Save and next: ${upNextName}`;
    return isEditMode ? "Save changes" : "Save and finish";
  }

  return (
    <main id="main-content" className="flex-1 pb-tab-safe">
      <CoachPageHeader
        backLink={
          isEditMode ? (
            <BackLink href={meetHref}>Back to meet</BackLink>
          ) : (
            <BackLink href="/coach/meets">Meets</BackLink>
          )
        }
        title={meet.name}
        meta={[
          meetDatesLabel(meet.startDate, meet.endDate),
          courseShort(meet.course),
          cutSetLabel(standardSet.name),
        ].join(", ")}
        rightSlot={
          <div className="flex items-center justify-between gap-10 rounded-card border border-divider-section bg-section px-5 py-3 text-text-on-section tablet:w-72">
            <div>
              <p className="text-sm text-text-secondary-on-section">Entered</p>
              <p className="font-heading text-2xl leading-tight font-semibold">
                {railIds.filter((swimmerId) => savedSwims.has(swimmerId)).length} of{" "}
                {railIds.length}
              </p>
            </div>
            <p className="text-right text-sm text-text-secondary-on-section">
              {meet.swims.length} {meet.swims.length === 1 ? "swim" : "swims"}
              <br />
              {pbCount} {pbCount === 1 ? "PB" : "PBs"} so far
            </p>
          </div>
        }
      />

      <div className="mx-auto grid max-w-content items-start gap-3 px-page pt-4 pb-16 tablet:pb-24 desktop:grid-cols-[17.5rem_minmax(0,1fr)] desktop:gap-6">
        {/* Locked while saving, so nothing typed or opened mid-save is lost. */}
        <fieldset disabled={isSaving} className="contents">
          <div className="min-w-0">
            <SwimmerRail
              swimmers={railIds.flatMap((swimmerId) => swimmerById.get(swimmerId) ?? [])}
              swimCounts={
                new Map([...savedSwims].map(([swimmerId, swims]) => [swimmerId, swims.length]))
              }
              activeId={activeId}
              canAdd={addableSwimmers.length > 0}
              onSelect={selectSwimmer}
              onAdd={() => setIsAdding(true)}
            />
          </div>

          {activeSwimmer === undefined ? (
            <p className="rounded-card border border-border bg-surface-raised p-6 text-text-secondary">
              {addableSwimmers.length > 0
                ? "Nobody is on this meet yet. Add a swimmer to start."
                : "No active swimmers yet."}
            </p>
          ) : (
            <SwimmerPanel
              key={activeSwimmer.id}
              swimmer={activeSwimmer}
              groupLabel={meetGroupLabel(activeSwimmer, meet.startDate)}
              position={`${railIds.indexOf(activeSwimmer.id) + 1} of ${railIds.length}`}
              draft={draft}
              context={{
                course: meet.course,
                sex: activeSwimmer.sex,
                // The server places swimmers by exact birthday on the first day.
                ageGroup:
                  set.ageGroups.find(
                    (group) =>
                      group.key ===
                      swimmerAgeGroups.find((row) => row.swimmerId === activeSwimmer.id)?.ageGroupKey,
                  ) ?? null,
                set,
                cuts,
              }}
              bestsByEvent={bestsBySwimmer.get(activeSwimmer.id) ?? new Map()}
              lastMeetEvents={
                pbsBefore.find((row) => row.swimmerId === activeSwimmer.id)?.lastMeetEvents ?? []
              }
              onChange={changeDraft}
              footer={
                <div className="mt-5">
                  {errorMessage !== null && (
                    <p role="alert" className="mb-3 text-sm font-semibold text-danger">
                      {errorMessage}
                    </p>
                  )}
                  <div className="flex flex-col gap-1 tablet:flex-row-reverse tablet:items-center tablet:justify-between">
                    <button
                      type="button"
                      disabled={!canSave}
                      onClick={handleSave}
                      className="min-h-12 rounded-button bg-button-primary-background px-6 font-bold text-button-primary-text transition-transform duration-150 active:scale-[0.97] disabled:opacity-60"
                    >
                      {saveLabel()}
                    </button>
                    {canSkip && (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={handleSkip}
                        className="min-h-11 text-sm font-bold text-text-secondary hover:text-text disabled:opacity-60"
                      >
                        Skip, didn&apos;t swim
                      </button>
                    )}
                  </div>
                </div>
              }
            />
          )}
        </fieldset>
      </div>

      <AddSwimmerSheet
        open={isAdding}
        swimmers={addableSwimmers}
        onPick={handleAdd}
        onClose={() => setIsAdding(false)}
      />
    </main>
  );
}
