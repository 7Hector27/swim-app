"use client";

import { Fragment, useActionState, useEffect, useId, useRef, useState } from "react";

import styles from "@/components/ConfirmDialog/ConfirmDialog.module.css";
import { isBackdropClick } from "@/lib/isBackdropClick";

import { transferOwnershipAction } from "./actions";

interface Props {
  profileId: string;
  memberName: string;
  onClose: () => void;
  dialogRef: React.RefObject<HTMLDialogElement | null>;
}

export default function TransferOwnershipDialog({ profileId, memberName, onClose, dialogRef }: Props) {
  const [phase, setPhase] = useState<1 | 2>(1);
  const titleId = useId();
  const safeButtonRef = useRef<HTMLButtonElement>(null);
  const formId = `transfer-ownership-${profileId}`;

  const boundAction = transferOwnershipAction.bind(null, profileId);
  const [state, formAction, isPending] = useActionState(boundAction, { status: "idle" });

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    function handleClose() {
      setPhase(1);
    }
    dialog.addEventListener("close", handleClose);
    return () => dialog.removeEventListener("close", handleClose);
  }, [dialogRef]);

  // Each step has its own buttons, so changing step drops keyboard focus.
  // Put it on the button that changes nothing (Cancel or Back).
  useEffect(() => {
    if (dialogRef.current?.open) safeButtonRef.current?.focus();
  }, [phase, dialogRef]);

  function handleBackdropClick(event: React.MouseEvent<HTMLDialogElement>) {
    if (isBackdropClick(event)) onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClick={handleBackdropClick}
      className={styles.dialog}
    >
      {/* Hidden form — always mounted */}
      <form id={formId} action={formAction} className="hidden" />

      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h2
            id={titleId}
            className="text-lg font-heading font-semibold text-heading leading-tight"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            {phase === 1 ? `Transfer ownership to ${memberName}?` : "Are you sure?"}
          </h2>
          <p className="text-sm text-text-secondary leading-relaxed">
            {phase === 1
              ? `You'll become a manager of this household.`
              : "This can't be undone. You'll lose owner access immediately."}
          </p>
        </div>

        {state.status === "error" && (
          <p role="alert" aria-live="polite" className="text-sm text-danger">
            {state.message}
          </p>
        )}

        <div className="flex gap-3 justify-end">
          {/* The keys matter. Without them React reuses the Continue button as
              the submit button while its click is still running, and that same
              click then submits the transfer. */}
          {phase === 1 ? (
            <Fragment key="ask">
              <button
                ref={safeButtonRef}
                type="button"
                onClick={onClose}
                className="inline-flex items-center justify-center rounded-button border border-border text-text font-semibold text-sm px-5 h-11 transition-colors duration-150 hover:border-text-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setPhase(2)}
                className="inline-flex items-center justify-center rounded-button bg-button-primary-background text-button-primary-text font-bold text-sm px-5 h-11 transition-opacity hover:opacity-90"
              >
                Continue
              </button>
            </Fragment>
          ) : (
            <Fragment key="confirm">
              <button
                ref={safeButtonRef}
                type="button"
                onClick={() => setPhase(1)}
                className="inline-flex items-center justify-center rounded-button border border-border text-text font-semibold text-sm px-5 h-11 transition-colors duration-150 hover:border-text-secondary"
              >
                Back
              </button>
              <button
                type="submit"
                form={formId}
                disabled={isPending}
                className="inline-flex items-center justify-center rounded-button bg-danger text-button-danger-text font-bold text-sm px-5 h-11 transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                {isPending ? "Transferring…" : "Transfer ownership"}
              </button>
            </Fragment>
          )}
        </div>
      </div>
    </dialog>
  );
}
