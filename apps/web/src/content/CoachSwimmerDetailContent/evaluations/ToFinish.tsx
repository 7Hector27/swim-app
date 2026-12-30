"use client";

import type { ReactNode } from "react";
import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import type { EvaluationDraft, EvaluationToFinish, SkillInsightSkill } from "@swim-app/shared";
import { PROGRESS_GROUP_LABELS, type ScreenSlug } from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import { skipEvalAction, undoSkipEvalAction } from "@/lib/actions/skipEval";
import { discardDraftAction } from "../actions";
import { CARD, SECTION_HEADING } from "../cardStyles";
import { formatTimeOfDay, formatWeekdayDate } from "../helpers";
import SwimmerIcon, { type SwimmerIconName } from "../SwimmerIcon";
import { contextLabel } from "../skillWording";
import { draftProgress, lessonsWithoutDraft } from "./evaluationViews";

interface ToFinishProps {
  swimmerId: string;
  lessons: EvaluationToFinish[];
  drafts: EvaluationDraft[];
  skills: SkillInsightSkill[];
}

const PRIMARY_BUTTON =
  "inline-flex min-h-11 items-center justify-center rounded-full bg-button-primary-background px-5 text-sm font-bold text-button-primary-text no-underline transition-transform duration-150 ease-out active:scale-[0.97]";
const QUIET_BUTTON =
  "inline-flex min-h-11 items-center justify-center rounded-full px-4 text-sm font-bold text-text-secondary transition-colors duration-150 hover:text-heading disabled:opacity-60";

function groupName(draft: EvaluationDraft): string {
  return PROGRESS_GROUP_LABELS[draft.screenSlug as ScreenSlug] ?? draft.screenSlug;
}

