import { LoginBodySchema } from "@swim-app/shared";

export interface LoginFieldErrors {
  email?: string;
  password?: string;
}

export function loginFieldErrors(
  email: string,
  password: string,
): LoginFieldErrors {
  const parsed = LoginBodySchema.safeParse({ email, password });
  if (parsed.success) return {};
  const badFields = parsed.error.issues.map((issue) => issue.path[0]);
  return {
    ...(badFields.includes("email") && {
      email: email === "" ? "Enter your email." : "Enter a valid email address.",
    }),
    ...(badFields.includes("password") && { password: "Enter your password." }),
  };
}

export interface LoginState {
  error: string | null;
  // Set when the password was right but the email isn't confirmed yet.
  unconfirmedEmail?: string;
}

export const WRONG_LOGIN_MESSAGE = "Email or password is incorrect.";

interface SignInError {
  code?: string | undefined;
  status?: number | undefined;
}

// Supabase checks the password before the confirmation, so
// "email_not_confirmed" only reaches someone who typed the right password.
export function loginStateForError(error: SignInError, email: string): LoginState {
  if (error.code === "email_not_confirmed") return { error: null, unconfirmedEmail: email };
  if (error.status === 429) {
    return { error: "Too many tries. Wait a few minutes, then try again." };
  }
  // No status means the sign-in service never answered.
  if (!error.status || error.status >= 500) {
    return { error: "We couldn't sign you in right now. Please try again in a moment." };
  }
  return { error: WRONG_LOGIN_MESSAGE };
}
