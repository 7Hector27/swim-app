import type { Metadata } from "next";
import { redirect } from "next/navigation";

import {
  resolveDefaultPool,
  todayLA,
  type PoolClosure,
  type PoolClosureYearly,
} from "@swim-app/shared";

import BookCalendarContent from "@/content/BookCalendarContent";
import { BookPageAutoGate } from "@/components/BookGate";
import { requireAuth } from "@/lib/requireAuth";
import { fetchHousehold } from "@/lib/api/households";
import {
  fetchLocations,
  fetchParentPoolClosures,
  fetchParentPoolClosuresYearly,
} from "@/lib/api/lessons";
import { fetchSwimmers } from "@/lib/api/swimmers";
import { fetchBalance } from "@/lib/api/balance";

function pickServerDefault(
  locations: Array<{ id: string; isHomePool: boolean; isDefaultHomePool: boolean; isActive: boolean; priority: number }>,
  oneOffClosures: PoolClosure[],
  yearlyClosures: PoolClosureYearly[],
): string | null {
  return resolveDefaultPool({
    pools: locations.map((location) => ({
      id: location.id,
      isActive: location.isActive,
      isHomePool: location.isHomePool,
      isDefaultHomePool: location.isDefaultHomePool,
      priority: location.priority,
    })),
    oneOffClosures,
    yearlyClosures,
    forDateLA: todayLA(),
  });
}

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

  const [
    householdResult,
    locationsResult,
    swimmersResult,
    balanceResult,
    oneOffResult,
    yearlyResult,
  ] = await Promise.all([
    fetchHousehold(accessToken),
    fetchLocations(accessToken),
    fetchSwimmers(accessToken),
    // Balance drives the pre-submit shortfall guard in the bottom bar +
    // review sheet. Fetch failure is non-fatal — the UI falls back to
    // "balance unknown" and lets the server's 422 insufficient_balance
    // response surface the problem on Book.
    fetchBalance(accessToken),
    // Closures let the picker show DEFAULT per date and disable closed
    // pools. Non-fatal — on failure the picker behaves like the closures
    // are empty; the slot engine still enforces closures at book time.
    fetchParentPoolClosures(accessToken),
    fetchParentPoolClosuresYearly(accessToken),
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
  // GET /locations returns rows in priority ASC, created_at ASC order
  // (migration 0109). Keep the extra fields so BookCalendarContent can
  // run resolveDefaultPool client-side as the parent navigates dates.
  // Home pools the coach hasn't approved can't be booked, so they aren't offered.
  const bookableLocations = locationsResult.data.filter(
    (location) => location.approvalStatus === "approved",
  );
  const locations = bookableLocations.map(({ id, name, isHomePool, isDefaultHomePool, isActive, priority }) => ({
    id,
    name,
    isHomePool,
    isDefaultHomePool,
    isActive,
    priority,
  }));
  // Drives the "Add your home pool" nudge under the Pool row: true when
  // the household has any home pool approved or pending (either state
  // means they're already engaged with the home-pool flow). Rejected
  // home pools don't count.
  const hasHomePool = locationsResult.data.some(
    (location) => location.isHomePool && location.approvalStatus !== "rejected",
  );
  // ?swimmer=<id> preselects who the lesson is for. Ids that aren't on this
  // account are ignored.
  const initialSwimmerId = swimmersResult.data.find(
    (swimmer) => swimmer.id === searchParams["swimmer"],
  )?.id;
  const oneOffClosures = oneOffResult.ok ? oneOffResult.data : [];
  const yearlyClosures = yearlyResult.ok ? yearlyResult.data : [];
  // Server-side first-pass resolver run so the first render already
  // reflects today's winner. The picker re-resolves per-date after that.
  const preselectedLocationId =
    pickServerDefault(locations, oneOffClosures, yearlyClosures) ??
    locations[0]?.id ??
    null;

  return (
    <div className="flex flex-col flex-1 bg-background">
      {/* Belt-and-suspenders gate: if a parent types /dashboard/book
          directly with no swimmers, surface the same modal the Book
          links trigger so the dead-end state can't be reached. */}
      <BookPageAutoGate />
      <main id="main-content" className="flex-1">
        <BookCalendarContent
          householdId={householdId}
          locations={locations}
          swimmers={swimmersResult.data}
          isViewer={isViewer}
          householdFailed={householdFailed}
          initialView={initialView}
          balanceCents={balanceResult !== null ? balanceResult.balanceCents : null}
          preselectedLocationId={preselectedLocationId}
          oneOffClosures={oneOffClosures}
          yearlyClosures={yearlyClosures}
          allowFourKidLessons={balanceResult?.allowFourKidLessons ?? false}
          alwaysChargeOneKidRate={balanceResult?.alwaysChargeOneKidRate ?? false}
          hasHomePool={hasHomePool}
          {...(initialDate !== undefined && { initialDate })}
          {...(initialSwimmerId !== undefined && { initialSwimmerId })}
        />
      </main>
    </div>
  );
}
