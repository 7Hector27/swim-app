"use client";

import { useEffect, useState, useTransition } from "react";

import Button from "@/components/Button";
import { resendConfirmation, type ResendConfirmationResult } from "@/lib/actions/resendConfirmation";

interface ResendConfirmationButtonProps {
  email: string;
  returnTo?: string;
}

// The API allows one email a minute. The countdown shows that wait, so
// nobody taps into a refusal.
const WAIT_SECONDS = 60;

const RESULT_MESSAGES: Record<ResendConfirmationResult, string> = {
  sent: "A new link is on its way. It can take a minute. Check your spam folder too.",
  limited: "You've asked for a few emails already. Wait a while, then try again.",
  error: "We couldn't send the email. Please try again in a moment.",
};

export default function ResendConfirmationButton({
  email,
  returnTo,
}: ResendConfirmationButtonProps) {
  const [result, setResult] = useState<ResendConfirmationResult | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [isSending, startSending] = useTransition();

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  const isWaiting = isSending || secondsLeft > 0;

  function handleClick() {
    if (isWaiting) return;
    startSending(async () => {
      const nextResult = await resendConfirmation(email, returnTo);
      setResult(nextResult);
      if (nextResult !== "error") setSecondsLeft(WAIT_SECONDS);
    });
  }

  function buttonLabel(): string {
    if (isSending) return "Sending…";
    return secondsLeft > 0 ? `Send again in ${secondsLeft}s` : "Send it again";
  }

  return (
    <div className="flex flex-col gap-3">
      {/* aria-disabled keeps keyboard focus on the button during the wait. */}
      <Button
        type="button"
        onClick={handleClick}
        aria-disabled={isWaiting}
        className="w-full aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
        data-testid="resend-confirmation"
      >
        {buttonLabel()}
      </Button>
      <p
        role="status"
        className={`text-sm ${result === "error" ? "text-danger" : "text-text-secondary"}`}
      >
        {result === null ? "" : RESULT_MESSAGES[result]}
      </p>
    </div>
  );
}
