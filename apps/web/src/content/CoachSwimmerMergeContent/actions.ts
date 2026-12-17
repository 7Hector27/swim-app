"use server";

import { redirect } from "next/navigation";
import { MergeCoachSwimmerResponseSchema } from "@swim-app/shared";

import { createClient } from "@/lib/supabase/server";

export type MergeResult =
  | { ok: true; destinationId: string }
  | { ok: false; message: string; code: string };

async function getToken(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function performMergeAction(
  sourceId: string,
  destinationId: string,
): Promise<MergeResult> {
  const token = await getToken();
  if (!token) redirect(`/login?returnTo=/coach/swimmers/${sourceId}/merge`);

  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/swimmers/${sourceId}/merge`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ destinationId }),
      },
    );

    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        message:
          response.status === 404
            ? "Swimmer not found."
            : body.error === "source_not_unlinked"
              ? "Source swimmer is already linked."
              : body.error === "source_archived"
                ? "Source swimmer is archived."
                : body.error === "destination_archived"
                  ? "Destination swimmer is archived."
                  : body.error === "destination_not_linked"
                    ? "Destination must be a family swimmer."
                    : "Merge failed. Please try again.",
        code: body.error ?? "unknown",
      };
    }
    const body: unknown = await response.json();
    const parsed = MergeCoachSwimmerResponseSchema.safeParse(body);
    if (!parsed.success) return { ok: false, message: "Unexpected server response.", code: "schema" };
    return { ok: true, destinationId: parsed.data.destinationId };
  } catch {
    return { ok: false, message: "Could not reach the server.", code: "network" };
  }
}
