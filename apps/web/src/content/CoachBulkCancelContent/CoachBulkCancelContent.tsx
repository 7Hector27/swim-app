"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { BulkCancelConfirmResponse, LessonLocation } from "@swim-app/shared";
import CoachPageHeader from "@/components/CoachPageHeader";
import ConfirmDialog from "@/components/ConfirmDialog";
import { postBulkCancelConfirm } from "@/lib/api/coachBulkCancel";
import CancelDone from "./CancelDone";
import CancelFormCard from "./CancelFormCard";
import CancelPreviewCard from "./CancelPreviewCard";
import {
  blockPhrase,
  cancelButtonLabel,
  confirmErrorMessage,
  outcomeSentences,
  previewBodyFor,
  quickRangeForDates,
  totalRefundCents,
  type CancelForm,
} from "./helpers";
import { BackChevronIcon } from "./icons";
import { useCancelPreview } from "./useCancelPreview";

interface Props {
  accessToken: string;
  namedPools: LessonLocation[];
  // LA calendar date, YYYY-MM-DD. The earliest date a coach can pick.
  today: string;
  initialStartDate: string;
  initialEndDate: string;
  initialLocationId: string | null;
}

export default function CoachBulkCancelContent({
  accessToken,
  namedPools,
  today,
  initialStartDate,
  initialEndDate,
  initialLocationId,
}: Props) {
  const confirmDialogRef = useRef<HTMLDialogElement>(null);
  const [form, setForm] = useState<CancelForm>({
    startDate: initialStartDate,
    endDate: initialEndDate,
    quickRange: quickRangeForDates(
      { startDate: initialStartDate, endDate: initialEndDate },
      today,
    ),
    locationId: initialLocationId ?? "",
    timeMode: "all_day",
    startTime: "16:00",
    endTime: "18:00",
    message: "",
    blockRange: true,
    blockScope: "window",
  });
  const [isConfirming, setIsConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [result, setResult] = useState<BulkCancelConfirmResponse | null>(null);

  const body = previewBodyFor(form, today);
  const { preview, isCurrent, isLoading, hasFailed, retry } = useCancelPreview(accessToken, body);

  const poolName = namedPools.find((pool) => pool.id === form.locationId)?.name ?? null;
  const blocked = blockPhrase(form, today, poolName);
  const message = form.message.trim();
  const outcome = outcomeSentences({
    familyCount: preview?.householdCount ?? 0,
    hasMessage: message !== "",
    refundCents: preview === null ? 0 : totalRefundCents(preview),
    blocked,
  });
  const actionLabel = cancelButtonLabel(preview?.approvedCount ?? 0, preview?.pendingCount ?? 0);
  const scheduleHref = `/coach/schedule?view=day&date=${form.startDate}`;

  function openConfirm() {
    setConfirmError(null);
    confirmDialogRef.current?.showModal();
  }

  function closeConfirm() {
    if (!isConfirming) confirmDialogRef.current?.close();
  }

  async function confirmCancel() {
    if (body === null || isConfirming) return;
    setConfirmError(null);
    setIsConfirming(true);
    const response = await postBulkCancelConfirm(accessToken, {
      ...body,
      ...(message !== "" && { message }),
      blockRange: form.blockRange,
      ...(form.blockRange && form.timeMode === "between" && { blockScope: form.blockScope }),
    });
    setIsConfirming(false);
    if (response.ok) {
      confirmDialogRef.current?.close();
      setResult(response.data);
      return;
    }
    setConfirmError(confirmErrorMessage(response.error));
    // Escape can close the dialog mid-request; reopen so the error is seen.
    if (confirmDialogRef.current?.open === false) confirmDialogRef.current.showModal();
  }

  return (
    <div className="flex flex-1 flex-col bg-background">
      {/* Sits over the header's top padding so the link reads as part of it. */}
      <div className="relative z-[1] -mb-7 bg-section pt-3 text-text-on-section tablet:-mb-12 tablet:pt-6">
        <div className="mx-auto max-w-content px-page">
          <Link
            href={scheduleHref}
            className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent-on-section transition-colors duration-150 hover:text-text-on-section"
          >
            <BackChevronIcon />
            Schedule
          </Link>
        </div>
      </div>
      <CoachPageHeader
        title="Cancel lessons"
        meta={
          <p className="max-w-[680px]">
            Cancel lessons and decline requests in a date range. Each family gets one email
            listing everything that changed.
          </p>
        }
      />
      <main id="main-content" className="flex-1">
        <div className="relative z-[2] mx-auto -mt-14 max-w-content px-page pb-20 tablet:-mt-24 tablet:pb-32 desktop:-mt-28">
          {result !== null ? (
            <CancelDone result={result} scheduleHref={scheduleHref} />
          ) : (
            <div className="flex flex-col gap-3.5 tablet:gap-5 desktop:flex-row desktop:items-start">
              <div className="min-w-0 flex-1">
                <CancelFormCard
                  form={form}
                  today={today}
                  namedPools={namedPools}
                  blocked={blocked}
                  onChange={(changes) => setForm((current) => ({ ...current, ...changes }))}
                />
              </div>
              <div className="min-w-0 desktop:w-[440px] desktop:flex-none">
                <CancelPreviewCard
                  preview={preview}
                  isFormValid={body !== null}
                  isCurrent={isCurrent}
                  isLoading={isLoading}
                  hasFailed={hasFailed}
                  outcome={outcome}
                  onRetry={retry}
                  onCancelClick={openConfirm}
                />
              </div>
            </div>
          )}
        </div>
      </main>

      <ConfirmDialog
        dialogRef={confirmDialogRef}
        title={`${actionLabel}?`}
        description={`${outcome} You can't undo this.`}
        onConfirm={confirmCancel}
        confirmLabel="Yes, continue"
        confirmPendingLabel="Canceling…"
        confirmDanger
        cancelLabel="Go back"
        isPending={isConfirming}
        {...(confirmError !== null && { errorMessage: confirmError })}
        onCancel={closeConfirm}
      />
    </div>
  );
}
