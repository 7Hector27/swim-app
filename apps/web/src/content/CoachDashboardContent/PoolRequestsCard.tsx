"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import type { CoachPendingHomePool } from "@swim-app/shared";

import InlineError from "@/components/InlineError";

import {
  approvePoolRequestAction,
  rejectPoolRequestAction,
} from "./poolRequestsActions";
import styles from "./PoolRequestsCard.module.css";

// Matches the 220ms exit on `.row[data-exiting="true"]`. Keep in sync.
const ROW_EXIT_MS = 220;

type SectionResult = { ok: true; data: CoachPendingHomePool[] } | { ok: false };

interface Props {
  initialItems: CoachPendingHomePool[];
  initialResult?: SectionResult;
}

// Coach dashboard card for pending home-pool approval requests.
// Mirrors BookingRequestsCard in layout + styling. Rendered as a
// sibling to it. The card hides entirely when no pending request
// exists so the sidebar stays quiet on quiet weeks.
export default function PoolRequestsCard({ initialItems, initialResult }: Props) {
  const [items, setItems] = useState(initialItems);
  // Rows flip to data-exiting="true" after a successful approve/reject
  // so the CSS transition can run before the parent unmounts the row.
  const [exitingIds, setExitingIds] = useState<Set<string>>(() => new Set());
  // One timer per exiting pool id. Cleared on unmount so leaving the
  // dashboard mid-animation doesn't fire setState on an unmounted card.
  const exitTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );
  useEffect(() => {
    const timers = exitTimersRef.current;
    return () => {
      timers.forEach(clearTimeout);
      timers.clear();
    };
  }, []);

  if (initialResult && !initialResult.ok) {
    return (
      <div className="rounded-card border border-border p-5">
        <h3 className="text-base font-semibold text-heading mb-2">Pool requests</h3>
        <InlineError message="Couldn't load pool requests." reloadOnRetry />
      </div>
    );
  }

  if (items.length === 0) return null;

  function handleDone(poolId: string) {
    setExitingIds((prev) => {
      const next = new Set(prev);
      next.add(poolId);
      return next;
    });
    const timer = setTimeout(() => {
      exitTimersRef.current.delete(poolId);
      setItems((prev) => prev.filter((other) => other.poolId !== poolId));
      setExitingIds((prev) => {
        const next = new Set(prev);
        next.delete(poolId);
        return next;
      });
    }, ROW_EXIT_MS);
    exitTimersRef.current.set(poolId, timer);
  }

  return (
    <div className="rounded-card border border-border p-5" data-testid="pool-requests-card">
      <h3 className="text-base font-semibold text-heading mb-4">Pool requests</h3>
      <div className="flex flex-col divide-y divide-border">
        {items.map((item) => (
          <PoolRequestRow
            key={item.poolId}
            item={item}
            exiting={exitingIds.has(item.poolId)}
            onDone={handleDone}
          />
        ))}
      </div>
    </div>
  );
}

interface RowProps {
  item: CoachPendingHomePool;
  exiting: boolean;
  onDone: (poolId: string) => void;
}

