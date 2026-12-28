import type { Metadata } from "next";

import CoachPageHeader from "@/components/CoachPageHeader";
import CoachRosterContent from "@/content/CoachRosterContent";
import { fetchCoachSwimmers } from "@/lib/api/coachSwimmers";
import { requireAuth } from "@/lib/requireAuth";

export const metadata: Metadata = {
  title: "Swimmers · Axiom Aquatics",
};

function PlusIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export default async function CoachSwimmersPage() {
  const auth = await requireAuth();
  if (!auth) return null;

  const swimmersResult = await fetchCoachSwimmers(auth.accessToken);
  if (!swimmersResult.ok) {
    throw new Error(`Failed to load swimmers (${swimmersResult.reason})`);
  }
  const swimmers = swimmersResult.data;
  const totalCount = swimmers.length;
  const inLeagueCount = swimmers.filter((swimmer) => swimmer.currentLeagues.length > 0).length;
  const notLinkedCount = swimmers.filter((swimmer) => swimmer.householdName === null).length;

  const meta = (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span>
        {totalCount} {totalCount === 1 ? "swimmer" : "swimmers"}
      </span>
      <span aria-hidden="true">·</span>
      <span>
        {inLeagueCount} in a league
      </span>
      <span aria-hidden="true">·</span>
      <span>
        {notLinkedCount} not linked yet
      </span>
    </div>
  );

  const action = (
    <a
      href="/coach/swimmers/new"
      className="inline-flex h-12 items-center gap-2 rounded-button bg-accent-on-section px-5 text-sm font-extrabold text-section transition-opacity hover:opacity-90"
    >
      <PlusIcon />
      Add swimmer
    </a>
  );

  const nowIso = new Date().toISOString();

  return (
    <div className="flex flex-1 flex-col bg-background">
      <CoachPageHeader eyebrow="ROSTER" title="Swimmers" meta={meta} action={action} />
      <main id="main-content" className="flex-1">
        <div className="mx-auto max-w-content px-page pb-20 tablet:pb-24">
          <CoachRosterContent swimmers={swimmers} nowIso={nowIso} />
        </div>
      </main>
    </div>
  );
}
