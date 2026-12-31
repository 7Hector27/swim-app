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
