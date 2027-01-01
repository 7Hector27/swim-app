"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import SessionErrorText from "@/components/SessionErrorText";
import { redirectToPolicyUpdated } from "@/lib/policyAcceptanceRedirect";
import { startBookingShortfallTopupAction } from "@/content/AccountBalanceContent/actions";
import { formatDollars } from "@/lib/formatDollars";
import CreditReturnNotice from "./CreditReturnNotice";
import InsufficientFundsActions, { NotNowButton } from "./InsufficientFundsActions";
import type { CreditReturn } from "./useCreditReturn";
import {
  billableSwimmerCount,
  type BatchPatternPair,
  type BatchWeeklyOverride,
  type LessonDurationMinutes,
} from "@swim-app/shared";

type Duration = 30 | 45 | 60;

// Backwards-compatible single-attempt shape. Still used by the modal's
// `attempt` prop and by the single-mode "Finish your booking" resume
// banner — the stash itself now carries the broader mode-aware payload
// below, and this type maps 1:1 onto PendingSingleBooking (minus mode
// and stashedAt).
export interface PendingBooking {
  startsAt: string;
  durationMinutes: Duration;
  locationId: string;
  swimmerIds: string[];
}

// Full booking-mode-aware stash. Written before every Stripe redirect so
// the resume banner (single) or the calendar's resume effect (batch) can
// rehydrate the parent back into the picks they had queued up, from
// whichever path they took — "exact shortfall" top-up or "Buy a package."
//
// balanceBeforeCents is the balance when they left for Stripe, so the page can
// tell when the new credit has landed.
export type PendingBookingState = { balanceBeforeCents?: number } & (
  | ({
      mode: "single";
      stashedAt: string;
    } & PendingBooking)
  | {
      mode: "multiple";
      stashedAt: string;
      locationId: string;
      picks: Array<{
        startsAt: string;
        durationMinutes: Duration;
        swimmerIds: string[];
      }>;
    }
  | {
      mode: "recurring";
      stashedAt: string;
      locationId: string;
      pattern: BatchPatternPair[];
      startDate: string;
      weeks: number;
      // Weeks left out and times swapped on the review sheet.
      skips: number[];
      overrides: BatchWeeklyOverride[];
    }
);

// Where to send a parent back to so their saved booking is offered again.
export const RESUME_BOOKING_PATH = "/dashboard/book?resume=1";

// sessionStorage key — read by the resume banner on /book?resume=1.
const PENDING_KEY = "axiom:pending-booking";
// Stash expires one hour after it was written so a parent who abandoned
// a Stripe redirect yesterday doesn't get yanked back into stale picks.
const PENDING_TTL_MS = 60 * 60 * 1000;

function isDuration(value: unknown): value is Duration {
  return value === 30 || value === 45 || value === 60;
}

function isLessonDuration(value: unknown): value is LessonDurationMinutes {
  return value === 30 || value === 45 || value === 60;
}

// Skips and overrides were added later, so a payload without them is read as
// having none.
function parseSkips(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.filter((index): index is number => Number.isInteger(index) && index >= 0);
}

function parseOverrides(value: unknown): BatchWeeklyOverride[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return [];
    const { index, startsAt } = entry as Record<string, unknown>;
    if (typeof index !== "number" || typeof startsAt !== "string") return [];
    return [{ index, startsAt }];
  });
}