function PoolRequestRow({ item, exiting, onDone }: RowProps) {
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const reasonInputRef = useRef<HTMLTextAreaElement>(null);
  const reasonFieldId = useId();
  // Ref-based in-flight guard. Flipped synchronously on the first
  // click so a second click within the same tick bails, and reset in
  // a `finally` so a failed request leaves the button usable again.
  // Belt-and-braces with the `inert` attribute on the row — inert
  // blocks real user clicks during the exit transition, this ref
  // covers synthesized events (tests, programmatic focus) where the
  // browser's inert semantics don't apply.
  const inFlightRef = useRef(false);

  const driveLabel =
    item.driveMinutes !== null && item.defaultSharedPoolName !== null
      ? `${item.driveMinutes} min from ${item.defaultSharedPoolName}`
      : "Drive time unavailable";

  const addressLabel = [item.address, item.city]
    .filter((part) => part && part.length > 0)
    .join(", ");

  function handleApprove() {
    if (inFlightRef.current || exiting) return;
    inFlightRef.current = true;
    setError(null);
    startTransition(async () => {
      const result = await approvePoolRequestAction(item.householdId, item.poolId);
      if (result.kind !== "ok") {
        // Reset the guard only on failure so the user can retry;
        // success keeps it locked because the row is already playing
        // its exit animation and will unmount in POOL_ROW_EXIT_MS.
        inFlightRef.current = false;
        setError(result.message);
        return;
      }
      onDone(item.poolId);
    });
  }

  function openReject() {
    setError(null);
    setRejectOpen(true);
    // Focus the reason input once it mounts.
    setTimeout(() => reasonInputRef.current?.focus(), 0);
  }

  function cancelReject() {
    setRejectOpen(false);
    setReason("");
    setError(null);
  }

  function handleReject() {
    if (inFlightRef.current || exiting) return;
    inFlightRef.current = true;
    const trimmed = reason.trim();
    setError(null);
    startTransition(async () => {
      // Empty note is allowed — the API stores null and the rejection
      // email omits the note line cleanly when none is supplied.
      const payload = trimmed.length > 0 ? { reason: trimmed } : {};
      const result = await rejectPoolRequestAction(
        item.householdId,
        item.poolId,
        payload,
      );
      if (result.kind !== "ok") {
        inFlightRef.current = false;
        setError(result.message);
        return;
      }
      onDone(item.poolId);
    });
  }

  return (
    <div
      className={`${styles.row} flex flex-col gap-3 py-4 first:pt-0 last:pb-0`}
      data-exiting={exiting || undefined}
      inert={exiting || undefined}
    >
      <div className="flex flex-col gap-0.5">
        <p className="text-sm font-semibold text-text">{item.householdName}</p>
        <Link
          href={`/coach/families/${item.householdId}`}
          className="text-sm font-semibold text-link hover:text-link-hover transition-colors duration-150"
        >
          {item.poolName}
        </Link>
        {addressLabel.length > 0 && (
          <p className="text-xs text-text-secondary">{addressLabel}</p>
        )}
        <p className="text-xs text-text-secondary">{driveLabel}</p>
      </div>

      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}

      {!rejectOpen ? (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={handleApprove}
            disabled={isPending}
            data-testid={`pool-request-approve-${item.poolId}`}
            className="flex-1 rounded-button bg-button-primary-background text-button-primary-text font-semibold text-xs h-9 transition-opacity hover:opacity-90 active:scale-[0.97] disabled:opacity-50"
          >
            {isPending ? "Approving\u2026" : "Approve"}
          </button>
          <button
            type="button"
            onClick={openReject}
            disabled={isPending}
            data-testid={`pool-request-reject-open-${item.poolId}`}
            className="flex-1 rounded-button border border-border text-text-secondary font-semibold text-xs h-9 hover:bg-surface-soft transition-colors duration-150 disabled:opacity-50"
          >
            Reject
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <label
            htmlFor={reasonFieldId}
            className="text-xs font-semibold text-text"
          >
            Note to the family (optional)
          </label>
          <textarea
            id={reasonFieldId}
            ref={reasonInputRef}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={3}
            maxLength={500}
            disabled={isPending}
            data-testid={`pool-request-reject-reason-${item.poolId}`}
            className="rounded-[12px] border border-border bg-background text-text text-sm px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-focus-ring)] disabled:opacity-50"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleReject}
              disabled={isPending}
              data-testid={`pool-request-reject-confirm-${item.poolId}`}
              className="flex-1 rounded-button bg-danger text-button-primary-text font-semibold text-xs h-9 transition-opacity hover:opacity-90 active:scale-[0.97] disabled:opacity-50"
            >
              {isPending ? "Rejecting\u2026" : "Reject"}
            </button>
            <button
              type="button"
              onClick={cancelReject}
              disabled={isPending}
              data-testid={`pool-request-reject-cancel-${item.poolId}`}
              className="flex-1 rounded-button border border-border text-text-secondary font-semibold text-xs h-9 hover:bg-surface-soft transition-colors duration-150 disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
