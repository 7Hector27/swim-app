import type { ReactNode } from "react";
import type { LessonLocation } from "@swim-app/shared";

import { HOME_POOL_STATUS_LABELS } from "@/lib/homePools";

interface Props {
  pool: LessonLocation;
  // Viewers can see the family's pools but not change them.
  canManage: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onMakeDefault: () => void;
  savingDefault: boolean;
  // True while a form or dialog is open or something is saving.
  isLocked: boolean;
  // The edit form, while this pool is being edited.
  children?: ReactNode;
}

export default function PoolCard({
  pool,
  canManage,
  onEdit,
  onDelete,
  onMakeDefault,
  savingDefault,
  isLocked,
  children,
}: Props) {
  const canMakeDefault = pool.approvalStatus === "approved" && !pool.isDefaultHomePool;
  return (
    <li
      className="bg-surface-raised border border-border rounded-card p-5 tablet:p-6 flex flex-col gap-4"
      data-testid="account-pools-row"
    >
      <div className="flex gap-3 items-start">
        <span
          aria-hidden="true"
          className="flex-none w-10 h-10 rounded-[12px] bg-surface-soft text-accent flex items-center justify-center"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" />
            <circle cx="12" cy="10" r="2.5" />
          </svg>
        </span>
        <div className="flex-1 min-w-0 flex flex-col gap-2">
          <div>
            <div className="text-base font-extrabold text-heading wrap-anywhere">{pool.name}</div>
            <div className="mt-0.5 text-sm text-text-secondary">
              {pool.address}, {pool.city}, {pool.state} {pool.zip}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {pool.isDefaultHomePool && <DefaultChip />}
            <StatusChip status={pool.approvalStatus} />
          </div>
          {pool.approvalStatus === "rejected" && pool.approvalReason !== null && (
            <p
              className="text-xs text-text-secondary"
              data-testid="account-pools-rejection-reason"
            >
              Reason: {pool.approvalReason}
            </p>
          )}
        </div>
        {canManage && (
          <div className="hidden tablet:flex flex-none gap-1.5">
            <ActionButtons
              testIdSuffix=""
              canMakeDefault={canMakeDefault}
              savingDefault={savingDefault}
              isLocked={isLocked}
              onEdit={onEdit}
              onDelete={onDelete}
              onMakeDefault={onMakeDefault}
            />
          </div>
        )}
      </div>

      {pool.approvalStatus === "pending" && (
        <p
          className="rounded-[12px] bg-surface-soft px-3 py-2.5 text-sm leading-relaxed text-text-secondary"
          data-testid="account-pools-pending-note"
        >
          Coach Jason needs to approve this pool before you can book lessons
          there. You&apos;ll get an email when he decides.
        </p>
      )}

      {canManage && (
        <div className="tablet:hidden pt-3 border-t border-border flex flex-wrap gap-1.5">
          <ActionButtons
            testIdSuffix="-mobile"
            canMakeDefault={canMakeDefault}
            savingDefault={savingDefault}
            isLocked={isLocked}
            onEdit={onEdit}
            onDelete={onDelete}
            onMakeDefault={onMakeDefault}
          />
        </div>
      )}

      {children}
    </li>
  );
}

interface ActionButtonsProps {
  // Suffix appended to data-testid values so the phone and tablet/desktop
  // action rows (both rendered into the DOM and hidden via CSS at the
  // other breakpoint) don't produce duplicate test ids.
  testIdSuffix: string;
  canMakeDefault: boolean;
  savingDefault: boolean;
  isLocked: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onMakeDefault: () => void;
}

function ActionButtons({
  testIdSuffix,
  canMakeDefault,
  savingDefault,
  isLocked,
  onEdit,
  onDelete,
  onMakeDefault,
}: ActionButtonsProps) {
  return (
    <>
      <button
        type="button"
        onClick={onEdit}
        disabled={isLocked}
        data-testid={`account-pools-edit${testIdSuffix}`}
        className="inline-flex items-center justify-center min-h-11 px-4 rounded-full border border-border text-sm font-bold text-heading transition-colors duration-150 hover:bg-surface-soft active:scale-[0.97] motion-reduce:transform-none disabled:opacity-60"
      >
        Edit
      </button>
      {canMakeDefault && (
        <button
          type="button"
          onClick={onMakeDefault}
          disabled={isLocked}
          data-testid={`account-pools-make-default${testIdSuffix}`}
          className="inline-flex items-center justify-center min-h-11 px-4 rounded-full border border-border text-sm font-bold text-heading transition-colors duration-150 hover:bg-surface-soft active:scale-[0.97] motion-reduce:transform-none disabled:opacity-60"
        >
          {savingDefault ? "Saving\u2026" : "Make default"}
        </button>
      )}
      <button
        type="button"
        onClick={onDelete}
        disabled={isLocked}
        data-testid={`account-pools-delete${testIdSuffix}`}
        className="inline-flex items-center justify-center min-h-11 px-4 rounded-full text-sm font-bold text-danger transition-colors duration-150 hover:bg-surface-soft active:scale-[0.97] motion-reduce:transform-none disabled:opacity-60"
      >
        Delete
      </button>
    </>
  );
}

function DefaultChip() {
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-pill-manager-background text-pill-manager-text text-xs font-extrabold"
      data-testid="account-pools-default-chip"
    >
      <svg
        aria-hidden="true"
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.5 2.9 1-6.1L3.2 9.5l6.1-.9z" />
      </svg>
      Default
    </span>
  );
}

function StatusChip({ status }: { status: LessonLocation["approvalStatus"] }) {
  if (status === "approved") {
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-pill-countdown-background text-pill-countdown-text text-xs font-extrabold"
        data-testid="account-pools-approved-chip"
      >
        <svg
          aria-hidden="true"
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
        {HOME_POOL_STATUS_LABELS.approved}
      </span>
    );
  }
  if (status === "pending") {
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-pill-pending-background text-pill-pending-text text-xs font-extrabold"
        data-testid="account-pools-pending-chip"
      >
        <svg
          aria-hidden="true"
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
        {HOME_POOL_STATUS_LABELS.pending}
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-danger text-xs font-extrabold border border-danger"
      data-testid="account-pools-rejected-chip"
    >
      <svg
        aria-hidden="true"
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M15 9l-6 6M9 9l6 6" />
      </svg>
      {HOME_POOL_STATUS_LABELS.rejected}
    </span>
  );
}
