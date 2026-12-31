"use server";

import { redirect } from "next/navigation";
import { isSafeReturnTo, LoginBodySchema } from "@swim-app/shared";
import { publicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export async function login(
  _prev: { error: string | null },
  formData: FormData,
): Promise<{ error: string | null }> {
  const email = formData.get("email");
  const parsed = LoginBodySchema.safeParse({
    email: typeof email === "string" ? email.trim() : email,
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { error: "Email or password is incorrect." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error) {
    return { error: "Email or password is incorrect." };
  }

  const returnToRaw = formData.get("returnTo");
  if (typeof returnToRaw === "string" && isSafeReturnTo(returnToRaw, publicEnv.siteUrl)) {
    redirect(returnToRaw);
  }
  redirect("/dashboard");
}
