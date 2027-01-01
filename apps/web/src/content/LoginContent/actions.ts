"use server";

import { redirect } from "next/navigation";
import { isSafeReturnTo, LoginBodySchema } from "@swim-app/shared";
import { publicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

import { loginStateForError, WRONG_LOGIN_MESSAGE, type LoginState } from "./helpers";

export async function login(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const email = formData.get("email");
  const parsed = LoginBodySchema.safeParse({
    email: typeof email === "string" ? email.trim() : email,
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { error: WRONG_LOGIN_MESSAGE };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error) {
    return loginStateForError(error, parsed.data.email);
  }

  const returnToRaw = formData.get("returnTo");
  if (typeof returnToRaw === "string" && isSafeReturnTo(returnToRaw, publicEnv.siteUrl)) {
    redirect(returnToRaw);
  }
  redirect("/dashboard");
}
