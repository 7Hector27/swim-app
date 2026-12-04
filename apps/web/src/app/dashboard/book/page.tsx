import type { Metadata } from "next";
import { redirect } from "next/navigation";

import BookCalendarContent from "@/content/BookCalendarContent";
import { BookPageAutoGate } from "@/components/BookGate";
import { requireAuth } from "@/lib/requireAuth";
import { fetchHousehold } from "@/lib/api/households";
import { fetchLocations } from "@/lib/api/lessons";
import { fetchSwimmers } from "@/lib/api/swimmers";
import { fetchBalance } from "@/lib/api/balance";

export const metadata: Metadata = { title: "Book a lesson · Axiom Aquatics" };

export default async function BookPage(props: {
  searchParams: Promise<Record<string, string>>;
}) {
  const searchParams = await props.searchParams;
  const initialView =
    searchParams["view"] === "month" ? ("month" as const) : ("week" as const);
  const initialDate = /^\d{4}-\d{2}-\d{2}$/.test(searchParams["date"] ?? "")
    ? searchParams["date"]
    : undefined;

  const auth = await requireAuth();
  if (!auth) redirect("/login");
  const { profile, accessToken } = auth;
  if (profile.role !== "parent") redirect("/dashboard");

  const [householdResult, locationsResult, swimmersResult, balanceResult] = await Promise.all([
    fetchHousehold(accessToken),
    fetchLocations(accessToken),
    fetchSwimmers(accessToken),
    // Balance drives the pre-submit shortfall guard in the bottom bar +
    // review sheet. Fetch failure is non-fatal — the UI falls back to
    // "balance unknown" and lets the server's 422 insufficient_balance
    // response surface the problem on Book.
    fetchBalance(accessToken),
  ]);

  // Write page — the booking flow needs pools, swimmers, and household
  // metadata to submit. Throw so the route error boundary renders instead
  // of a form that can't submit. A legitimately-missing household (none vs
  // failure, distinguished by householdResult.ok) still routes through the
  // householdFailed=true branch so the content shows its onboarding hint.
  if (!locationsResult.ok) {
    throw new Error(`Failed to load locations (${locationsResult.reason})`);
  }
  if (!swimmersResult.ok) {
    throw new Error(`Failed to load swimmers (${swimmersResult.reason})`);
  }
  if (!householdResult.ok) {
    throw new Error(`Failed to load household (status ${householdResult.status})`);
  }

  const household = householdResult.household;
  const householdFailed = household === null;
  const isViewer = !householdFailed && household.myRole === "viewer";
  const householdId = householdFailed ? null : household.id;
  // Sort the coach's default pool to the top so the preselected pool and the
  // picker both lead with it. Named pools without the default flag fall back
  // to their configured sortOrder, which keeps Egret / The Commons Park in
  // their usual positions.
  const sortedLocations = [...locationsResult.data].sort((a, b) => {
    if (a.isDefault && !b.isDefault) return -1;
    if (!a.isDefault && b.isDefault) return 1;
    return a.sortOrder - b.sortOrder;
  });
  const locations = sortedLocations.map(({ id, name, isHomePool }) => ({ id, name, isHomePool }));
  // Preselect: coach default → first pool. The sort above puts the default
  // at index 0 when one is set, so the first-pool fallback and the default
  // collapse to the same expression.
  const preselectedLocationId = locations[0]?.id ?? null;

  return (
    <div className="flex flex-col flex-1 bg-background">
      {/* Belt-and-suspenders gate: if a parent types /dashboard/book
          directly with no swimmers, surface the same modal the Book
          links trigger so the dead-end state can't be reached. */}
      <BookPageAutoGate />
      <main id="main-content" className="flex-1">
        <div className="mx-auto max-w-content px-page pt-10 pb-tab-safe tablet:pt-14 tablet:pb-32">
          <BookCalendarContent
            householdId={householdId}
            locations={locations}
            swimmers={swimmersResult.data}
            isViewer={isViewer}
            householdFailed={householdFailed}
            initialView={initialView}
            balanceCents={balanceResult !== null ? balanceResult.balanceCents : null}
            preselectedLocationId={preselectedLocationId}
            {...(initialDate !== undefined && { initialDate })}
          />
        </div>
      </main>
    </div>
  );
}
