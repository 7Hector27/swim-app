"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

import {
  formatDateRange,
  type MeetResultsResponse,
} from "@swim-app/shared";

import SwimTag from "@/components/SwimTag";
import MeetEditPanel from "./MeetEditPanel";
import type { EditMeetSwimmer, EditMeetStandardSet } from "./MeetEditPanel";

const COURSE_LABELS: Record<MeetResultsResponse["meet"]["course"], string> = {
  scy: "SCY",
  scm: "SCM",
  lcm: "LCM",
};
const STROKE_LABELS: Record<MeetResultsResponse["swimmers"][number]["events"][number]["eventStroke"], string> = {
  free: "Free",
  back: "Back",
  breast: "Breast",
  fly: "Fly",
  im: "IM",
};

type FilterKey = "all" | "new_cuts" | "pbs";

const STILL_TO_ENTER_INITIAL = 8;

interface CoachMeetDetailContentProps {
  results: MeetResultsResponse;
  swimmers: EditMeetSwimmer[];
  standardSets: EditMeetStandardSet[];
  entrySwimmerIds: string[];
}

export default function CoachMeetDetailContent({
  results,
  swimmers,
  standardSets,
  entrySwimmerIds,
}: CoachMeetDetailContentProps) {
  const { meet, summary, swimmers: cards, stillToEnter } = results;
  const [filter, setFilter] = useState<FilterKey>("all");
  const [editing, setEditing] = useState(false);
  const [showAllStillToEnter, setShowAllStillToEnter] = useState(false);

  const filteredCards = useMemo(() => {
    if (filter === "all") return cards;
    if (filter === "new_cuts") return cards.filter((card) => card.hasNewCutAtThisMeet);
    return cards.filter((card) => card.hasPbAtThisMeet);
  }, [cards, filter]);

  const visibleStillToEnter = showAllStillToEnter
    ? stillToEnter
    : stillToEnter.slice(0, STILL_TO_ENTER_INITIAL);
  const hiddenStillToEnterCount = stillToEnter.length - visibleStillToEnter.length;

  return (
    <div className="flex flex-col flex-1">
      <main className="flex-1 px-page py-8 tablet:py-14">
        <div className="mx-auto max-w-content flex flex-col gap-6 desktop:gap-8">
          <Link
            href="/coach/meets"
            className="text-sm text-link hover:text-link-hover inline-block"
          >
            ‹ Meets
          </Link>

          {editing ? (
            <MeetEditPanel
              meet={meet}
              swimmers={swimmers}
              standardSets={standardSets}
              initialEntryIds={entrySwimmerIds}
              onClose={() => setEditing(false)}
            />
          ) : (
            <>
              <MeetHeader meet={meet} onEdit={() => setEditing(true)} />

              <SummaryTiles
                summary={summary}
                standardSetKind={meet.standardSetKind}
              />

              <div className="flex flex-col gap-2 tablet:flex-row tablet:items-center tablet:justify-between">
                <Link
                  href={`/coach/meets/${meet.id}/enter`}
                  className="inline-flex items-center justify-center w-full tablet:w-auto px-6 min-h-12 font-bold text-sm rounded-button bg-button-primary-background text-button-primary-text"
                >
                  Enter times
                </Link>
                <p className="text-xs text-text-secondary tablet:text-right">
                  Tap a swimmer or event to edit or delete it on the enter-times screen.
                </p>
              </div>

              <section aria-label="Results by swimmer" className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <h2
                    className="font-heading font-semibold text-xl text-heading"
                    style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
                  >
                    Results by swimmer
                  </h2>
                  <FilterPills filter={filter} onChange={setFilter} />
                </div>

                {filteredCards.length === 0 ? (
                  <p className="text-sm text-text-secondary">
                    {cards.length === 0
                      ? "No times saved yet. Tap Enter times to start."
                      : filter === "new_cuts"
                        ? "No new cuts at this meet yet."
                        : "No PBs at this meet yet."}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 desktop:grid-cols-2 gap-4">
                    {filteredCards.map((card) => (
                      <SwimmerCard
                        key={card.swimmerId}
                        meetId={meet.id}
                        standardSetKind={meet.standardSetKind}
                        standardSetName={meet.standardSetName}
                        card={card}
                      />
                    ))}
                  </div>
                )}
              </section>

              {stillToEnter.length > 0 && (
                <section aria-label="Still to enter" className="flex flex-col gap-3">
                  <h2
                    className="font-heading font-semibold text-xl text-heading"
                    style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
                  >
                    Still to enter
                  </h2>
                  <ul className="rounded-card border border-border bg-background divide-y divide-border">
                    {visibleStillToEnter.map((entry) => (
                      <li key={entry.swimmerId}>
                        <Link
                          href={`/coach/meets/${meet.id}/enter?swimmer=${entry.swimmerId}`}
                          className="flex items-center justify-between gap-3 px-4 min-h-12 text-sm text-text"
                        >
                          <span>
                            {entry.firstName} {entry.lastName}
                          </span>
                          <span className="text-xs text-text-secondary">Enter times</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {hiddenStillToEnterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAllStillToEnter(true)}
                      className="text-sm text-link hover:text-link-hover self-start"
                    >
                      Show {hiddenStillToEnterCount} more swimmers
                    </button>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

// ── Header ──────────────────────────────────────────────────────────────────

function MeetHeader({
  meet,
  onEdit,
}: {
  meet: MeetResultsResponse["meet"];
  onEdit: () => void;
}) {
  const dateRange = formatDateRange(meet.startDate, meet.endDate);
  const ageAsOf = formatDateRange(meet.startDate, meet.startDate);
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex flex-col gap-1 min-w-0">
        <h1
          className="text-heading font-heading font-semibold text-3xl tablet:text-4xl break-words"
          style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
        >
          {meet.name}
        </h1>
        <p className="text-sm text-text-secondary">
          {dateRange} · {COURSE_LABELS[meet.course]} · {meet.standardSetName} · Ages as of {ageAsOf}
        </p>
        <Link
          href={`/coach/meets?tab=cuts&setId=${meet.standardSetId}`}
          className="inline-flex min-h-11 items-center self-start text-sm font-bold text-link hover:text-link-hover"
        >
          View time standards
        </Link>
      </div>
      <button
        type="button"
        onClick={onEdit}
        className="text-sm text-link hover:text-link-hover min-h-11 px-1 shrink-0"
      >
        Edit meet
      </button>
    </div>
  );
}

// ── Summary tiles ───────────────────────────────────────────────────────────

function SummaryTiles({
  summary,
  standardSetKind,
}: {
  summary: MeetResultsResponse["summary"];
  standardSetKind: MeetResultsResponse["meet"]["standardSetKind"];
}) {
  const cutLabel = standardSetKind === "levels" ? "new cuts" : "newly qualified";
  const highlight = `${summary.pbCount} ${summary.pbCount === 1 ? "PB" : "PBs"} · ${summary.newCutCount} ${cutLabel}`;
  const swimmersNote =
    summary.swimmersWithResults === 1
      ? "across 1 swimmer at this meet"
      : `across ${summary.swimmersWithResults} swimmers at this meet`;

  return (
    <div className="grid grid-cols-2 gap-3 desktop:gap-4">
      <div className="col-span-2 rounded-card bg-button-primary-background text-button-primary-text p-4 tablet:p-5 flex flex-col gap-1">
        <span
          className="font-heading font-semibold text-2xl tablet:text-3xl"
          style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
        >
          {highlight}
        </span>
        <span className="text-xs tablet:text-sm opacity-90">{swimmersNote}</span>
      </div>
      {standardSetKind === "levels" && (
        <Tile value={summary.swimmersMovedUp} label="moved up a level" />
      )}
      <Tile
        value={summary.swimmersStillToEnter}
        label={summary.swimmersStillToEnter === 1 ? "swimmer still to enter" : "swimmers still to enter"}
      />
    </div>
  );
}

function Tile({ value, label }: { value: number; label: string }) {
  return (
    <div className="rounded-card border border-border bg-background p-4 flex flex-col gap-1">
      <span
        className="font-heading font-semibold text-2xl tablet:text-3xl text-text"
        style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
      >
        {value}
      </span>
      <span className="text-xs text-text-secondary">{label}</span>
    </div>
  );
}

// ── Filter pills ────────────────────────────────────────────────────────────

function FilterPills({
  filter,
  onChange,
}: {
  filter: FilterKey;
  onChange: (next: FilterKey) => void;
}) {
  const options: Array<{ value: FilterKey; label: string }> = [
    { value: "all", label: "All" },
    { value: "new_cuts", label: "New cuts" },
    { value: "pbs", label: "PBs" },
  ];
  return (
    <div className="flex gap-2 flex-wrap">
      {options.map((option) => {
        const active = filter === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`inline-flex items-center px-3.5 min-h-11 text-xs font-semibold rounded-full border whitespace-nowrap ${
              active
                ? "bg-button-primary-background border-button-primary-background text-button-primary-text"
                : "bg-background border-border text-text-secondary"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

// ── Swimmer card ────────────────────────────────────────────────────────────

function SwimmerCard({
  meetId,
  standardSetKind,
  standardSetName,
  card,
}: {
  meetId: string;
  standardSetKind: MeetResultsResponse["meet"]["standardSetKind"];
  standardSetName: string;
  card: MeetResultsResponse["swimmers"][number];
}) {
  const enterHref = `/coach/meets/${meetId}/enter?swimmer=${card.swimmerId}&mode=edit`;
  return (
    <article className="rounded-card border border-border bg-background flex flex-col">
      <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-2">
        <div className="flex flex-col gap-0.5 min-w-0">
          <Link
            href={`/coach/swimmers/${card.swimmerId}`}
            className="text-base font-semibold text-text hover:text-link truncate"
          >
            {card.firstName} {card.lastName}
          </Link>
          {card.ageGroupLabel && (
            <span className="text-xs text-text-secondary">{card.ageGroupLabel}</span>
          )}
        </div>
        <Link
          href={enterHref}
          className="inline-flex items-center justify-center px-3 min-h-9 text-xs font-semibold rounded-button border border-border text-text hover:text-link shrink-0"
        >
          Edit
        </Link>
      </div>
      <ul className="flex flex-col divide-y divide-border px-4">
        {card.events.map((event) => (
          <li key={event.swimId}>
            <Link
              href={enterHref}
              className="flex flex-col gap-1.5 py-3 group"
              aria-label={`Edit ${event.eventDistance} ${STROKE_LABELS[event.eventStroke]} for ${card.firstName}`}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-text group-hover:text-link">
                  {event.eventDistance} {STROKE_LABELS[event.eventStroke]} · {event.timeString}
                </span>
                <LevelBadge event={event} standardSetKind={standardSetKind} />
              </div>
              <EventChips
                event={event}
                standardSetKind={standardSetKind}
                standardSetName={standardSetName}
                ageGroupLabel={card.ageGroupLabel}
              />
            </Link>
          </li>
        ))}
      </ul>
      {card.focusEvents.length > 0 && (
        <div className="flex flex-col gap-1.5 px-4 py-3 border-t border-border">
          <span className="text-xs font-semibold text-text">Focus before the next meet</span>
          <span className="text-xs text-text-secondary">
            {card.focusEvents
              .map(
                (focus) =>
                  `${focus.eventDistance} ${STROKE_LABELS[focus.eventStroke]}: ${focus.secondsAway.toFixed(2)} s to ${focus.levelName} (${focus.percentAway.toFixed(1)}%)`,
              )
              .join(" · ")}
          </span>
        </div>
      )}
    </article>
  );
}

// Right-aligned badge on an event row. Levels sets get their reached level
// (or "No cut yet" when a cut exists but hasn't been made). Qualifying sets
// don't get a badge — the chip below ("ISL Champs qualified") is the
// signal, and showing both reads as redundant. DQs always show "DQ".
function LevelBadge({
  event,
  standardSetKind,
}: {
  event: MeetResultsResponse["swimmers"][number]["events"][number];
  standardSetKind: MeetResultsResponse["meet"]["standardSetKind"];
}) {
  if (event.isDq) {
    return (
      <SwimTag tone="dq">DQ</SwimTag>
    );
  }
  if (standardSetKind !== "levels") return null;
  if (event.reachedLevelName) {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-semibold rounded-full bg-button-primary-background text-button-primary-text">
        {event.reachedLevelName}
      </span>
    );
  }
  if (!event.hasCutForEvent) return null;
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 text-xs font-medium rounded-full bg-surface-soft text-text-secondary">
      No cut yet
    </span>
  );
}

function EventChips({
  event,
  standardSetKind,
  standardSetName,
  ageGroupLabel,
}: {
  event: MeetResultsResponse["swimmers"][number]["events"][number];
  standardSetKind: MeetResultsResponse["meet"]["standardSetKind"];
  standardSetName: string;
  ageGroupLabel: string | null;
}) {
  const chips: Array<{ tone: "info" | "accent" | "muted" | "warning"; label: string; bold?: boolean }> = [];
  if (event.isDq) {
    chips.push({
      tone: "muted",
      label: "Disqualified · doesn't count toward PBs or cuts",
    });
  } else {
    if (event.isNewLevelAtThisMeet && event.reachedLevelName) {
      chips.push({ tone: "accent", bold: true, label: `New ${event.reachedLevelName} cut` });
    }
    // Qualifying-set signal: show the chip whenever the swim qualifies — bold
    // when newly qualified at this meet, muted when they were already there.
    if (standardSetKind === "qualifying" && event.qualifiedLevelName) {
      if (event.isNewlyQualifiedAtThisMeet) {
        chips.push({
          tone: "accent",
          bold: true,
          label: `${event.qualifiedLevelName} qualified`,
        });
      } else {
        chips.push({ tone: "muted", label: `${event.qualifiedLevelName} qualified` });
      }
    }
    if (event.isPbAtThisMeet) {
      const delta =
        event.pbBeforeTimeHundredths !== null && event.timeHundredths !== null
          ? formatHundredthsDelta(event.pbBeforeTimeHundredths - event.timeHundredths)
          : null;
      chips.push({
        tone: "info",
        bold: true,
        label: delta ? `PB, down ${delta}` : "First time swum",
      });
    } else if (event.pbBeforeTimeHundredths !== null && event.timeHundredths !== null) {
      const diff = event.timeHundredths - event.pbBeforeTimeHundredths;
      if (diff > 0 && event.pbBeforeTimeString !== null) {
        chips.push({
          tone: "muted",
          label: `Up ${formatHundredthsDelta(diff)} · PB stays ${event.pbBeforeTimeString}`,
        });
      }
    } else if (event.pbBeforeTimeHundredths === null && event.timeHundredths !== null) {
      chips.push({ tone: "info", label: "First time swum" });
    }
    if (event.nextLevelName && event.nextLevelSecondsAway !== null) {
      chips.push({
        tone: "info",
        label: `${event.nextLevelSecondsAway.toFixed(2)} s to ${event.nextLevelName}`,
      });
    } else if (
      standardSetKind === "qualifying" &&
      event.secondsAwayToQualify !== null &&
      event.qualifiedLevelName === null
    ) {
      // Qualifying sets have exactly one cut per bracket; the shared helper
      // doesn't surface the level name when not qualified, so we fall back
      // to the set name for the chip (e.g. "0.40 s to ISL Champs").
      chips.push({
        tone: "info",
        label: `${event.secondsAwayToQualify.toFixed(2)} s to ${standardSetName}`,
      });
    }
    // Set doesn't define a cut for this (age group, event) — distinct from
    // "below B" / "not qualified". Show a muted note so it's obvious that
    // chips are missing on purpose. Strip the "Girls "/"Boys " prefix from
    // the age-group label since the swimmer's sex is already on the card
    // header, which keeps the chip tight.
    if (
      !event.hasCutForEvent &&
      event.timeHundredths !== null &&
      ageGroupLabel !== null
    ) {
      const bracket = ageGroupLabel.replace(/^(Girls|Boys)\s+/, "");
      chips.push({
        tone: "muted",
        label: `No ${standardSetName} cut for ${bracket}`,
      });
    }
  }
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {chips.map((chip, index) => (
        <span key={`${chip.label}-${index}`} className={chipClass(chip.tone, chip.bold)}>
          {chip.label}
        </span>
      ))}
    </div>
  );
}

function chipClass(
  tone: "info" | "accent" | "muted" | "warning",
  bold?: boolean,
): string {
  const weight = bold === true ? "font-semibold" : "";
  switch (tone) {
    case "accent":
      return `inline-flex items-center px-2.5 py-1 rounded-full text-xs bg-button-primary-background text-button-primary-text ${weight}`;
    case "warning":
      return `inline-flex items-center px-2.5 py-1 rounded-full text-xs bg-warning/15 text-warning ${weight}`;
    case "muted":
      return `inline-flex items-center px-2.5 py-1 rounded-full text-xs bg-surface-soft text-text-secondary ${weight}`;
    case "info":
    default:
      return `inline-flex items-center px-2.5 py-1 rounded-full text-xs bg-surface-soft text-text ${weight}`;
  }
}

// Format a non-negative hundredths delta as "X.YY" (seconds + hundredths)
// or "M:SS.HH" when it spills over a minute.
function formatHundredthsDelta(hundredths: number): string {
  const abs = Math.abs(hundredths);
  if (abs < 6000) return (abs / 100).toFixed(2);
  const minutes = Math.floor(abs / 6000);
  const remainder = abs % 6000;
  const seconds = Math.floor(remainder / 100);
  const hun = remainder % 100;
  return `${minutes}:${String(seconds).padStart(2, "0")}.${String(hun).padStart(2, "0")}`;
}
