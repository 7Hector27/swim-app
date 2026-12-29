import type { Metadata } from "next";

import { COACH_FAMILIES_SORT_KEYS, type CoachFamiliesSortKey } from "@swim-app/shared";

import CoachPageHeader from "@/components/CoachPageHeader";
import CoachFamiliesContent from "@/content/CoachFamiliesContent";
import { formatDollars } from "@/lib/formatDollars";
import {
  fetchCoachFamilies,
  fetchCoachNeedsAttention,
} from "@/lib/api/coachHouseholds";
import { requireAuth } from "@/lib/requireAuth";

export const metadata: Metadata = {
  title: "Families · Axiom Aquatics",
};

const DEFAULT_SORT: CoachFamiliesSortKey = "activity_desc";

function parsePage(raw: string | undefined): number {
  if (raw === undefined) return 1;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return parsed;
}

function parseSort(raw: string | undefined): CoachFamiliesSortKey {
  if (raw === undefined) return DEFAULT_SORT;
  const match = COACH_FAMILIES_SORT_KEYS.find((key) => key === raw);
  return match ?? DEFAULT_SORT;
}

export default async function CoachFamiliesPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const auth = await requireAuth();
  if (!auth) return null;

  const searchParams = await props.searchParams;
  const pickFirst = (value: string | string[] | undefined): string | undefined =>
    Array.isArray(value) ? value[0] : value;
  const page = parsePage(pickFirst(searchParams["page"]));
  const sort = parseSort(pickFirst(searchParams["sort"]));
  const search = pickFirst(searchParams["search"])?.trim();
  const normalizedSearch = search === "" ? undefined : search;

  const [familiesResult, needsAttentionResult] = await Promise.all([
    fetchCoachFamilies(auth.accessToken, {
      page,
      sort,
      ...(normalizedSearch !== undefined && { search: normalizedSearch }),
    }),
    fetchCoachNeedsAttention(auth.accessToken),
  ]);
  if (!familiesResult.ok) {
    throw new Error(`Failed to load families (${familiesResult.reason})`);
  }
  // Non-critical: if the attention list fetch fails we render the page
  // without the section. The per-family banner on each family page is
  // still live, so no refund ever goes un-surfaced.
  const initialNeedsAttention = needsAttentionResult.ok
    ? needsAttentionResult.data.jobs
    : [];

  // Headline meta line under the hero title: total families · balances
  // sum in dollars · low-on-funds count. `balanceSumCents` is computed
  // across the whole filtered set so the number doesn't drift as the
  // coach pages.
  const balanceSumCents = familiesResult.data.items.reduce(
    (acc, family) => acc + family.balanceCents,
    0,
  );
  const familyCount = familiesResult.data.total;
  const lowCount = familiesResult.data.lowBalanceCount;
  const meta = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span>
        {familyCount} {familyCount === 1 ? "family" : "families"}
      </span>
      <span aria-hidden="true">·</span>
      <span className="tabular-nums">
        {formatDollars(balanceSumCents)} in balances
      </span>
      <span aria-hidden="true">·</span>
      <span>{lowCount} low on funds</span>
    </div>
  );

  return (
    <div className="flex flex-col flex-1 bg-background">
      <main id="main-content" className="flex-1">
        <CoachPageHeader eyebrow="HOUSEHOLDS" title="Families" meta={meta} />
        <div className="mx-auto max-w-content px-page pt-6 pb-tab-safe tablet:pt-8 tablet:pb-24">
          <CoachFamiliesContent
            page={familiesResult.data}
            sort={sort}
            search={normalizedSearch ?? ""}
            initialNeedsAttention={initialNeedsAttention}
          />
        </div>
      </main>
    </div>
  );
}
