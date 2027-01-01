"use server";

import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

export type AcceptState =
  | { status: "idle" }
  | { status: "error"; error: string; code: string };

// Accepts the claim link. The /claim/[token]/page.tsx has already
// redirected an unauthenticated user to /signup — if we get here without
// an access token, the session timed out between SSR and submit.
export async function acceptClaimAction(
  token: string,
  _prev: AcceptState,
  formData: FormData,
): Promise<AcceptState> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) redirect(`/login?returnTo=/claim/${token}`);

  const guardianConfirmed = formData.get("guardianConfirmed") === "on";
  if (!guardianConfirmed) {
    return {
      status: "error",
      error: "Please confirm you are a parent or legal guardian.",
      code: "guardian_not_confirmed",
    };
  }
  const makePublic = formData.get("makePublic") === "on";
  // Sent only when the box was ticked. The API refuses makePublic without it.
  const consentAcknowledged = formData.get("consentAcknowledged") === "true";

  let body: { error?: string; code?: string } = {};
  let ok = false;
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/claim/${token}/accept`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          guardianConfirmed: true,
          makePublic,
          ...(consentAcknowledged && { consentAcknowledged }),
        }),
      },
    );
    ok = response.ok;
    if (!ok) {
      body = (await response.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
      };
    }
  } catch {
    return {
      status: "error",
      error: "Something went wrong. Please try again.",
      code: "network",
    };
  }

  if (ok) redirect("/dashboard");

  return {
    status: "error",
    error: body.error ?? "Something went wrong. Please try again.",
    code: body.code ?? "unknown",
  };
}
