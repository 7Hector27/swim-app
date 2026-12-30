"use client";

import { useEffect, useId, useRef } from "react";
import type { CSSProperties, MouseEvent, ReactNode } from "react";

import styles from "./SideSheet.module.css";

interface SideSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  // Drawer width on tablet and up. Phones always use the full width.
  width?: "narrow" | "wide";
  children: ReactNode;
  "data-testid"?: string;
}

const DRAWER_WIDTHS = { narrow: "440px", wide: "720px" } as const;

// Bottom sheet on phones, right-hand drawer on larger screens. A native
// <dialog>, so focus trapping, Escape and focus return come from the browser.
export default function SideSheet({
  open,
  onClose,
  title,
  subtitle,
  width = "narrow",
  children,
  "data-testid": testId,
}: SideSheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Clicks inside the sheet land on its children; only the backdrop reports
  // the dialog itself as the target.
  function handleDialogClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) onClose();
  }

  // Dialogs opened from inside the sheet bubble their own close event here.
  function handleDialogClose(event: React.SyntheticEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClick={handleDialogClick}
      onClose={handleDialogClose}
      {...(testId !== undefined && { "data-testid": testId })}
      className={`${styles.sheet} overflow-hidden rounded-t-media border-t border-border bg-surface-raised text-text tablet:rounded-none tablet:border-t-0 tablet:border-l`}
      style={{ "--sheet-width": DRAWER_WIDTHS[width] } as CSSProperties}
    >
      <div className={`${styles.body} flex flex-col`}>
        <span
          aria-hidden="true"
          className="mx-auto mt-2 h-1 w-10 flex-none rounded-full bg-border tablet:hidden"
        />
        <header className="flex flex-none items-start justify-between gap-3 border-b border-border px-5 pt-3 pb-4 tablet:px-6 tablet:pt-5">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg text-heading">
              {title}
            </h2>
            {subtitle !== undefined && (
              <p className="mt-1 text-sm text-text-secondary">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-11 w-11 flex-none items-center justify-center rounded-full border border-border text-text transition-transform duration-150 active:scale-[0.97]"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 tablet:px-6">
          {children}
        </div>
      </div>
    </dialog>
  );
}