export default function ToFinish({ swimmerId, lessons, drafts, skills }: ToFinishProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [skippedLessonIds, setSkippedLessonIds] = useState<string[]>([]);
  const [discardedDraftIds, setDiscardedDraftIds] = useState<string[]>([]);
  const [draftToDiscard, setDraftToDiscard] = useState<EvaluationDraft | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // Shown in the dialog, so it never hides or repeats an error from the list.
  const [discardErrorMessage, setDiscardErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const openDrafts = drafts.filter((draft) => !discardedDraftIds.includes(draft.id));
  // Matched against every draft: a lesson doesn't come back mid-visit when its
  // draft goes, the next load brings it.
  const openLessons = lessonsWithoutDraft(lessons, drafts);
  const itemCount =
    openDrafts.length +
    openLessons.filter((lesson) => !skippedLessonIds.includes(lesson.lessonId)).length;

  function handleSkip(lessonId: string) {
    setErrorMessage(null);
    startTransition(async () => {
      const result = await skipEvalAction(lessonId, swimmerId);
      if (result.kind === "ok") setSkippedLessonIds((current) => [...current, lessonId]);
      else setErrorMessage(result.message);
    });
  }

  function handleUndoSkip(lessonId: string) {
    setErrorMessage(null);
    startTransition(async () => {
      const result = await undoSkipEvalAction(lessonId, swimmerId);
      if (result.kind === "ok") {
        setSkippedLessonIds((current) => current.filter((skippedId) => skippedId !== lessonId));
      } else setErrorMessage(result.message);
    });
  }

  function handleAskDiscard(draft: EvaluationDraft) {
    setErrorMessage(null);
    setDiscardErrorMessage(null);
    setDraftToDiscard(draft);
    dialogRef.current?.showModal();
  }

  function handleDiscard() {
    if (draftToDiscard === null) return;
    const draftId = draftToDiscard.id;
    setDiscardErrorMessage(null);
    startTransition(async () => {
      const result = await discardDraftAction(draftId);
      if (!result.ok) {
        setDiscardErrorMessage("Couldn't discard the draft. Please try again.");
        return;
      }
      setDiscardedDraftIds((current) => [...current, draftId]);
      dialogRef.current?.close();
    });
  }

  if (openDrafts.length === 0 && openLessons.length === 0) return null;

  return (
    <section aria-labelledby="evaluations-to-finish-heading" className={CARD}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="evaluations-to-finish-heading" className={SECTION_HEADING}>
          To finish
        </h2>
        <p className="text-sm text-text-secondary">
          {itemCount} {itemCount === 1 ? "item" : "items"} · lessons from the last 14 days
        </p>
      </div>
      {errorMessage !== null && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {errorMessage}
        </p>
      )}
      <ul className="mt-2">
        {openLessons.map((lesson) => {
          const title = `${formatWeekdayDate(lesson.startsAt)} lesson`;
          if (skippedLessonIds.includes(lesson.lessonId)) {
            return (
              <li
                key={lesson.lessonId}
                className="flex items-center justify-between gap-3 border-b border-border py-3 last:border-b-0 last:pb-0"
              >
                <p role="status" className="text-sm text-text-secondary">
                  {title} skipped.
                </p>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => handleUndoSkip(lesson.lessonId)}
                  className={QUIET_BUTTON}
                >
                  Undo
                </button>
              </li>
            );
          }
          return (
            <FinishRow
              key={lesson.lessonId}
              icon="calendar"
              title={title}
              tag="No evaluation yet"
              tagTone="bg-pill-pending-background text-pill-pending-text"
              detail={[
                formatTimeOfDay(lesson.startsAt),
                `${lesson.durationMinutes} min`,
                ...(lesson.poolName === null ? [] : [lesson.poolName]),
              ].join(" · ")}
            >
              <button
                type="button"
                disabled={isPending}
                aria-label={`Skip the ${title}`}
                onClick={() => handleSkip(lesson.lessonId)}
                className={QUIET_BUTTON}
              >
                Skip
              </button>
              <Link
                href={`/coach/swimmers/${swimmerId}/evaluate?lessonId=${lesson.lessonId}`}
                className={PRIMARY_BUTTON}
              >
                Evaluate
              </Link>
            </FinishRow>
          );
        })}
        {openDrafts.map((draft) => {
          const { ratedCount, totalCount } = draftProgress(draft, skills);
          return (
            <FinishRow
              key={draft.id}
              icon="evaluations"
              title={groupName(draft)}
              tag="Draft"
              tagTone="bg-pill-manager-background text-pill-manager-text"
              detail={[
                `Started ${formatWeekdayDate(draft.createdAt)}`,
                ...(draft.context === null ? [] : [contextLabel(draft.context)]),
                `${ratedCount} of ${totalCount} skills rated`,
              ].join(" · ")}
              progress={totalCount === 0 ? 0 : ratedCount / totalCount}
            >
              <button
                type="button"
                disabled={isPending}
                aria-label={`Discard the ${groupName(draft)} draft`}
                onClick={() => handleAskDiscard(draft)}
                className={QUIET_BUTTON}
              >
                Discard
              </button>
              <Link
                href={`/coach/swimmers/${swimmerId}/evaluate?resumeDraft=${draft.id}`}
                className={PRIMARY_BUTTON}
              >
                Continue
              </Link>
            </FinishRow>
          );
        })}
      </ul>
      <ConfirmDialog
        dialogRef={dialogRef}
        title="Discard this draft?"
        description={
          draftToDiscard === null
            ? ""
            : `The unfinished ${groupName(draftToDiscard)} evaluation will be deleted. This can't be undone.`
        }
        confirmLabel="Discard"
        confirmPendingLabel="Discarding…"
        confirmDanger
        cancelLabel="Keep it"
        isPending={isPending}
        {...(discardErrorMessage !== null && { errorMessage: discardErrorMessage })}
        onConfirm={handleDiscard}
        onCancel={() => dialogRef.current?.close()}
      />
    </section>
  );
}

interface FinishRowProps {
  icon: SwimmerIconName;
  title: string;
  tag: string;
  tagTone: string;
  detail: string;
  // 0 to 1. Left out for a lesson.
  progress?: number;
  children: ReactNode;
}

function FinishRow({ icon, title, tag, tagTone, detail, progress, children }: FinishRowProps) {
  return (
    <li className="flex flex-col gap-2 border-b border-border py-3 last:border-b-0 last:pb-0 tablet:flex-row tablet:items-center tablet:gap-4">
      <div className="flex min-w-0 flex-1 items-start gap-3 tablet:items-center">
        <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-surface-soft text-accent">
          <SwimmerIcon name={icon} size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-bold text-heading">
            {title}
            <span className={`${tagTone} rounded-full px-2 py-0.5 text-xs font-bold`}>{tag}</span>
          </p>
          <p className="mt-0.5 text-sm text-text-secondary">{detail}</p>
          {progress !== undefined && (
            <div aria-hidden="true" className="mt-2 h-1.5 rounded-full bg-surface-soft tablet:w-80">
              <div
                className="h-full rounded-full bg-accent"
                style={{ width: `${progress * 100}%` }}
              />
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-none items-center justify-end gap-2">{children}</div>
    </li>
  );
}
