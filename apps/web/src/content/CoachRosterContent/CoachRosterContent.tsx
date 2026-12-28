"use client";

import { useMemo, useState } from "react";

import type { CoachSwimmer } from "@swim-app/shared";

import {
  countByFilter,
  formatNextLessonDateTime,
  formatShortDate,
  formatWeekdayDate,
  groupByRecency,
  matchesFilter,
  matchesSearch,
  sexLabel,
  sortByAgeYoungestFirst,
  sortByName,
  swimmerClubLabel,
  swimmerLeaguesLabel,
  type FilterKey,
  type SortKey,
} from "./helpers";

interface Props {
  swimmers: CoachSwimmer[];
  nowIso: string;
}

const EVERYONE_ELSE_INITIAL_LIMIT = 10;

const FILTER_CHIPS: readonly { value: FilterKey; label: string }[] = [
  { value: "all", label: "All" },
  { value: "club", label: "Club" },
  { value: "summer_league", label: "Summer League" },
  { value: "unlinked", label: "Not linked" },
];

const SORT_OPTIONS: readonly { value: SortKey; label: string }[] = [
  { value: "recent", label: "Recent and upcoming" },
  { value: "name", label: "Name A to Z" },
  { value: "age", label: "Age, youngest first" },
];

function HouseIcon() {
  return (
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 11l9-7 9 7" />
      <path d="M5 10v10h14V10" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6z" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </svg>
  );
}

function FlagIcon() {
  return (
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 21V4" />
      <path d="M5 4h11l-2 4 2 4H5" />
    </svg>
  );
}

function ChevronRight() {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </svg>
  );
}

function initialOf(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}

function sectionCountPill(count: number) {
  return (
    <span className="inline-flex items-center rounded-button bg-surface-soft px-2.5 py-0.5 text-xs font-extrabold text-text-secondary">
      {count}
    </span>
  );
}

function SectionHeader({ label, count }: { label: string; count: number }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 pb-2 pt-1 first:pt-0">
      <span className="text-xs font-extrabold uppercase tracking-[0.1em] text-accent">{label}</span>
      {sectionCountPill(count)}
    </div>
  );
}

type RowKind = "seenRecently" | "comingUp" | "everyoneElse" | "flat";

function phoneKeyDate(swimmer: CoachSwimmer, kind: RowKind): { text: string; emphasized: boolean } {
  if (kind === "seenRecently" && swimmer.lastLesson) {
    return { text: `Seen ${formatShortDate(swimmer.lastLesson.startsAt)}`, emphasized: true };
  }
  if (kind === "comingUp" && swimmer.nextLesson) {
    return { text: formatWeekdayDate(swimmer.nextLesson.startsAt), emphasized: true };
  }
  if (swimmer.lastLesson) {
    return { text: `Last seen ${formatShortDate(swimmer.lastLesson.startsAt)}`, emphasized: false };
  }
  if (swimmer.nextLesson) {
    return { text: formatWeekdayDate(swimmer.nextLesson.startsAt), emphasized: true };
  }
  return { text: "No lessons yet", emphasized: false };
}

function DesktopLessonsCell({
  swimmer,
  kind,
  nowIso,
}: {
  swimmer: CoachSwimmer;
  kind: RowKind;
  nowIso: string;
}) {
  const { lastLesson, nextLesson } = swimmer;
  if (!lastLesson && !nextLesson) {
    return <div className="text-sm text-text-secondary">No lessons yet</div>;
  }

  const lastBlock = lastLesson ? (
    <div>
      <div className="text-xs font-extrabold uppercase tracking-[0.08em] text-text-secondary">LAST SEEN</div>
      <div className="mt-px text-sm font-bold text-heading">{formatWeekdayDate(lastLesson.startsAt)}</div>
    </div>
  ) : null;

  const nextBlock = nextLesson ? (
    <div>
      <div className="text-xs font-extrabold uppercase tracking-[0.08em] text-text-secondary">NEXT</div>
      <div className="mt-px text-sm font-bold text-heading">
        {formatNextLessonDateTime(nextLesson.startsAt, nowIso)}
      </div>
    </div>
  ) : null;

  const nextFirst = kind === "comingUp";
  return (
    <div className="flex flex-col gap-1.5">
      {nextFirst ? nextBlock : lastBlock}
      {nextFirst ? lastBlock : nextBlock}
    </div>
  );
}

