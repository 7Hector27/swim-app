"use client";

import type { BulkCancelPreviewLesson, BulkCancelPreviewResponse } from "@swim-app/shared";
import { formatDollars } from "@/lib/formatDollars";
import RaisedCard from "./RaisedCard";
import {
  cancelButtonLabel,
  formatCompactDollars,
  formatDay,
  formatLessonTime,
  groupLessonsByDay,
  totalRefundCents,
} from "./helpers";
import { MailIcon } from "./icons";

interface Props {
  preview: BulkCancelPreviewResponse | null;
  isFormValid: boolean;
  isCurrent: boolean;
  isLoading: boolean;
  hasFailed: boolean;
  outcome: string;
  onRetry: () => void;
  onCancelClick: () => void;
}

export default function CancelPreviewCard({
  preview,
  isFormValid,
  isCurrent,
  isLoading,
  hasFailed,
  outcome,
  onRetry,
  onCancelClick,
}: Props) {
  const lessonCount = preview?.approvedCount ?? 0;
  const requestCount = preview?.pendingCount ?? 0;
  const hasMatches = lessonCount + requestCount > 0;

  return (
    <RaisedCard title="What gets canceled">
      <p role="status" className="mt-2 text-[13px] text-text-secondary">
        {statusLine({ isFormValid, isLoading })}
      </p>

      {hasFailed && (
        <div role="alert" className="mt-3 flex flex-col items-start gap-2 text-sm text-danger">
          We couldn&apos;t load the preview.
          <button
            type="button"
            onClick={onRetry}
            className="min-h-11 rounded-button border-[1.5px] border-border px-5 text-sm font-bold text-text transition-[border-color,transform] duration-150 hover:border-text-secondary active:scale-[0.97] motion-reduce:transition-none"
          >
            Try again
          </button>
        </div>
      )}

      {preview !== null && !hasFailed && (
        <div
          aria-busy={isLoading}
          className={`transition-opacity duration-150 motion-reduce:transition-none ${isCurrent ? "" : "opacity-60"}`}
        >
          <dl className="mt-3 grid grid-cols-2 gap-2 tablet:grid-cols-4">
            <CountTile value={`${lessonCount}`} label={lessonCount === 1 ? "lesson" : "lessons"} />
            <CountTile
              value={`${requestCount}`}
              label={requestCount === 1 ? "request" : "requests"}
            />
            <CountTile
              value={`${preview.householdCount}`}
              label={preview.householdCount === 1 ? "family" : "families"}
            />
            <CountTile value={formatCompactDollars(totalRefundCents(preview))} label="refunded" />
          </dl>

          {hasMatches ? (
            <>
              {groupLessonsByDay(preview.lessons).map((group) => (
                <div key={group.laDate} className="mt-4">
                  <h3 className="pb-2 font-body text-xs font-bold uppercase tracking-[0.08em] text-text-secondary">
                    {formatDay(group.laDate)}
                  </h3>
                  <ul>
                    {group.lessons.map((lesson) => (
                      <LessonRow key={lesson.lessonId} lesson={lesson} />
                    ))}
                  </ul>
                </div>
              ))}
              <p className="mt-1 flex gap-2.5 rounded-xl bg-card-inset-bg px-3.5 py-3 text-[13px] leading-snug text-text">
                <span className="mt-px flex-none text-text-secondary">
                  <MailIcon />
                </span>
                {outcome}
              </p>
            </>
          ) : (
            <p className="mt-4 rounded-xl bg-card-inset-bg px-3.5 py-6 text-center text-sm text-text-secondary">
              Nothing booked in this range.
            </p>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={onCancelClick}
        disabled={!isCurrent || !hasMatches}
        className="mt-4 min-h-[50px] w-full rounded-button bg-danger px-5 text-[15px] font-bold text-button-danger-text transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.98] motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100"
      >
        {cancelButtonLabel(lessonCount, requestCount)}
      </button>
    </RaisedCard>
  );
}

function CountTile({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex min-w-0 flex-col-reverse justify-end rounded-xl bg-card-inset-bg px-3.5 py-2.5">
      <dt className="text-xs font-semibold text-text-secondary">{label}</dt>
      <dd className="font-heading text-2xl font-semibold text-heading">{value}</dd>
    </div>
  );
}

function LessonRow({ lesson }: { lesson: BulkCancelPreviewLesson }) {
  const isRequest = lesson.status === "pending";
  const refund = `Refund ${formatDollars(lesson.refundCents)}`;

  return (
    <li className="flex items-start justify-between gap-3 border-t border-border py-3">
      <div className="min-w-0">
        <p className="text-[15px] font-bold text-heading">
          {lesson.swimmerFirstNames.join(" & ") || "Swimmer"}
          <span className="ml-1.5 text-[13px] font-normal text-text-secondary">
            {lesson.householdName}
          </span>
        </p>
        <p className="mt-0.5 text-[13px] text-text-secondary">
          {formatLessonTime(lesson.startsAt, lesson.durationMinutes)}
        </p>
        <p className="text-[13px] text-text-secondary">{lesson.locationName}</p>
      </div>
      <div className="flex-none text-right text-[13px] font-bold">
        {isRequest && <p className="text-pending-text">Request, declined</p>}
        {lesson.refundCents > 0 && (
          <p className={isRequest ? "font-normal text-text-secondary" : "text-heading"}>{refund}</p>
        )}
        {!isRequest && lesson.refundCents === 0 && (
          <p className="font-normal text-text-secondary">No charge</p>
        )}
      </div>
    </li>
  );
}

function statusLine(state: { isFormValid: boolean; isLoading: boolean }): string {
  if (!state.isFormValid) return "Fix the dates or times to see what gets canceled.";
  return state.isLoading ? "Updating…" : "Updates as you change the form.";
}
