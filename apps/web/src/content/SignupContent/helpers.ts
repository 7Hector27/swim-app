import { PASSWORD_MIN_LENGTH, SignUpBodySchema } from "@swim-app/shared";

import { isApiBody, mapZodErrors } from "@/lib/mapZodErrors";

export type SignupState =
  | { status: "idle" }
  // The success state carries the email so the "Check your email."
  // screen can echo it back to the user, plus the returnTo so the
  // invite-aware row and the eventual confirm link stay anchored to
  // the right destination. returnTo is optional — normal signups don't
  // have one.
  | { status: "success"; email: string; returnTo?: string }
  | { status: "error"; message: string }
  | { status: "field_errors"; errors: Record<string, string> };

const AGE_ERROR =
  "You must be 18 or older to create an account. Ask a parent or guardian to sign up.";

export { AGE_ERROR };

// Page order, so focus lands on the first field that needs fixing.
export const SIGNUP_FIELDS = [
  "fullName",
  "email",
  "phone",
  "birthDate",
  "password",
  "confirmPassword",
  "acceptedTerms",
] as const;

// The schema's own messages are written for developers.
function signupMessage(field: string, isEmpty: boolean): string | null {
  switch (field) {
    case "fullName":
      return "Enter your full name.";
    case "email":
      return isEmpty ? "Enter your email." : "Enter a valid email address.";
    case "birthDate":
      return "Enter your date of birth.";
    case "password":
      return isEmpty
        ? "Enter a password."
        : `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
    case "acceptedTerms":
      return "Agree to the policies to create an account.";
    default:
      return null;
  }
}

// Checks everything at once, on the page and again on the server.
export function signupFieldErrors(
  body: Record<string, unknown>,
  confirmPassword: unknown,
): Record<string, string> {
  const parsed = SignUpBodySchema.safeParse(body);
  const schemaErrors = parsed.success ? {} : mapZodErrors(parsed.error.issues);
  const errors = Object.fromEntries(
    Object.entries(schemaErrors).map(([field, message]) => [
      field,
      signupMessage(field, !body[field]) ?? message,
    ]),
  );
  return {
    ...errors,
    ...(body["password"] !== confirmPassword && {
      confirmPassword: "Passwords don't match.",
    }),
  };
}

export function mapApiResponse(
  status: number,
  body: unknown,
  input: { email: string; returnTo?: string },
): Exclude<SignupState, { status: "idle" }> {
  if (status === 201) {
    return {
      status: "success",
      email: input.email,
      ...(input.returnTo !== undefined && { returnTo: input.returnTo }),
    };
  }
  if (status === 403)
    return { status: "field_errors", errors: { birthDate: AGE_ERROR } };

  // ADR 036 Phase 8 Part B Stop 3: stale policy versions surface a
  // one-line "refresh and try again" error so the user retries against
  // the newly-rendered page carrying the current constants.
  if (
    status === 422 &&
    typeof body === "object" &&
    body !== null &&
    (body as { error?: string }).error === "stale_policy_versions"
  ) {
    return {
      status: "error",
      message: "The policies were updated. Refresh and try again.",
    };
  }

  if (isApiBody(body) && status === 422 && Array.isArray(body.issues)) {
    return { status: "field_errors", errors: mapZodErrors(body.issues) };
  }

  return { status: "error", message: "Something went wrong. Please try again." };
}
