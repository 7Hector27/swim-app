"use client";

import { useState, useTransition } from "react";
import type { ClaimLinkInfo } from "@swim-app/shared";

import { generateClaimLink, revokeClaimLink } from "./unlinkedActions";

interface Props {
  swimmerId: string;
  initialLink: ClaimLinkInfo | null;
}

function formatExpiresAt(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export default function ClaimLinkCard({ swimmerId, initialLink }: Props) {
  // live row metadata. id/expiresAt describe the current link. url holds
  // the raw token URL, which is only in memory while the coach has the
  // generate response in view. Reload wipes it; that is intentional.
  const [link, setLink] = useState<ClaimLinkInfo | null>(initialLink);
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const onGenerate = () => {
    setError(null);
    startTransition(async () => {
      const result = await generateClaimLink(swimmerId);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setLink({
        id: result.data.id,
        expiresAt: result.data.expiresAt,
        createdAt: result.data.createdAt,
      });
      setUrl(result.data.url);
      setCopied(false);
    });
  };

  const onRevoke = () => {
    if (!link) return;
    setError(null);
    startTransition(async () => {
      const result = await revokeClaimLink(swimmerId, link.id);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setLink(null);
      setUrl(null);
      setCopied(false);
    });
  };

  const onCopy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setError("Could not copy. Select the link and copy it manually.");
    }
  };

  return (
    <section
      aria-label="Claim link"
      className="rounded-lg border border-border bg-background p-4 flex flex-col gap-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
          Claim link
        </h3>
        {link && (
          <span className="text-xs text-text-secondary">
            Expires {formatExpiresAt(link.expiresAt)}
          </span>
        )}
      </div>

      {!link && (
        <>
          <p className="text-sm text-text-secondary">
            Generate a single-use link the parent can open to accept this
            swimmer into their family. The link is valid for 72 hours.
          </p>
          <div>
            <button
              type="button"
              onClick={onGenerate}
              disabled={pending}
              className="rounded-button px-3 min-h-[40px] text-sm font-semibold bg-button-primary-background text-button-primary-text disabled:opacity-60"
            >
              {pending ? "Creating." : "Create claim link"}
            </button>
          </div>
        </>
      )}

      {link && url && (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-text-secondary">
            Copy this link and send it to the parent. It only shows once.
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="text"
              readOnly
              value={url}
              onFocus={(event) => event.currentTarget.select()}
              className="flex-1 min-w-0 h-10 px-2 rounded-button border border-border bg-surface-soft text-text text-sm"
            />
            <button
              type="button"
              onClick={onCopy}
              className="rounded-button px-3 min-h-[40px] text-sm font-semibold border border-border text-text"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}

      {link && !url && (
        <p className="text-sm text-text-secondary">
          A live link exists, but the full URL was only shown when it was
          created. Revoke and regenerate if the parent lost it.
        </p>
      )}

      {link && (
        <div className="flex gap-2 flex-wrap">
          <button
            type="button"
            onClick={onGenerate}
            disabled={pending}
            className="rounded-button px-3 min-h-[40px] text-sm font-semibold border border-border text-text disabled:opacity-60"
          >
            {pending ? "Working." : "Regenerate"}
          </button>
          <button
            type="button"
            onClick={onRevoke}
            disabled={pending}
            className="rounded-button px-3 min-h-[40px] text-sm font-semibold border border-error text-error disabled:opacity-60"
          >
            Revoke
          </button>
        </div>
      )}

      {error && <p className="text-xs text-error">{error}</p>}
    </section>
  );
}
