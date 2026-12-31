"use server";

import { ForgotPasswordBodySchema } from "@swim-app/shared";

export type ForgotPasswordState =
  | { status: "idle"; message: null }
  | { status: "submitted"; message: string }
  | { status: "error"; message: string }
  | { status: "field_error"; emailError: string };

const GENERIC_SUBMITTED_MESSAGE =
  "If there's an account for that email, we've sent a reset link.";
const GENERIC_ERROR_MESSAGE =
  "Something went wrong. Please try again in a moment.";

export async function forgotPassword(
  _prev: ForgotPasswordState,
  formData: FormData,
): Promise<ForgotPasswordState> {
  const rawEmail = formData.get("email");
  const email = typeof rawEmail === "string" ? rawEmail : "";

  if (email.trim() === "") {
    return { status: "field_error", emailError: "Enter your email." };
  }

  const parsed = ForgotPasswordBodySchema.safeParse({ email });

  // Badly formatted email: return a field error rather than the generic
  // submitted state. A well-formed email with no account still falls
  // through to the generic submitted path below, so we never leak which
  // emails are registered.
  if (!parsed.success) {
    return {
      status: "field_error",
      emailError: "Enter a valid email address.",
    };
  }

  let response: Response;
  try {
    response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/auth/forgot-password`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      },
    );
  } catch {
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }

  // The API always returns 200 for a well-formed request; the only
  // other interesting case is 429 (rate limited). Collapse every non-
  // network-error path into the same generic response so timing and
  // wording stay identical.
  if (response.status >= 500) {
    return { status: "error", message: GENERIC_ERROR_MESSAGE };
  }
  return { status: "submitted", message: GENERIC_SUBMITTED_MESSAGE };
}
