"use server";

import { redirect } from "next/navigation";

import { CreateCoachSwimmerBodySchema } from "@swim-app/shared";

import { createClient } from "@/lib/supabase/server";

export type AddCoachSwimmerState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "field_errors"; errors: Record<string, string> };

export async function addCoachSwimmer(
  _prev: AddCoachSwimmerState,
  formData: FormData,
): Promise<AddCoachSwimmerState> {
  const raw = {
    firstName: ((formData.get("firstName") as string | null) ?? "").trim(),
    lastName: ((formData.get("lastName") as string | null) ?? "").trim(),
    birthDate: (formData.get("birthDate") as string | null) ?? "",
    sex: (formData.get("sex") as string | null) ?? undefined,
  };
  const parsed = CreateCoachSwimmerBodySchema.safeParse(raw);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === "string" && !(key in errors)) errors[key] = issue.message;
    }
    return { status: "field_errors", errors };
  }

  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { status: "error", message: "Session expired. Sign in again." };

  // Keep the fetch inside the try/catch so a network error becomes a
  // user-friendly message. redirect() throws NEXT_REDIRECT which must
  // propagate — it runs AFTER the try/catch so a success never looks
  // like a network failure.
  let createdId: string | null = null;
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(parsed.data),
      },
    );
    if (response.status === 201) {
      const body = (await response.json()) as { id: string };
      createdId = body.id;
    } else if (response.status === 403) {
      return { status: "error", message: "You do not have permission to add a swimmer." };
    } else {
      return { status: "error", message: "Couldn't add the swimmer. Try again." };
    }
  } catch {
    return { status: "error", message: "Couldn't reach the server. Try again." };
  }

  redirect(`/coach/swimmers/${createdId}?added=1`);
}
