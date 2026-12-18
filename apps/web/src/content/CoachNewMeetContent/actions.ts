"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import {
  CreateMeetBodySchema,
  MeetResponseSchema,
  type CreateMeetBody,
} from "@swim-app/shared";
import { createClient } from "@/lib/supabase/server";

async function getToken(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export type CreateMeetWithEntriesResult =
  | { status: "success"; meetId: string }
  | { status: "error"; message: string };

export async function createMeetWithEntries(
  body: CreateMeetBody,
): Promise<CreateMeetWithEntriesResult> {
  const token = await getToken();
  if (!token) redirect("/login");

  const parsed = CreateMeetBodySchema.safeParse(body);
  if (!parsed.success) {
    return { status: "error", message: "Please fill in all required fields." };
  }

  const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/coach/meets`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(parsed.data),
  });

  if (response.status === 401) redirect("/api/signout");
  if (!response.ok) {
    return { status: "error", message: "Could not create meet. Please try again." };
  }

  const json: unknown = await response.json().catch(() => null);
  const meet = MeetResponseSchema.safeParse(json);
  if (!meet.success) {
    return { status: "error", message: "Meet created but response was malformed." };
  }

  revalidatePath("/coach/meets");
  return { status: "success", meetId: meet.data.id };
}
