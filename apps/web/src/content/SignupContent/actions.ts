"use server";

import { isSafeReturnTo, SignUpBodySchema } from "@swim-app/shared";

import { publicEnv } from "@/lib/env";
import { mapZodErrors } from "@/lib/mapZodErrors";
import { createClient } from "@/lib/supabase/server";
import { mapApiResponse, type SignupState } from "./helpers";

export type ResendConfirmationState =
  | { status: "idle" }
  | { status: "sent" }
  | { status: "error"; message: string };

export async function signup(
  _prev: SignupState,
  formData: FormData,
): Promise<SignupState> {
  const returnToRaw = formData.get("returnTo");
  const returnTo =
    typeof returnToRaw === "string" && isSafeReturnTo(returnToRaw, publicEnv.siteUrl)
      ? returnToRaw
      : undefined;

  const passwordRaw = formData.get("password");
  const confirmPasswordRaw = formData.get("confirmPassword");

  if (
    typeof passwordRaw === "string" &&
    typeof confirmPasswordRaw === "string" &&
    passwordRaw !== confirmPasswordRaw
  ) {
    return {
      status: "field_errors",
      errors: { confirmPassword: "Passwords don't match." },
    };
  }

  // ADR 036 Phase 8 Part B Stop 3: carry the three policy versions the
  // server-rendered page actually showed. Hidden inputs on
  // SignupContent.tsx carry the TERMS_VERSION / PRIVACY_VERSION /
  // PAYMENTS_REFUND_VERSION constants from @swim-app/shared, so the
  // browser cannot submit a version it did not see.
  const termsVersion = (formData.get("termsVersion") as string | null) ?? "";
  const privacyVersion = (formData.get("privacyVersion") as string | null) ?? "";
  const paymentsRefundVersion =
    (formData.get("paymentsRefundVersion") as string | null) ?? "";

  const raw = {
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    phone: (formData.get("phone") as string | null)?.trim() || null,
    password: passwordRaw,
    birthDate: formData.get("birthDate"),
    acceptedTerms: formData.get("acceptedTerms") === "on",
    acceptedPolicyVersions: {
      terms: termsVersion,
      privacy: privacyVersion,
      payments_refund: paymentsRefundVersion,
    },
    ...(returnTo !== undefined && { returnTo }),
  };

  const parsed = SignUpBodySchema.safeParse(raw);
  if (!parsed.success) {
    return { status: "field_errors", errors: mapZodErrors(parsed.error.issues) };
  }

  let responseBody: unknown = null;
  const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(parsed.data),
  });

  if (response.status !== 201) {
    try {
      responseBody = await response.json();
    } catch {
      // non-JSON body
    }
  }

  return mapApiResponse(response.status, responseBody, {
    email: parsed.data.email,
    ...(returnTo !== undefined && { returnTo }),
  });
}

// Resend the Supabase signup-confirmation email for a given address.
// Supabase's `auth.resend({ type: "signup", email })` works without a
// session (the user hasn't confirmed yet, so there is none). The server
// never leaks whether the account exists: any Supabase error is
// collapsed into a plain string we don't differentiate on the client.
// Supabase has its own per-email resend throttle, and the client-side
// 60s cooldown mirrors that so users can't hammer the button.
export async function resendConfirmationAction(
  _prev: ResendConfirmationState,
  formData: FormData,
): Promise<ResendConfirmationState> {
  const emailRaw = formData.get("email");
  const returnToRaw = formData.get("returnTo");
  if (typeof emailRaw !== "string" || emailRaw.length === 0) {
    // No email to act on. Keep the surface quiet so we don't leak
    // anything about state — return "sent" to the UI so the countdown
    // starts and the copy stays the same.
    return { status: "sent" };
  }
  const safeReturnTo =
    typeof returnToRaw === "string" && isSafeReturnTo(returnToRaw, publicEnv.siteUrl)
      ? returnToRaw
      : null;
  const confirmBase = `${publicEnv.siteUrl}/auth/confirm`;
  const emailRedirectTo =
    safeReturnTo !== null
      ? `${confirmBase}?returnTo=${encodeURIComponent(safeReturnTo)}`
      : `${confirmBase}?`;

  const supabase = await createClient();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: emailRaw,
    options: { emailRedirectTo },
  });
  if (error) {
    // Still surface "sent" to the UI so the copy and timing don't
    // enumerate accounts. Server logs can capture the real error via
    // Supabase's dashboard; the client doesn't need to know.
    return { status: "sent" };
  }
  return { status: "sent" };
}
