import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import AccountInactiveScreen from "@/components/AccountInactiveScreen";
import {
  CoachSwimmerMergeReview,
  MergeDestinationPicker,
} from "@/content/CoachSwimmerMergeContent";
import { requireAuth } from "@/lib/requireAuth";
import { fetchCoachSwimmerDetail, fetchCoachSwimmers } from "@/lib/api/coachSwimmers";
import { fetchMergePreview } from "@/lib/api/coachSwimmerMerge";

export const metadata: Metadata = {
  title: "Merge swimmer · Axiom Aquatics",
};

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ destinationId?: string }>;
}

export default async function CoachSwimmerMergePage({ params, searchParams }: Props) {
  const [auth, { id }, query] = await Promise.all([requireAuth(), params, searchParams]);
  if (!auth) return <AccountInactiveScreen />;

  const sourceResult = await fetchCoachSwimmerDetail(id, auth.accessToken);
  if (!sourceResult.ok) {
    if (sourceResult.status === 404) notFound();
    if (sourceResult.status === 403) redirect("/dashboard");
    throw new Error(`Failed to load source swimmer (status ${sourceResult.status})`);
  }

  // Merge is only valid starting from an unlinked swimmer. Bounce linked
  // swimmers back to their detail page.
  if (sourceResult.swimmer.householdId !== null) {
    redirect(`/coach/swimmers/${id}`);
  }

  if (!query.destinationId) {
    const listResult = await fetchCoachSwimmers(auth.accessToken);
    const candidates =
      listResult.ok === true
        ? listResult.data.filter(
            (swimmer) => swimmer.householdName !== null && swimmer.id !== id,
          )
        : [];
    return (
      <div className="flex flex-col flex-1">
        <main className="flex-1 px-page py-8 tablet:py-10">
          <div className="mx-auto max-w-content">
            <MergeDestinationPicker
              sourceId={id}
              sourceFirstName={sourceResult.swimmer.firstName}
              candidates={candidates}
            />
          </div>
        </main>
      </div>
    );
  }

  const previewResult = await fetchMergePreview(
    id,
    query.destinationId,
    auth.accessToken,
  );
  if (!previewResult.ok) {
    if (previewResult.status === 404) notFound();
    // Any other error: bounce back to the picker. A toast would be nicer
    // than a silent redirect, but there's no shared toast system — the
    // picker UI can pick a different destination from scratch.
    redirect(`/coach/swimmers/${id}/merge`);
  }

  return (
    <div className="flex flex-col flex-1">
      <main className="flex-1 px-page py-8 tablet:py-10">
        <div className="mx-auto max-w-content">
          <CoachSwimmerMergeReview sourceId={id} preview={previewResult.data} />
        </div>
      </main>
    </div>
  );
}
