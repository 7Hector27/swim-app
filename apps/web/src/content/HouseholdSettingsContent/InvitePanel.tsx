"use client";

import { useActionState, useEffect, useRef, useState } from "react";

import type { PendingInvite } from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import { generateInviteAction, revokeInviteAction } from "./actions";
import { hoursUntil } from "./helpers";

interface Props {
  pendingInvite: PendingInvite | null;
  nowIso: string;
}

export default function InvitePanel({ pendingInvite, nowIso }: Props) {
  const [generateState, generateFormAction, isGenerating] = useActionState(generateInviteAction, {
    status: "idle",
  });

  // The server's pending invite decides what is active. The raw link is only
  // shown while it still belongs to that invite, so a revoked one disappears.
  const freshUrl =
    generateState.status === "success" && generateState.id === pendingInvite?.id
      ? generateState.url
      : null;
  const activeExpiresAt = pendingInvite?.expiresAt ?? null;
  const activeInviteId = pendingInvite?.id ?? null;

  return (
    <div className="flex flex-col gap-4">
      {activeExpiresAt && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-bold text-heading">Active link</span>
            <ExpiryPill isoExpires={activeExpiresAt} nowIso={nowIso} />
          </div>

          {freshUrl ? (
            <ActiveLinkRow url={freshUrl} />
          ) : (
            <p className="text-sm text-text-secondary leading-relaxed">
              The current link is still valid. For privacy, we don{"\u2019"}t store the raw link,
              so re-opening the page hides it. Generate a new link to copy and share it again.
            </p>
          )}
        </div>
      )}

      {generateState.status === "error" && (
        <p role="alert" aria-live="polite" className="text-sm text-danger">
          {generateState.message}
        </p>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <form action={generateFormAction}>
          <button
            type="submit"
            disabled={isGenerating}
            className="inline-flex items-center justify-center h-11 px-5 rounded-button border-[1.5px] border-button-outline text-button-outline font-bold text-sm transition-opacity hover:opacity-80 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised"
          >
            {isGenerating ? "Generating\u2026" : "Generate new link"}
          </button>
        </form>

        {activeInviteId && <RevokeButton inviteId={activeInviteId} />}
      </div>
    </div>
  );
}

function ExpiryPill({ isoExpires, nowIso }: { isoExpires: string; nowIso: string }) {
  const [nowMs, setNowMs] = useState(() => new Date(nowIso).getTime());

  useEffect(() => {
    setNowMs(Date.now());
    const interval = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, []);

  const hours = hoursUntil(isoExpires, nowMs);
  return (
    <span className="inline-flex items-center px-2.5 py-[3px] rounded-button text-xs font-extrabold bg-pill-countdown-background text-pill-countdown-text">
      Expires in {hours} h
    </span>
  );
}

function ActiveLinkRow({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      inputRef.current?.select();
      document.execCommand?.("copy");
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="flex items-center gap-2 h-[52px] pl-4 pr-1.5 rounded-[14px] bg-surface-soft border border-border">
      <span className="flex items-center text-text-secondary" aria-hidden="true">
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
          <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
        </svg>
      </span>
      <input
        ref={inputRef}
        readOnly
        value={url}
        aria-label="Invite link"
        onFocus={(event) => event.currentTarget.select()}
        className="flex-1 min-w-0 bg-transparent border-none text-sm text-text truncate rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      />
      <button
        type="button"
        onClick={handleCopy}
        className="flex-none inline-flex items-center gap-1.5 h-11 px-3.5 rounded-button bg-ink text-background text-xs font-bold transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-soft"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15V5a2 2 0 0 1 2-2h10" />
        </svg>
        <span role="status" aria-live="polite">
          {copied ? "Copied!" : "Copy"}
        </span>
      </button>
    </div>
  );
}

function RevokeButton({ inviteId }: { inviteId: string }) {
  const formId = `revoke-invite-${inviteId}`;
  const revokeDialogRef = useRef<HTMLDialogElement>(null);
  const boundRevoke = revokeInviteAction.bind(null, inviteId);
  const [revokeState, revokeAction, isRevoking] = useActionState(boundRevoke, { status: "idle" });

  function handleRevokeClick() {
    revokeDialogRef.current?.showModal();
  }

  function handleRevokeCancel() {
    revokeDialogRef.current?.close();
  }

  return (
    <>
      <form id={formId} action={revokeAction} className="hidden" />
      <button
        type="button"
        onClick={handleRevokeClick}
        className="inline-flex items-center justify-center h-11 px-4 rounded-button text-danger font-bold text-sm transition-opacity hover:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised"
      >
        Revoke link
      </button>
      <ConfirmDialog
        dialogRef={revokeDialogRef}
        title="Revoke invite link?"
        description="Anyone with the link will no longer be able to use it."
        formId={formId}
        confirmLabel="Revoke"
        isPending={isRevoking}
        {...(revokeState.status === "error" && { errorMessage: revokeState.message })}
        onCancel={handleRevokeCancel}
      />
    </>
  );
}
