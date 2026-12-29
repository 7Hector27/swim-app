"use server";

import { revalidatePath } from "next/cache";

import { approveBatchPendingAction } from "@/components/CoachLessonRow/actions";
import { createClient } from "@/lib/supabase/server";
import type { CoachBatchActionState } from "./schemas";

const SESSION_EXPIRED: CoachBatchActionState = {
  status: "error",
  message: "Session expired. Please sign in again.",
};
const UNREACHABLE: CoachBatchActionState = {
  status: "error",
  message: "Could not reach the server. Please try again.",
};

export async function approveAllAction(
  batchId: string,
  previousState: CoachBatchActionState,
  formData: FormData,
): Promise<CoachBatchActionState> {
  const result = await approveBatchPendingAction(batchId, previousState, formData);
  revalidateBatch(batchId);
  return result;
}

export async function declineAllAction(
  batchId: string,
  _previousState: CoachBatchActionState,
  formData: FormData,
): Promise<CoachBatchActionState> {
  const token = await getAccessToken();
  if (!token) return SESSION_EXPIRED;

  const reasonField = formData.get("reason");
  const reason = typeof reasonField === "string" ? reasonField.trim() : "";

  let responseStatus: number;
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/batches/${batchId}/decline-pending`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...(reason !== "" && { reason }) }),
      },
    );
    responseStatus = response.status;
  } catch {
    return UNREACHABLE;
  }

  revalidateBatch(batchId);
  if (responseStatus >= 200 && responseStatus < 300) return { status: "success" };
  if (responseStatus === 409) {
    return { status: "error", message: "No requests left to decline." };
  }
  return { status: "error", message: "Could not decline these requests. Please try again." };
}

export async function cancelAllAction(
  batchId: string,
  _previousState: CoachBatchActionState,
  _formData: FormData,
): Promise<CoachBatchActionState> {
  const token = await getAccessToken();
  if (!token) return SESSION_EXPIRED;

  let responseStatus: number;
  try {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL}/coach/batches/${batchId}/remaining`,
      { method: "DELETE", headers: { Authorization: `Bearer ${token}` } },
    );
    responseStatus = response.status;
  } catch {
    return UNREACHABLE;
  }

  revalidateBatch(batchId);
  if (responseStatus >= 200 && responseStatus < 300) return { status: "success" };
  if (responseStatus === 409) {
    return { status: "error", message: "No upcoming lessons left to cancel." };
  }
  return { status: "error", message: "Could not cancel these lessons. Please try again." };
}

async function getAccessToken(): Promise<string | undefined> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token;
}

function revalidateBatch(batchId: string): void {
  revalidatePath(`/coach/batches/${batchId}`);
  revalidatePath("/coach/schedule");
  revalidatePath("/dashboard");
}