function AvatarCircle({ name, tone }: { name: string; tone: "warm" | "cool" }) {
  const palette =
    tone === "warm"
      ? "bg-[color:var(--color-pending-soft)] text-[color:var(--color-pending-text)]"
      : "bg-[color:var(--color-pill-countdown-background)] text-[color:var(--color-pill-countdown-text)]";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-9 w-9 flex-none items-center justify-center rounded-button text-sm font-extrabold ${palette}`}
    >
      {initialOf(name)}
    </span>
  );
}

function avatarTone(swimmer: CoachSwimmer): "warm" | "cool" {
  return swimmer.sex === "female" ? "cool" : "warm";
}

function DesktopRow({
  swimmer,
  kind,
  nowIso,
}: {
  swimmer: CoachSwimmer;
  kind: RowKind;
  nowIso: string;
}) {
  const clubLabel = swimmerClubLabel(swimmer.clubs);
  const leaguesLabel = swimmerLeaguesLabel(swimmer.currentLeagues);
  const isUnlinked = swimmer.householdName === null;

  return (
    <a
      href={`/coach/swimmers/${swimmer.id}`}
      className="grid grid-cols-[1.3fr_0.9fr_1.2fr_1.3fr_32px] items-center gap-4 border-t border-border py-3.5 transition-colors hover:bg-surface-soft"
    >
      <div className="flex min-w-0 items-center gap-3">
        <AvatarCircle name={swimmer.firstName} tone={avatarTone(swimmer)} />
        <div className="min-w-0">
          <div className="truncate text-base font-extrabold text-heading">
            {swimmer.firstName} {swimmer.lastName}
          </div>
          <div className="mt-0.5 text-xs text-text-secondary">
            Age {swimmer.age} · {sexLabel(swimmer.sex)}
          </div>
        </div>
      </div>
      <div className={`flex items-center gap-1.5 text-sm ${isUnlinked ? "text-text-secondary" : "text-text"}`}>
        <HouseIcon />
        <span className="truncate">{isUnlinked ? "No family yet" : `${swimmer.householdName} family`}</span>
      </div>
      <div className="min-w-0">
        <div className={`truncate text-sm font-semibold ${clubLabel ? "text-text" : "text-text-secondary"}`}>
          {clubLabel ?? "No club"}
        </div>
        <div className="mt-0.5 truncate text-xs text-text-secondary">{leaguesLabel ?? "No league"}</div>
      </div>
      <DesktopLessonsCell swimmer={swimmer} kind={kind} nowIso={nowIso} />
      <span className="flex justify-end text-text-secondary">
        <ChevronRight />
      </span>
    </a>
  );
}

function PhoneRow({
  swimmer,
  kind,
  nowIso,
}: {
  swimmer: CoachSwimmer;
  kind: RowKind;
  nowIso: string;
}) {
  const clubLabel = swimmerClubLabel(swimmer.clubs);
  const leaguesLabel = swimmerLeaguesLabel(swimmer.currentLeagues);
  const keyDate = phoneKeyDate(swimmer, kind);
  const isUnlinked = swimmer.householdName === null;

  return (
    <a
      href={`/coach/swimmers/${swimmer.id}`}
      className="flex gap-3 border-t border-border py-3.5 transition-colors hover:bg-surface-soft"
    >
      <AvatarCircle name={swimmer.firstName} tone={avatarTone(swimmer)} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-base font-extrabold text-heading">
            {swimmer.firstName} {swimmer.lastName}
          </span>
          <span
            className={`flex-none text-xs ${keyDate.emphasized ? "font-extrabold text-heading" : "text-text-secondary"}`}
          >
            {keyDate.text}
          </span>
        </div>
        <div className="mt-0.5 text-xs text-text-secondary">
          Age {swimmer.age} · {sexLabel(swimmer.sex)}
        </div>
        <div className={`mt-1.5 flex items-center gap-2 text-sm ${isUnlinked ? "text-text-secondary" : "text-text"}`}>
          <span className="flex flex-none text-text-secondary">
            <HouseIcon />
          </span>
          <span className="min-w-0 truncate">
            {isUnlinked ? "No family yet" : `${swimmer.householdName} family`}
          </span>
        </div>
        {clubLabel && (
          <div className="mt-1.5 flex items-center gap-2 text-sm text-text">
            <span className="flex flex-none text-text-secondary">
              <ShieldIcon />
            </span>
            <span className="min-w-0 truncate">{clubLabel}</span>
          </div>
        )}
        {swimmer.nextLesson && (
          <div className="mt-1.5 flex items-center gap-2 text-sm text-text">
            <span className="flex flex-none text-text-secondary">
              <CalendarIcon />
            </span>
            <span className="min-w-0 truncate">
              Next {formatNextLessonDateTime(swimmer.nextLesson.startsAt, nowIso)}
            </span>
          </div>
        )}
        {leaguesLabel && (
          <div className="mt-1.5 flex items-center gap-2 text-sm">
            <span className="flex flex-none text-text-secondary">
              <FlagIcon />
            </span>
            <span className="min-w-0 truncate text-text-secondary">{leaguesLabel}</span>
          </div>
        )}
      </div>
      <span className="self-center text-text-secondary">
        <ChevronRight />
      </span>
    </a>
  );
}

function SwimmerRow(props: { swimmer: CoachSwimmer; kind: RowKind; nowIso: string }) {
  return (
    <>
      <div className="hidden tablet:block">
        <DesktopRow {...props} />
      </div>
      <div className="tablet:hidden">
        <PhoneRow {...props} />
      </div>
    </>
  );
}

function FilterChip({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={[
        "inline-flex h-10 flex-none items-center rounded-button px-4 text-sm font-bold transition-colors",
        active
          ? "bg-[color:var(--color-section)] text-text-on-section"
          : "border border-border text-heading hover:bg-surface-soft",
      ].join(" ")}
    >
      {label}
      <span className="ml-1.5 text-xs font-extrabold opacity-75">{count}</span>
    </button>
  );
}

function SortDropdown({
  value,
  onChange,
  idPrefix,
}: {
  value: SortKey;
  onChange: (next: SortKey) => void;
  idPrefix: string;
}) {
  const current = SORT_OPTIONS.find((option) => option.value === value) ?? SORT_OPTIONS[0]!;
  return (
    <label className="relative inline-flex items-center gap-1.5 text-sm text-text-secondary" htmlFor={`${idPrefix}-sort`}>
      Sort{" "}
      <span className="font-bold text-heading">{current.label}</span>
      <svg
        aria-hidden="true"
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M6 9l6 6 6-6" />
      </svg>
      <select
        id={`${idPrefix}-sort`}
        value={value}
        onChange={(event) => onChange(event.target.value as SortKey)}
        className="absolute inset-0 cursor-pointer opacity-0"
        aria-label="Sort swimmers"
      >
        {SORT_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function CoachRosterContent({ swimmers, nowIso }: Props) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [sort, setSort] = useState<SortKey>("recent");
  const [everyoneElseExpanded, setEveryoneElseExpanded] = useState(false);

  const counts = useMemo(() => countByFilter(swimmers), [swimmers]);

  const searchActive = search.trim() !== "";

  const filtered = useMemo(
    () =>
      swimmers.filter((swimmer) => matchesFilter(swimmer, filter) && matchesSearch(swimmer, search)),
    [swimmers, filter, search],
  );

  const nowMs = useMemo(() => new Date(nowIso).getTime(), [nowIso]);

  const showSections = sort === "recent" && !searchActive;

  const grouping = useMemo(
    () => (showSections ? groupByRecency(filtered, nowMs) : null),
    [filtered, nowMs, showSections],
  );

  const flatList = useMemo(() => {
    if (sort === "name") return sortByName(filtered);
    if (sort === "age") return sortByAgeYoungestFirst(filtered);
    return sortByName(filtered);
  }, [filtered, sort]);

  const everyoneElseVisibleCount = everyoneElseExpanded
    ? grouping?.everyoneElse.length ?? 0
    : Math.min(grouping?.everyoneElse.length ?? 0, EVERYONE_ELSE_INITIAL_LIMIT);

  const everyoneElseHidden =
    (grouping?.everyoneElse.length ?? 0) - everyoneElseVisibleCount;

  return (
    <div
      className="relative z-[2] -mt-14 flex flex-col gap-4 tablet:-mt-24 desktop:-mt-28"
      data-testid="coach-swimmers-panel"
    >
      <div className="rounded-card border border-border bg-surface-raised p-4 tablet:px-5 tablet:py-3.5">
        <div className="flex flex-col gap-3 tablet:flex-row tablet:items-center tablet:gap-4">
          <label className="relative flex h-[46px] items-center gap-2.5 rounded-button bg-surface-soft px-4 text-sm text-text-secondary tablet:w-[300px]">
            <SearchIcon />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search swimmer or parent"
              aria-label="Search swimmer or parent"
              className="flex-1 bg-transparent text-text placeholder:text-text-secondary focus:outline-none"
            />
          </label>
          <div
            role="group"
            aria-label="Filter swimmers"
            className="-mx-4 flex gap-2 overflow-x-auto scrollbar-none px-4 tablet:mx-0 tablet:flex-wrap tablet:px-0"
          >
            {FILTER_CHIPS.map((chip) => (
              <FilterChip
                key={chip.value}
                label={chip.label}
                count={counts[chip.value]}
                active={filter === chip.value}
                onClick={() => setFilter(chip.value)}
              />
            ))}
          </div>
          <div className="hidden tablet:block tablet:ml-auto">
            <SortDropdown value={sort} onChange={setSort} idPrefix="desktop" />
          </div>
        </div>
      </div>

      <div className="rounded-card border border-border bg-surface-raised p-5 tablet:px-6 tablet:py-5">
        <div className="mb-2 flex items-center justify-between gap-3">
          <span className="text-xs text-text-secondary">
            {filtered.length} {filtered.length === 1 ? "swimmer" : "swimmers"}
          </span>
          <div className="tablet:hidden">
            <SortDropdown value={sort} onChange={setSort} idPrefix="phone" />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="pt-4 text-sm text-text-secondary">
            {searchActive ? (
              <>
                No swimmers match &ldquo;{search.trim()}&rdquo;.{" "}
                <a href="/coach/swimmers/new" className="font-bold text-accent">
                  Add swimmer
                </a>
              </>
            ) : (
              "No swimmers yet."
            )}
          </div>
        ) : (
          <div className="hidden tablet:grid grid-cols-[1.3fr_0.9fr_1.2fr_1.3fr_32px] gap-4 pb-2.5 pt-1 text-xs font-extrabold uppercase tracking-[0.08em] text-text-secondary">
            <span>SWIMMER</span>
            <span>FAMILY</span>
            <span>CLUB AND LEAGUES</span>
            <span>LESSONS</span>
            <span />
          </div>
        )}

        {grouping && filtered.length > 0 && (
          <>
            {grouping.seenRecently.length > 0 && (
              <>
                <SectionHeader label="SEEN RECENTLY" count={grouping.seenRecently.length} />
                <div>
                  {grouping.seenRecently.map((swimmer) => (
                    <SwimmerRow
                      key={swimmer.id}
                      swimmer={swimmer}
                      kind="seenRecently"
                      nowIso={nowIso}
                    />
                  ))}
                </div>
              </>
            )}
            {grouping.comingUp.length > 0 && (
              <>
                <div className="mt-5">
                  <SectionHeader label="COMING UP" count={grouping.comingUp.length} />
                </div>
                <div>
                  {grouping.comingUp.map((swimmer) => (
                    <SwimmerRow key={swimmer.id} swimmer={swimmer} kind="comingUp" nowIso={nowIso} />
                  ))}
                </div>
              </>
            )}
            {grouping.everyoneElse.length > 0 && (
              <>
                <div className="mt-5">
                  <SectionHeader label="EVERYONE ELSE" count={grouping.everyoneElse.length} />
                </div>
                <div>
                  {grouping.everyoneElse.slice(0, everyoneElseVisibleCount).map((swimmer) => (
                    <SwimmerRow
                      key={swimmer.id}
                      swimmer={swimmer}
                      kind="everyoneElse"
                      nowIso={nowIso}
                    />
                  ))}
                </div>
                {everyoneElseHidden > 0 && (
                  <div className="border-t border-border pt-3.5 text-center">
                    <button
                      type="button"
                      onClick={() => setEveryoneElseExpanded(true)}
                      className="text-sm font-extrabold text-accent"
                    >
                      Show {everyoneElseHidden} more
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {!grouping && filtered.length > 0 && (
          <div>
            {flatList.map((swimmer) => (
              <SwimmerRow key={swimmer.id} swimmer={swimmer} kind="flat" nowIso={nowIso} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