// Narrow sessionStorage payload → typed PendingBookingState. Returns
// null for malformed, missing, or expired data. The discriminator is
// the top-level `mode`; old payloads without a `mode` field are read
// as single-mode for backwards compatibility.
function parsePendingBooking(raw: string): PendingBookingState | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const record = parsed as Record<string, unknown>;

  // TTL check (missing stashedAt → treat as fresh for legacy payloads
  // written before the TTL field was added).
  if (typeof record.stashedAt === "string") {
    const stashedMs = Date.parse(record.stashedAt);
    if (!Number.isFinite(stashedMs)) return null;
    if (Date.now() - stashedMs > PENDING_TTL_MS) return null;
  }
  const stashedAt =
    typeof record.stashedAt === "string"
      ? record.stashedAt
      : new Date().toISOString();

  const mode = record.mode;
  const balanceBefore =
    typeof record.balanceBeforeCents === "number"
      ? { balanceBeforeCents: record.balanceBeforeCents }
      : {};

  if (mode === "multiple") {
    if (typeof record.locationId !== "string") return null;
    if (!Array.isArray(record.picks)) return null;
    const picks: Array<{
      startsAt: string;
      durationMinutes: Duration;
      swimmerIds: string[];
    }> = [];
    for (const raw of record.picks) {
      if (typeof raw !== "object" || raw === null) return null;
      const pick = raw as Record<string, unknown>;
      if (typeof pick.startsAt !== "string") return null;
      if (!isDuration(pick.durationMinutes)) return null;
      if (!Array.isArray(pick.swimmerIds)) return null;
      const ids = pick.swimmerIds.filter((id): id is string => typeof id === "string");
      if (ids.length === 0) return null;
      picks.push({
        startsAt: pick.startsAt,
        durationMinutes: pick.durationMinutes,
        swimmerIds: ids,
      });
    }
    if (picks.length === 0) return null;
    return {
      mode: "multiple",
      stashedAt,
      locationId: record.locationId,
      picks,
      ...balanceBefore,
    };
  }

  if (mode === "recurring") {
    if (typeof record.locationId !== "string") return null;
    if (typeof record.startDate !== "string") return null;
    if (typeof record.weeks !== "number" || !Number.isFinite(record.weeks)) {
      return null;
    }
    if (!Array.isArray(record.pattern)) return null;
    const pattern: BatchPatternPair[] = [];
    for (const raw of record.pattern) {
      if (typeof raw !== "object" || raw === null) return null;
      const pair = raw as Record<string, unknown>;
      if (typeof pair.weekday !== "number" || pair.weekday < 1 || pair.weekday > 7) {
        return null;
      }
      if (typeof pair.timeOfDay !== "string") return null;
      if (!isLessonDuration(pair.durationMinutes)) return null;
      if (!Array.isArray(pair.swimmerIds)) return null;
      const ids = pair.swimmerIds.filter((id): id is string => typeof id === "string");
      if (ids.length === 0) return null;
      pattern.push({
        weekday: pair.weekday,
        timeOfDay: pair.timeOfDay,
        durationMinutes: pair.durationMinutes,
        swimmerIds: ids,
      });
    }
    if (pattern.length === 0) return null;
    return {
      mode: "recurring",
      stashedAt,
      locationId: record.locationId,
      pattern,
      startDate: record.startDate,
      weeks: record.weeks,
      skips: parseSkips(record.skips),
      overrides: parseOverrides(record.overrides),
      ...balanceBefore,
    };
  }

  // Default + explicit "single". Legacy payloads (no `mode` field) ride
  // this branch too — they only ever carried a single-lesson shape.
  if (typeof record.startsAt !== "string") return null;
  if (!isDuration(record.durationMinutes)) return null;
  if (typeof record.locationId !== "string") return null;
  if (!Array.isArray(record.swimmerIds)) return null;
  return {
    mode: "single",
    stashedAt,
    startsAt: record.startsAt,
    durationMinutes: record.durationMinutes,
    locationId: record.locationId,
    swimmerIds: record.swimmerIds.filter((id): id is string => typeof id === "string"),
    ...balanceBefore,
  };
}

// Overload: callers may pass the legacy single-lesson shape (no mode /
// stashedAt) and have it stored as mode="single"; batch callers pass the
// full union variant directly.
export function stashPendingBooking(
  payload: (PendingBooking & { balanceBeforeCents?: number }) | PendingBookingState,
): void {
  const stashedAt = new Date().toISOString();
  const withMeta: PendingBookingState =
    "mode" in payload
      ? { ...payload, stashedAt }
      : { mode: "single", stashedAt, ...payload };
  try {
    window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(withMeta));
  } catch {
    // Private mode / quota — the resume path silently no-ops.
  }
}

