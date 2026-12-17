"use client";

import { useState } from "react";
import type { CoachSwimmer, League } from "@swim-app/shared";

interface CoachRosterContentProps {
  swimmers: CoachSwimmer[];
}

const LEAGUE_LABELS: Record<League, string> = {
  club: "Club",
  summer_league: "Summer League",
};

type LinkFilter = "all" | "linked" | "unlinked";

// The mobile roster shows a single horizontally scrollable row of filter
// chips. "all" keeps every swimmer in view; the league ids filter by
// swimmer.currentLeagues; "unlinked" matches householdName === null.
// Exactly one chip is active at a time.
type MobileFilter = "all" | League | "unlinked";

function swimmerClubLabel(clubs: CoachSwimmer["clubs"]): string {
  return clubs
    .map((club) => club.clubName ?? club.otherClubName)
    .filter((name): name is string => name !== null)
    .join(", ");
}

function chipClassName(active: boolean): string {
  return [
    "shrink-0 rounded-button px-4 min-h-[44px] inline-flex items-center gap-1.5 text-sm font-semibold border transition-colors",
    active
      ? "bg-button-primary-background text-button-primary-text border-transparent"
      : "bg-background text-text border-border hover:bg-surface-soft",
  ].join(" ");
}

export default function CoachRosterContent({ swimmers }: CoachRosterContentProps) {
  const [search, setSearch] = useState("");
  const [leagueFilter, setLeagueFilter] = useState<League | "all">("all");
  const [linkFilter, setLinkFilter] = useState<LinkFilter>("all");

  // Derive which mobile chip is active from the two underlying filters.
  // "Unlinked" wins when linkFilter is unlinked (league is ignored and
  // reset on click); otherwise the league chip is active when a league
  // is picked; otherwise All.
  const mobileFilter: MobileFilter =
    linkFilter === "unlinked"
      ? "unlinked"
      : leagueFilter === "all"
        ? "all"
        : leagueFilter;

  function selectMobileFilter(next: MobileFilter): void {
    if (next === "unlinked") {
      setLinkFilter("unlinked");
      setLeagueFilter("all");
      return;
    }
    setLinkFilter("all");
    setLeagueFilter(next === "all" ? "all" : next);
  }

  const filtered = swimmers.filter((swimmer) => {
    const fullName = `${swimmer.firstName} ${swimmer.lastName}`.toLowerCase();
    const matchesSearch = search.trim() === "" || fullName.includes(search.trim().toLowerCase());
    const matchesLeague =
      leagueFilter === "all" || swimmer.currentLeagues.includes(leagueFilter);
    const isUnlinked = swimmer.householdName === null;
    const matchesLink =
      linkFilter === "all" ||
      (linkFilter === "unlinked" && isUnlinked) ||
      (linkFilter === "linked" && !isUnlinked);
    return matchesSearch && matchesLeague && matchesLink;
  });

  return (
    <div className="flex flex-col gap-6" data-testid="coach-swimmers-panel">
      <div className="flex flex-col gap-3 tablet:flex-row tablet:items-center tablet:gap-4">
        <label className="sr-only" htmlFor="roster-search">
          Search swimmers
        </label>
        <input
          id="roster-search"
          type="search"
          placeholder="Search by name"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="w-full tablet:max-w-xs rounded-button border border-border bg-background text-text px-4 min-h-[44px] text-sm focus:outline-none focus:ring-2 focus:ring-focus-ring"
        />

        {/* Mobile: one horizontally-scrollable row combining league + unlinked. */}
        <div
          role="group"
          aria-label="Filter swimmers"
          className="flex gap-2 overflow-x-auto scrollbar-none tablet:hidden"
        >
          {(
            [
              { value: "all", label: "All" },
              { value: "club", label: LEAGUE_LABELS.club },
              { value: "summer_league", label: LEAGUE_LABELS.summer_league },
            ] as const
          ).map(({ value, label }) => (
            <button
              key={value}
              type="button"
              onClick={() => selectMobileFilter(value)}
              className={chipClassName(mobileFilter === value)}
              aria-pressed={mobileFilter === value}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => selectMobileFilter("unlinked")}
            className={chipClassName(mobileFilter === "unlinked")}
            aria-pressed={mobileFilter === "unlinked"}
          >
            Unlinked
          </button>
        </div>

        {/* Desktop: original two fieldsets, unchanged. */}
        <fieldset className="hidden tablet:flex gap-2 flex-wrap">
          <legend className="sr-only">Filter by league</legend>
          {(["all", "club", "summer_league"] as const).map((value) => {
            const label = value === "all" ? "All" : LEAGUE_LABELS[value];
            return (
              <button
                key={value}
                type="button"
                onClick={() => setLeagueFilter(value)}
                className={[
                  "rounded-button px-4 min-h-[44px] text-sm font-semibold border transition-colors",
                  leagueFilter === value
                    ? "bg-button-primary-background text-button-primary-text border-transparent"
                    : "bg-background text-text border-border hover:bg-surface-soft",
                ].join(" ")}
                aria-pressed={leagueFilter === value}
              >
                {label}
              </button>
            );
          })}
        </fieldset>

        <fieldset className="hidden tablet:flex gap-2 flex-wrap">
          <legend className="sr-only">Filter by link status</legend>
          {(
            [
              { value: "all", label: "Any" },
              { value: "linked", label: "Linked" },
              { value: "unlinked", label: "Unlinked" },
            ] as const
          ).map(({ value, label }) => (
            <button
              key={value}
              type="button"
              onClick={() => setLinkFilter(value)}
              className={[
                "rounded-button px-4 min-h-[44px] text-sm font-semibold border transition-colors",
                linkFilter === value
                  ? "bg-button-primary-background text-button-primary-text border-transparent"
                  : "bg-background text-text border-border hover:bg-surface-soft",
              ].join(" ")}
              aria-pressed={linkFilter === value}
            >
              {label}
            </button>
          ))}
        </fieldset>

        <a
          href="/coach/swimmers/new"
          className="tablet:ml-auto inline-flex items-center justify-center rounded-button px-4 min-h-[44px] text-sm font-semibold bg-button-primary-background text-button-primary-text hover:opacity-90 transition-opacity"
        >
          Add swimmer
        </a>
      </div>

      {filtered.length === 0 ? (
        <p className="text-text-secondary text-sm">No swimmers match your search.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {filtered.map((swimmer) => {
            const clubLabel = swimmerClubLabel(swimmer.clubs);
            const isUnlinked = swimmer.householdName === null;
            return (
              <li key={swimmer.id}>
                <a
                  href={`/coach/swimmers/${swimmer.id}`}
                  className="flex flex-col gap-1 rounded-card border border-border p-4 hover:bg-surface-soft transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="font-bold text-text">
                      {swimmer.firstName} {swimmer.lastName}
                    </p>
                    <div className="flex items-center gap-2">
                      {isUnlinked && (
                        <span className="text-xs font-semibold bg-accent-weak text-accent border border-accent rounded px-2 py-0.5">
                          Unlinked
                        </span>
                      )}
                      {!swimmer.isPublic && !isUnlinked && (
                        <span className="text-xs text-text-secondary border border-border rounded px-2 py-0.5">
                          Hidden
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="text-sm text-text-secondary">Age {swimmer.age}</p>
                  {isUnlinked ? (
                    <p className="text-xs text-text-secondary">Not linked yet</p>
                  ) : (
                    swimmer.householdName && (
                      <p className="text-xs text-text-secondary">{swimmer.householdName} family</p>
                    )
                  )}
                  {clubLabel && <p className="text-xs text-text-secondary">{clubLabel}</p>}
                  {swimmer.currentLeagues.length > 0 && (
                    <div className="flex gap-2 flex-wrap mt-1">
                      {swimmer.currentLeagues.map((league) => (
                        <span
                          key={league}
                          className="text-xs font-semibold text-accent border border-accent rounded px-2 py-0.5"
                        >
                          {LEAGUE_LABELS[league]}
                        </span>
                      ))}
                    </div>
                  )}
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
