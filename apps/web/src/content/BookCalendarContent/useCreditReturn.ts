"use client";

// What happened on Stripe's page, for a parent who just came back to booking.
// The card payment clears first and the credit lands a few seconds later, so
// after a payment this checks the balance until the new credit shows up.

import { useCallback, useEffect, useRef, useState } from "react";

import { fetchBalanceForBookPageAction } from "./actions";
import { readPendingBooking } from "./InsufficientBalanceModal";

const CHECK_EVERY_MS = 2_000;
const MAX_CHECKS = 15;

export type CreditReturnStatus =
  | "none"
  | "cancelled"
  // Paid, but the balance from before the payment isn't known, so there is
  // nothing to compare the current balance with.
  | "paid"
  | "waiting"
  | "slow"
  // Checked again and still no new credit. The balance may have been spent in
  // the meantime, so the parent can add credit again if they need to.
  | "missing"
  | "landed";

interface Config {
  balanceCents: number | null;
  onBalance: (balanceCents: number) => void;
  onLanded: (balanceCents: number) => void;
}

export interface CreditReturn {
  status: CreditReturnStatus;
  // True while a payment went through and its credit isn't on the balance yet.
  isCreditPending: boolean;
  checkAgain: () => void;
  // Clears the message once the parent has booked.
  dismiss: () => void;
}

export function useCreditReturn({ balanceCents, onBalance, onLanded }: Config): CreditReturn {
  const [status, setStatus] = useState<CreditReturnStatus>("none");
  const balanceBeforeRef = useRef<number | null>(null);
  const hasCheckedAgainRef = useRef(false);
  const callbacksRef = useRef({ onBalance, onLanded });
  callbacksRef.current = { onBalance, onLanded };

  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get("topup");
    if (result === "cancelled") {
      setStatus("cancelled");
      return;
    }
    if (result !== "success") return;
    const balanceBefore = readPendingBooking()?.balanceBeforeCents ?? null;
    balanceBeforeRef.current = balanceBefore;
    if (balanceBefore === null) setStatus("paid");
    else if (balanceCents !== null && balanceCents > balanceBefore) setStatus("landed");
    else setStatus("waiting");
    // Reads the address and the balance the page opened with, once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (status !== "waiting") return;
    let isCancelled = false;
    let checkCount = 0;
    let timer: ReturnType<typeof setTimeout>;

    async function checkBalance() {
      checkCount += 1;
      const fresh = await fetchBalanceForBookPageAction().catch(() => null);
      if (isCancelled) return;
      if (fresh !== null) callbacksRef.current.onBalance(fresh);
      if (fresh !== null && fresh > (balanceBeforeRef.current ?? 0)) {
        callbacksRef.current.onLanded(fresh);
        setStatus("landed");
        return;
      }
      if (checkCount >= MAX_CHECKS) {
        setStatus(hasCheckedAgainRef.current ? "missing" : "slow");
        return;
      }
      timer = setTimeout(() => void checkBalance(), CHECK_EVERY_MS);
    }

    timer = setTimeout(() => void checkBalance(), CHECK_EVERY_MS);
    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [status]);

  const checkAgain = useCallback(() => {
    hasCheckedAgainRef.current = true;
    setStatus("waiting");
  }, []);
  const dismiss = useCallback(() => setStatus("none"), []);

  return {
    status,
    isCreditPending: status === "waiting" || status === "slow",
    checkAgain,
    dismiss,
  };
}
