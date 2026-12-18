"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type {
  CoachTimesBoardResponse,
  TimesBoardAgingUpRow,
  TimesBoardClosestRow,
  TimesBoardRecentMeet,
} from "@swim-app/shared";

import type { FetchCoachTimesBoardResult } from "@/lib/api/coachTimesBoard";

interface CoachTimesBoardContentProps {
  result: FetchCoachTimesBoardResult;
}

const MONTH_ABBREV = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

const COURSE_LABELS = { scy: "SCY", scm: "SCM", lcm: "LCM" } as const;

const STROKE_LABELS: Record<string, string> = {
  free: "Free",
  back: "Back",
  breast: "Breast",
  fly: "Fly",
  im: "IM",
};

// Initial rows shown before the "Show more" toggle expands the list.
const CLOSEST_INITIAL = 10;

function birthdayBadgeParts(iso: string): { month: string; day: number } {
  const monthIdx = Number(iso.slice(5, 7)) - 1;
  const day = Number(iso.slice(8, 10));
  const month = MONTH_ABBREV[monthIdx] ?? "Jan";
  return { month: month.toUpperCase(), day };
}

function eventLabel(distance: number, stroke: string): string {
  return `${distance} ${STROKE_LABELS[stroke] ?? stroke}`;
}

export default function CoachTimesBoardContent({ result }: CoachTimesBoardContentProps) {
  if (!result.ok) {
    return (
      <div className="flex flex-col flex-1">
        <main className="flex-1 px-page py-12">
          <div className="mx-auto max-w-content flex flex-col gap-4">
            <h1
              className="text-heading font-heading font-semibold"
              style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
            >
              Times &amp; cuts
            </h1>
            <p className="text-sm text-text-secondary">
              Could not load the board. Refresh to try again.
            </p>
          </div>
        </main>
      </div>
    );
  }
  return <BoardBody data={result.data} />;
}

interface BoardBodyProps {
  data: CoachTimesBoardResponse;
}

