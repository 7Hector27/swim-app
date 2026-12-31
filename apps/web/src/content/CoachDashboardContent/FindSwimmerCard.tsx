"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { CoachSwimmer } from "@swim-app/shared";

import InlineError from "@/components/InlineError";

type SwimmersResult = { ok: true; data: CoachSwimmer[] } | { ok: false };

interface Props {
  initialResult: SwimmersResult;
}

function SearchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
      <path
        d="M20 20l-4-4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ChevronRight() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M9 6l6 6-6 6"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function lastLessonLabel(iso: string | undefined): string {
  if (iso === undefined) return "No lessons yet";
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
  });
  return `Last lesson ${fmt.format(new Date(iso))}`;
}

export default function FindSwimmerCard({ initialResult }: Props) {
  const [query, setQuery] = useState("");

  const swimmers = useMemo<CoachSwimmer[]>(
    () => (initialResult.ok ? initialResult.data : []),
    [initialResult],
  );

  const filtered = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (trimmed.length === 0) return swimmers;
    return swimmers.filter((swimmer) => {
      const fullName = `${swimmer.firstName} ${swimmer.lastName}`.toLowerCase();
      if (fullName.includes(trimmed)) return true;
      return swimmer.memberNames.some((member) => member.toLowerCase().includes(trimmed));
    });
  }, [query, swimmers]);

  // "Recent" = up to 3 swimmers with the newest lastLesson first, then
  // fill with roster order for new swimmers. The search filters across
  // the whole roster, so typing a non-recent swimmer still finds them.
  const recent = useMemo(() => {
    const withLesson = [...filtered]
      .filter((swimmer) => swimmer.lastLesson !== null)
      .sort((a, b) => {
        const aAt = a.lastLesson?.startsAt ?? "";
        const bAt = b.lastLesson?.startsAt ?? "";
        return bAt.localeCompare(aAt);
      });
    const withoutLesson = filtered.filter((swimmer) => swimmer.lastLesson === null);
    return [...withLesson, ...withoutLesson].slice(0, 3);
  }, [filtered]);

  if (!initialResult.ok) {
    return (
      <section className="rounded-card border border-border bg-surface-raised p-5" data-testid="find-swimmer-card">
        <h2 className="font-heading text-[1.375rem] leading-tight text-heading">Find a swimmer</h2>
        <div className="mt-3">
          <InlineError message="Couldn't load the roster." reloadOnRetry />
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6" data-testid="find-swimmer-card">
      <h2 className="font-heading text-[1.375rem] leading-tight text-heading">Find a swimmer</h2>
      <label className="mt-3.5 flex h-[46px] items-center gap-2.5 rounded-button border border-border bg-background px-4 text-sm text-text-secondary focus-within:border-text-secondary">
        <span className="inline-flex flex-none text-text-secondary">
          <SearchIcon />
        </span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Swimmer or parent name"
          aria-label="Search swimmers"
          className="min-w-0 flex-1 bg-transparent text-text placeholder:text-text-secondary focus:outline-none"
        />
      </label>

      <p className="mt-3.5 text-xs font-extrabold uppercase tracking-[0.08em] text-text-secondary">
        {query.trim().length === 0 ? "Recent" : `${filtered.length} result${filtered.length === 1 ? "" : "s"}`}
      </p>

      {recent.length === 0 ? (
        <p className="mt-3 border-t border-border pt-3 text-sm text-text-secondary">
          No swimmers match your search.
        </p>
      ) : (
        <ul className="mt-1 flex flex-col">
          {recent.map((swimmer) => {
            const initial = swimmer.firstName.charAt(0).toUpperCase();
            const metaLine = `Age ${swimmer.age} · ${lastLessonLabel(swimmer.lastLesson?.startsAt)}`;
            return (
              <li key={swimmer.id} className="border-t border-border">
                <Link
                  href={`/coach/swimmers/${swimmer.id}`}
                  className="flex items-center gap-3 py-3 min-h-[44px] transition-colors duration-150 hover:bg-surface-soft"
                >
                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-surface-soft text-sm font-extrabold text-text"
                  >
                    {initial}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-heading">
                      {swimmer.firstName} {swimmer.lastName}
                    </p>
                    <p className="truncate text-xs text-text-secondary">{metaLine}</p>
                  </div>
                  <span className="flex-none text-text-secondary">
                    <ChevronRight />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <Link
        href="/coach/swimmers"
        className="mt-1 inline-flex min-h-11 items-center text-sm font-bold text-link transition-colors duration-150 hover:text-link-hover"
      >
        View all swimmers ›
      </Link>
    </section>
  );
}
