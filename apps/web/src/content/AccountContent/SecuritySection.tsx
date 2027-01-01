"use client";

import { useEffect, useRef, useState } from "react";

import Button from "@/components/Button";

import { logout } from "./actions";
import ChangePasswordForm from "./ChangePasswordForm";
import styles from "./AccountContent.module.css";

// Security card. The password form sits behind an outlined "Change
// password" button that reveals it with a 200ms height + opacity
// animation (grid-template-rows 0fr -> 1fr trick) and moves focus to
// the current-password field once the row is fully visible. Below the
// password row is a divider + log out row.
export default function SecuritySection() {
  const headingId = "account-security-heading";
  const [open, setOpen] = useState(false);
  // Bumped on Cancel so the form remounts empty: no typed passwords or old
  // messages when it is opened again.
  const [formKey, setFormKey] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelId = "account-change-password-panel";

  useEffect(() => {
    if (!open) return;
    // Wait for the reveal animation (200ms) to settle before focusing
    // so screen readers announce the field once, not mid-transition.
    const handle = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const firstInput = panel.querySelector<HTMLInputElement>(
        "input#currentPassword",
      );
      firstInput?.focus();
    }, 200);
    return () => window.clearTimeout(handle);
  }, [open]);

  function handleCancel() {
    setOpen(false);
    setFormKey((previousKey) => previousKey + 1);
    // Return focus to the trigger so keyboard users land back on it.
    window.setTimeout(() => {
      toggleRef.current?.focus();
    }, 0);
  }

  return (
    <section
      id="security"
      aria-labelledby={headingId}
      className="flex flex-col gap-5 rounded-card border border-border p-6 scroll-mt-32 desktop:scroll-mt-[calc(var(--header-height)+1rem)]"
    >
      <div className="flex items-start gap-3.5">
        <span
          aria-hidden="true"
          className="w-10 h-10 rounded-[12px] bg-surface-soft text-heading grid place-items-center shrink-0"
        >
          <LockIcon />
        </span>
        <div>
          <h2
            id={headingId}
            className="font-heading text-2xl text-heading"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            Security
          </h2>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-text font-semibold">Password</p>
            <p className="text-sm text-text-secondary mt-0.5">
              Change the password you sign in with.
            </p>
          </div>
          {!open && (
            <Button
              ref={toggleRef}
              type="button"
              variant="outline"
              aria-expanded={false}
              aria-controls={panelId}
              onClick={() => setOpen(true)}
              data-testid="account-change-password-toggle"
            >
              Change password
            </Button>
          )}
        </div>

        <div
          id={panelId}
          data-testid="account-change-password-panel"
          data-state={open ? "open" : "closed"}
          className={`${styles.passwordReveal} ${open ? styles.passwordRevealOpen : ""}`}
          inert={!open}
        >
          <div className={styles.passwordRevealInner}>
            <div ref={panelRef} className="pt-4 pb-1">
              <ChangePasswordForm key={formKey} onCancel={handleCancel} />
            </div>
          </div>
        </div>
      </div>

      <div className="h-px bg-border" aria-hidden="true" />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-text font-semibold">Log out</p>
          <p className="text-sm text-text-secondary mt-0.5">
            Sign out of this device. You can sign back in anytime.
          </p>
        </div>
        <form action={logout}>
          <Button type="submit" variant="outline">
            Log out
          </Button>
        </form>
      </div>
    </section>
  );
}

function LockIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 018 0v3" />
    </svg>
  );
}