export function readPendingBooking(): PendingBookingState | null {
  try {
    const raw = window.sessionStorage.getItem(PENDING_KEY);
    if (raw === null) return null;
    const parsed = parsePendingBooking(raw);
    if (parsed === null) {
      // Malformed or expired — drop the stale entry so future reads
      // don't keep paying the parse cost.
      window.sessionStorage.removeItem(PENDING_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function savedSwimmerIds(saved: PendingBookingState): string[] {
  if (saved.mode === "multiple") return saved.picks.flatMap((pick) => pick.swimmerIds);
  if (saved.mode === "recurring") return saved.pattern.flatMap((pair) => pair.swimmerIds);
  return saved.swimmerIds;
}

// The saved booking, only if it's for this family's swimmers. On a shared
// computer another parent may have signed out with picks still saved.
export function readPendingBookingForFamily(
  familySwimmerIds: ReadonlySet<string>,
): PendingBookingState | null {
  const saved = readPendingBooking();
  if (saved === null) return null;
  if (savedSwimmerIds(saved).some((swimmerId) => familySwimmerIds.has(swimmerId))) return saved;
  clearPendingBooking();
  return null;
}

export function clearPendingBooking(): void {
  try {
    window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // ignore
  }
}

interface InsufficientBalanceModalProps {
  balanceCents: number;
  priceCents: number;
  attempt: PendingBooking;
  alwaysChargeOneKidRate: boolean;
  creditReturn: CreditReturn;
  onClose: () => void;
}

// Mounted only while it's needed. Opens as a real modal dialog, so the browser
// keeps focus inside, closes it on Escape, and gives focus back afterwards.
export default function InsufficientBalanceModal({
  balanceCents,
  priceCents,
  attempt,
  alwaysChargeOneKidRate,
  creditReturn,
  onClose,
}: InsufficientBalanceModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [pending, startTransition] = useTransition();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  function saveAttempt() {
    stashPendingBooking({ ...attempt, balanceBeforeCents: balanceCents });
  }

  function handleAddCredit() {
    // Saved so /dashboard/book?resume=1 can offer this lesson again after the
    // parent comes back from Stripe.
    saveAttempt();
    setErrorMessage(null);
    startTransition(async () => {
      const result = await startBookingShortfallTopupAction(
        attempt.durationMinutes,
        billableSwimmerCount(attempt.swimmerIds.length, alwaysChargeOneKidRate),
        RESUME_BOOKING_PATH,
      );
      if (result.kind === "redirect") {
        window.location.href = result.url;
        return;
      }
      if (result.kind === "policy_acceptance_required") {
        redirectToPolicyUpdated(RESUME_BOOKING_PATH);
        return;
      }
      setErrorMessage(result.message);
    });
  }

  function handleBuyPackage() {
    saveAttempt();
    window.location.href = "/account/balance?resume=book";
  }

  // Closing the dialog fires onClose below, after focus has gone back.
  function handleNotNow() {
    dialogRef.current?.close();
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="insufficient-balance-title"
      className="fixed inset-x-0 top-auto bottom-0 mx-auto tablet:inset-0 tablet:m-auto h-fit w-full max-w-[480px] max-h-dvh overflow-y-auto bg-background rounded-t-card tablet:rounded-card border border-border p-6 backdrop:bg-ink/60"
    >
      <h2
        id="insufficient-balance-title"
        className="font-heading text-2xl leading-tight text-text"
      >
        Not enough balance
      </h2>
      <p className="font-body text-base text-text mt-3 tabular-nums">
        This lesson costs <span className="font-bold">{formatDollars(priceCents)}</span>.
        Your balance is <span className="font-bold">{formatDollars(balanceCents)}</span>.
      </p>

      {creditReturn.isCreditPending ? (
        <div className="mt-5 flex flex-col gap-3">
          <CreditReturnNotice
            status={creditReturn.status}
            balanceCents={balanceCents}
            onCheckAgain={creditReturn.checkAgain}
          />
          <NotNowButton onClick={handleNotNow} />
        </div>
      ) : (
        <>
          <p className="font-body text-sm text-text-secondary mt-2">
            Credit never expires, so anything extra stays on your balance.
          </p>
          {errorMessage !== null && (
            <p role="alert" className="font-body text-sm font-semibold text-danger mt-4">
              <SessionErrorText message={errorMessage} returnPath={RESUME_BOOKING_PATH} />
            </p>
          )}
          <div className="mt-6">
            <InsufficientFundsActions
              addCreditCents={priceCents}
              isAddingCredit={pending}
              onAddCredit={handleAddCredit}
              onBuyPackage={handleBuyPackage}
              onNotNow={handleNotNow}
            />
          </div>
        </>
      )}
    </dialog>
  );
}