function BoardBody({ data }: BoardBodyProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [showAllClosest, setShowAllClosest] = useState(false);

  const { filters, set, summary, closestToCut, agingUpSoon, recentMeets } = data;

  // Qualifying sets (ISL today) don't have ordered levels. "Cut" copy only
  // reads right for levels sets like USA Swimming; swap in "qualifying"
  // labels for the two surfaces where the distinction shows.
  const isQualifying = set?.kind === "qualifying";
  const closestHeading = isQualifying ? "Closest to qualifying" : "Closest to a cut";
  const withinOneSecondLabel = isQualifying ? "within 1 s of qualifying" : "within 1 s of a cut";

  const closestShown = useMemo(() => {
    if (showAllClosest) return closestToCut;
    return closestToCut.slice(0, CLOSEST_INITIAL);
  }, [closestToCut, showAllClosest]);

  function navigateWithFilter(key: "league" | "set", value: string | null) {
    const params = new URLSearchParams(searchParams?.toString() ?? "");
    if (value === null) params.delete(key);
    else params.set(key, value);
    const queryString = params.toString();
    router.push(queryString.length > 0 ? `${pathname}?${queryString}` : pathname);
  }

  return (
    <div className="flex flex-col flex-1">
      <main className="flex-1 px-page py-8 pb-tab-safe tablet:py-12">
        <div className="mx-auto max-w-content flex flex-col gap-8">
          {/* Header */}
          <div className="flex flex-col gap-3">
            <Link
              href="/dashboard"
              className="text-xs font-semibold text-link hover:text-link-hover"
            >
              ‹ Dashboard
            </Link>
            <div className="flex flex-col gap-1">
              <h1
                className="text-heading font-heading font-semibold text-3xl tablet:text-4xl"
                style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
              >
                Times &amp; cuts
              </h1>
              <p className="text-sm text-text-secondary">
                Who&apos;s closest to their next cut, from every meet you&apos;ve entered.
              </p>
            </div>

            {/* Filter pills: league */}
            <div className="flex flex-wrap gap-2">
              {filters.leagues.map((option) => {
                const isSelected = option.key === filters.selectedLeague;
                return (
                  <FilterPill
                    key={option.key}
                    label={option.label}
                    selected={isSelected}
                    disabled={!isSelected && option.swimmerCount === 0}
                    onClick={() => navigateWithFilter("league", option.key === "all" ? null : option.key)}
                  />
                );
              })}
            </div>

            {/* Filter pills: standards set. Rendered even when only one set
                is loaded so the UI stays visually consistent (one highlighted
                pill), and the second set appears automatically once a
                qualifying-set like Irvine Swim League is loaded. */}
            {filters.standardSets.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {filters.standardSets.map((option) => (
                  <FilterPill
                    key={option.key}
                    label={option.name}
                    selected={option.isSelected}
                    onClick={() =>
                      navigateWithFilter(
                        "set",
                        option.key === "usa-swimming" ? null : option.key,
                      )
                    }
                  />
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-xs text-text-secondary">
                {set !== null
                  ? `${set.name} age group cuts`
                  : "No standards loaded for today"}
              </p>
              {/* Once-a-season admin — the pill bar above picks a set to view
                  against; this link is where coaches go to edit the cuts
                  themselves. Kept out of the top nav on purpose. */}
              <Link
                href="/coach/standards"
                className="text-xs font-semibold text-link hover:text-link-hover"
              >
                Edit time standards &rsaquo;
              </Link>
            </div>
          </div>

          {/* Summary tiles */}
          <div className="grid grid-cols-2 gap-3 desktop:grid-cols-3">
            <div className="col-span-2 desktop:col-span-1 bg-button-primary-background text-on-accent rounded-card p-4 flex flex-col gap-1">
              <span
                className="font-heading text-3xl"
                style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
              >
                {summary.newCuts.cutCount} new cut{summary.newCuts.cutCount === 1 ? "" : "s"}
              </span>
              <span className="text-xs">
                {summary.newCuts.cutCount === 0
                  ? `No new cuts yet since ${summary.newCuts.seasonLabel}`
                  : `Hit since ${summary.newCuts.seasonLabel.split(" ")[0]}, across ${summary.newCuts.swimmerCount} swimmer${summary.newCuts.swimmerCount === 1 ? "" : "s"}`}
              </span>
            </div>
            <div className="bg-surface-soft rounded-card p-4 flex flex-col gap-1">
              <span
                className="font-heading text-3xl text-heading"
                style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
              >
                {summary.withinOneSecondCount}
              </span>
              <span className="text-xs text-text-secondary">
                swimmer{summary.withinOneSecondCount === 1 ? "" : "s"} {withinOneSecondLabel}
              </span>
            </div>
            <div className="bg-surface-soft rounded-card p-4 flex flex-col gap-1">
              <span
                className="font-heading text-3xl text-heading"
                style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
              >
                {summary.mostRecentMeetPbs?.pbCount ?? 0}
              </span>
              <span className="text-xs text-text-secondary">
                {summary.mostRecentMeetPbs !== null
                  ? `PBs at ${summary.mostRecentMeetPbs.meetName}`
                  : "No meets with results yet"}
              </span>
            </div>
          </div>

          {/* Two-column grid on desktop; stacked on mobile. */}
          <div className="grid grid-cols-1 gap-8 desktop:grid-cols-2 desktop:gap-10">
            {/* Closest to a cut (or "qualifying" for qualifying sets). */}
            <section className="flex flex-col gap-3">
              <div className="flex flex-col gap-0.5">
                <h2
                  className="font-heading font-semibold text-xl text-heading"
                  style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
                >
                  {closestHeading}
                </h2>
                <p className="text-xs text-text-secondary">
                  Smallest gap first. Tap a swimmer for their times.
                </p>
              </div>
              {closestToCut.length === 0 ? (
                <EmptyCard>No swimmers ranked yet. Record a meet time to see this list.</EmptyCard>
              ) : (
                <div className="bg-surface-soft rounded-card px-4">
                  {closestShown.map((row, index) => (
                    <ClosestRow key={row.swimmerId + row.eventStroke + row.eventDistance} row={row} first={index === 0} />
                  ))}
                  {closestToCut.length > CLOSEST_INITIAL && !showAllClosest && (
                    <button
                      type="button"
                      onClick={() => setShowAllClosest(true)}
                      className="w-full text-left text-sm font-semibold text-link hover:text-link-hover py-3 border-t border-border"
                    >
                      Show {closestToCut.length - CLOSEST_INITIAL} more
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* Aging up soon */}
            <section className="flex flex-col gap-3">
              <div className="flex flex-col gap-0.5">
                <h2
                  className="font-heading font-semibold text-xl text-heading"
                  style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
                >
                  Aging up soon
                </h2>
                <p className="text-xs text-text-secondary">
                  Their cuts get faster on their birthday.
                </p>
              </div>
              {agingUpSoon.length === 0 ? (
                <EmptyCard>No swimmers aging up in the next 60 days.</EmptyCard>
              ) : (
                <div className="bg-surface-soft rounded-card px-4">
                  {agingUpSoon.map((row, index) => (
                    <AgingUpRow key={row.swimmerId} row={row} first={index === 0} />
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Recent meets */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <h2
                className="font-heading font-semibold text-xl text-heading"
                style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
              >
                Recent meets
              </h2>
              <Link
                href="/coach/meets/new"
                className="text-xs font-semibold text-link hover:text-link-hover"
              >
                + New meet
              </Link>
            </div>
            {recentMeets.length === 0 ? (
              <EmptyCard>No meets yet. Create one to start recording results.</EmptyCard>
            ) : (
              <div className="bg-surface-soft rounded-card px-4">
                {recentMeets.map((meet, index) => (
                  <MeetRow key={meet.meetId} meet={meet} first={index === 0} />
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

function FilterPill({
  label,
  selected,
  disabled,
  onClick,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const base =
    "inline-flex items-center justify-center min-h-[44px] px-4 rounded-full text-sm transition-colors duration-150";
  const className = selected
    ? `${base} bg-button-primary-background text-button-primary-text font-semibold`
    : `${base} bg-surface-soft text-text-secondary hover:text-text ${disabled ? "opacity-40" : ""}`;
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled && !selected}
      onClick={onClick}
      className={className}
    >
      {label}
    </button>
  );
}

function EmptyCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-surface-soft rounded-card p-4 text-sm text-text-secondary">{children}</div>
  );
}

function ClosestRow({ row, first }: { row: TimesBoardClosestRow; first: boolean }) {
  // Deep-link straight into the swimmer's Times tab — the default tab is
  // Evaluations, which buries the thing the coach just tapped to see.
  const href = `/coach/swimmers/${row.swimmerId}?tab=times`;
  const borderClass = first ? "" : "border-t border-border";
  const progressWidth = row.progressPercent !== null ? `${Math.round(row.progressPercent)}%` : "0%";
  const isQualifying = row.setKind === "qualifying";
  return (
    <Link
      href={href}
      className={`flex flex-col gap-1.5 py-3 ${borderClass} text-text hover:bg-section-item-hover`}
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-semibold">
          {row.firstName} {row.lastInitial} · {row.age}
        </span>
        <span className="text-sm font-semibold text-accent">
          {row.secondsAway.toFixed(2)} s to {row.nextLevelName}
        </span>
      </div>
      <span className="text-xs text-text-secondary">
        {eventLabel(row.eventDistance, row.eventStroke)} · best {row.bestTimeString}
        {row.bestMeetName !== null && ` · ${row.bestMeetName}`}
        {" · "}
        {COURSE_LABELS[row.course]}
      </span>
      {isQualifying ? (
        // Qualifying sets have one cut per event, no progress bar.
        <div className="flex justify-between text-xs text-text-secondary">
          <span>best {row.bestTimeString}</span>
          <span>{row.nextLevelName} {row.nextLevelCutString}</span>
        </div>
      ) : row.progressPercent !== null ? (
        <>
          <div className="relative h-2 rounded-full bg-background overflow-hidden">
            <div
              className="absolute inset-y-0 left-0 bg-button-primary-background"
              style={{ width: progressWidth }}
            />
          </div>
          <div className="flex justify-between text-xs text-text-secondary">
            <span>
              {row.reachedLevelName ?? ""}{row.reachedLevelName ? " " : ""}
              {row.previousLevelCutString ?? ""}
            </span>
            <span>{row.nextLevelName} {row.nextLevelCutString}</span>
          </div>
        </>
      ) : (
        <div className="flex justify-between text-xs text-text-secondary">
          <span>first cut</span>
          <span>{row.nextLevelName} {row.nextLevelCutString}</span>
        </div>
      )}
    </Link>
  );
}

function AgingUpRow({ row, first }: { row: TimesBoardAgingUpRow; first: boolean }) {
  const { month, day } = birthdayBadgeParts(row.birthday);
  const borderClass = first ? "" : "border-t border-border";
  return (
    <div className={`flex items-center gap-3 py-3 ${borderClass}`}>
      <div
        className="w-11 h-11 rounded-xl bg-background text-heading flex-none flex flex-col items-center justify-center text-[11px] font-semibold leading-tight"
        aria-hidden="true"
      >
        <span>{month}</span>
        <span className="text-[15px]">{day}</span>
      </div>
      <div className="flex flex-col gap-0.5 flex-1 min-w-0">
        <span className="text-sm font-semibold text-text">
          {row.firstName} {row.lastInitial} ages up to {row.nextAgeGroupLabel}
        </span>
        {row.note !== null && (
          <span className="text-xs text-text-secondary">{row.note}</span>
        )}
      </div>
    </div>
  );
}

function MeetRow({ meet, first }: { meet: TimesBoardRecentMeet; first: boolean }) {
  const borderClass = first ? "" : "border-t border-border";
  const totalLabel =
    meet.entryCount > 0
      ? `${meet.swimmersEnteredCount} of ${meet.entryCount} swimmers entered`
      : meet.swimmersEnteredCount > 0
        ? `${meet.swimmersEnteredCount} swimmer${meet.swimmersEnteredCount === 1 ? "" : "s"} entered`
        : "No entries yet";
  return (
    <Link
      href={`/coach/meets/${meet.meetId}`}
      className={`flex items-center gap-3 py-3 ${borderClass} text-text hover:bg-section-item-hover`}
    >
      <div className="flex flex-col gap-0.5 flex-1 min-w-0">
        <span className="text-sm font-semibold truncate">{meet.name}</span>
        <span className="text-xs text-text-secondary">
          {meet.dateRangeLabel} · {meet.courseLabel} · {meet.standardSetName} · {totalLabel}
        </span>
      </div>
    </Link>
  );
}
