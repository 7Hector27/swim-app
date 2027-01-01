"use server";

import type { ResendConfirmationBody } from "@swim-app/shared";

export type ResendConfirmationResult = "sent" | "limited" | "error";

// Asks the API for a new confirmation email. The API limits how often one
// email address can ask, so this can be called from a signed-out page.
export async function resendConfirmation(
  email: string,
  returnTo?: string,
): Promise<ResendConfirmationResult> {
  const body: ResendConfirmationBody = { email, ...(returnTo !== undefined && { returnTo }) };
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/auth/resend-confirmation`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    if (response.status === 429) return "limited";
    return response.ok ? "sent" : "error";
  } catch {
    return "error";
  }
}
