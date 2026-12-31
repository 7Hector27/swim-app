import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import AccountInactiveScreen from "@/components/AccountInactiveScreen";
import EditSwimmerContent from "@/content/EditSwimmerContent";
import { fetchClubs } from "@/lib/api/clubs";
import { fetchHousehold } from "@/lib/api/households";
import { fetchSwimmer, fetchSwimmers } from "@/lib/api/swimmers";
import { requireAuth } from "@/lib/requireAuth";

export const metadata: Metadata = {
  title: "Edit swimmer · Axiom Aquatics",
};

interface Props {
  params: Promise<{ id: string }>;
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
    // 422 is an ID that could never be real, such as a mistyped address.
    if (swimmerResult.status === 404 || swimmerResult.status === 422) notFound();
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
