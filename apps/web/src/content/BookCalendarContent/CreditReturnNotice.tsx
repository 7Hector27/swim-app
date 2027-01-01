"use client";

import { formatDollars } from "@/lib/formatDollars";

import type { CreditReturnStatus } from "./useCreditReturn";

interface Props {
  status: CreditReturnStatus;
  balanceCents: number | null;
  onCheckAgain: () => void;
}

function noticeCopy(
  status: CreditReturnStatus,
  balanceCents: number | null,
): { title: string; detail: string } | null {
  switch (status) {
    case "none":
      return null;
    case "cancelled":
      return { title: "Payment cancelled", detail: "You weren't charged, and no credit was added." };
    case "paid":
      return {
        title: "Payment received",
        detail: "Your credit shows on your balance as soon as it's added.",
      };
    case "waiting":
      return {
        title: "Payment received",
        detail: "Your credit is on its way. This takes a few seconds.",
      };
    case "slow":
      return {
        title: "Payment received",
        detail: "Your credit is taking longer than usual. You don't need to pay again.",
      };
    case "missing":
      return {
        title: "We don't see new credit yet",
        detail: "If your card was charged, contact Coach Jason before paying again.",
      };
    case "landed":
      return {
        title: "Your credit was added",
        detail:
          balanceCents === null
            ? "You can finish booking now."
            : `Your balance is ${formatDollars(balanceCents)}. You can finish booking now.`,
      };
  }
}

// Tells a parent back from Stripe whether they paid. Shown on the page and
// again inside the "not enough balance" windows, where it replaces the buttons
// that ask for money.
export default function CreditReturnNotice({ status, balanceCents, onCheckAgain }: Props) {
  const copy = noticeCopy(status, balanceCents);
  return (
    <div role="status" className={copy === null ? "sr-only" : ""}>
      {copy !== null && (
        <div
          data-testid="credit-return-notice"
          className="rounded-card border border-border bg-surface-raised p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <p className="text-base font-bold text-heading">{copy.title}</p>
            <p className="text-sm text-text mt-0.5">{copy.detail}</p>
          </div>
          {status === "slow" && (
            <button
              type="button"
              onClick={onCheckAgain}
              className="min-h-[44px] px-5 rounded-button border-2 border-button-outline text-button-outline text-sm font-bold cursor-pointer transition-opacity duration-150 motion-reduce:transition-none hover:opacity-70 active:scale-[0.97] motion-reduce:transform-none"
            >
              Check again
            </button>
          )}
        </div>
      )}
    </div>
  );
}
