import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import AccountInactiveScreen from "@/components/AccountInactiveScreen";
import EditSwimmerContent from "@/content/EditSwimmerContent";
import { fetchClubs } from "@/lib/api/clubs";
import { fetchHousehold } from "@/lib/api/households";
import { fetchSwimmer, fetchSwimmers } from "@/lib/api/swimmers";
import { isMissing, NOT_FOUND_TITLE } from "@/lib/notFoundTitle";
import { requireAuth } from "@/lib/requireAuth";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [auth, { id }] = await Promise.all([requireAuth(), params]);
  // The same request the page makes, so it's only sent once.
  const result = auth?.profile.role === "parent" ? await fetchSwimmer(id, auth.accessToken) : null;
  const isSwimmerMissing = result !== null && !result.ok && isMissing(result.status);
  return { title: isSwimmerMissing ? NOT_FOUND_TITLE : "Edit swimmer · Axiom Aquatics" };
}

export default async function EditSwimmerPage({ params }: Props) {
  const [auth, { id }] = await Promise.all([requireAuth(), params]);
  if (!auth) return <AccountInactiveScreen />;

  if (auth.profile.role === "coach") redirect(`/coach/swimmers/${id}`);
  if (auth.profile.role !== "parent") redirect("/dashboard");

  const [swimmerResult, swimmersResult, householdResult, clubsResult] = await Promise.all([
    fetchSwimmer(id, auth.accessToken),
    fetchSwimmers(auth.accessToken),
    fetchHousehold(auth.accessToken),
    fetchClubs(auth.accessToken),
  ]);

  if (!swimmerResult.ok) {
    if (isMissing(swimmerResult.status)) notFound();
    if (swimmerResult.status === 403) redirect("/dashboard");
    throw new Error(`Failed to load swimmer (status ${swimmerResult.status})`);
  }

  // Write page — every data load here is primary. Household drives the
  // role check that gates the Save button; clubs drives the dropdown.
  // Both must load or the form can't be rendered truthfully.
  if (!householdResult.ok) {
    throw new Error(`Failed to load household (status ${householdResult.status})`);
  }
  if (householdResult.household === null) redirect("/dashboard");
  if (!clubsResult.ok) throw new Error("Failed to load clubs");

  // colorIndex drives the avatar palette so the hero tile matches the
  // dashboard card and the swimmer-page hero. Fall back to 0 (first color)
  // if the swimmers list fetch failed — the edit page itself doesn't
  // need the full roster to be renderable.
  const roster = swimmersResult.ok ? swimmersResult.data : [swimmerResult.swimmer];
  const colorIndex = Math.max(
    0,
    roster.findIndex((candidate) => candidate.id === swimmerResult.swimmer.id),
  );

  return (
    <EditSwimmerContent
      swimmer={swimmerResult.swimmer}
      householdRole={householdResult.household.myRole}
      colorIndex={colorIndex}
      clubs={clubsResult.data}
    />
  );
}
