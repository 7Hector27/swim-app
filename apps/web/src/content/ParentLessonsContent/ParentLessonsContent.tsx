"use client";

import { Suspense, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import type { UpcomingLesson } from "@swim-app/shared";

import { loadMorePastLessons, loadMoreUpcomingLessons } from "./actions";
import { groupUpcoming, lessonDateLA, todayMondayLA, type UpcomingGroup } from "./weekGroups";
import { pickNextLesson, lessonEndsAt, dayTagFor, type NextLessonSelection } from "./nextLesson";
import { recurringLabel } from "./recurrence";
import { PAGE_SIZE } from "./constants";

interface Props {
  initialLessons: UpcomingLesson[];
  initialHasMore: boolean;
  initialPast: UpcomingLesson[];
  initialPastCursor: string | null;
  nowIso: string;
}

type Tab = "upcoming" | "past";

export default function ParentLessonsContent(props: Props) {
  // Suspense boundary is required because useSearchParams opts the
  // component into client-side rendering under Next 15 — rendering a
  // Suspense fallback keeps the server render HTML intact instead of
  // bailing out of SSG.
  return (
    <Suspense fallback={<LessonsShell {...props} tab="upcoming" setTab={() => {}} suspenseFallback />}>
      <LessonsContent {...props} />
    </Suspense>
  );
}

function LessonsContent({
  initialLessons,
  initialHasMore,
  initialPast,
  initialPastCursor,
  nowIso,
}: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tab: Tab = searchParams.get("tab") === "past" ? "past" : "upcoming";
  const setTab = (next: Tab) => {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "upcoming") params.delete("tab");
    else params.set("tab", "past");
    const query = params.toString();
    router.replace(query.length > 0 ? `/dashboard/lessons?${query}` : "/dashboard/lessons", {
      scroll: false,
    });
  };

  return (
    <LessonsShell
      initialLessons={initialLessons}
      initialHasMore={initialHasMore}
      initialPast={initialPast}
      initialPastCursor={initialPastCursor}
      nowIso={nowIso}
      tab={tab}
      setTab={setTab}
    />
  );
}

interface ShellProps extends Props {
  tab: Tab;
  setTab: (tab: Tab) => void;
  suspenseFallback?: boolean;
}

function LessonsShell({
  initialLessons,
  initialHasMore,
  initialPast,
  initialPastCursor,
  nowIso,
  tab,
  setTab,
  suspenseFallback,
}: ShellProps) {
  const [lessons, setLessons] = useState(initialLessons);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [offset, setOffset] = useState(PAGE_SIZE);
  const [loadError, setLoadError] = useState(false);
  const [isPending, startTransition] = useTransition();

  const [past, setPast] = useState<UpcomingLesson[]>(initialPast);
  const [pastCursor, setPastCursor] = useState<string | null>(initialPastCursor);
  const [pastError, setPastError] = useState(false);
  const [isLoadingPast, startPastTransition] = useTransition();

  const [todayMonday] = useState(() => todayMondayLA());
  const todayStr = useMemo(() => lessonDateLA(nowIso), [nowIso]);

  function handleShowMore() {
    setLoadError(false);
    startTransition(async () => {
      const result = await loadMoreUpcomingLessons(offset);
      if (result === null) {
        setLoadError(true);
        return;
      }
      const gotMore = result.length > PAGE_SIZE;
      const newLessons = gotMore ? result.slice(0, PAGE_SIZE) : result;
      setLessons((prev) => [...prev, ...newLessons]);
      setHasMore(gotMore);
      setOffset((prev) => prev + PAGE_SIZE);
    });
  }

  function handleLoadMorePast() {
    if (!pastCursor) return;
    setPastError(false);
    const cursor = pastCursor;
    startPastTransition(async () => {
      const result = await loadMorePastLessons(cursor);
      if (result === null) {
        setPastError(true);
        return;
      }
      setPast((prev) => [...prev, ...result.items]);
      setPastCursor(result.nextCursor);
    });
  }

  const next = pickNextLesson(lessons, nowIso, todayStr);
  const excludedIds = new Set<string>(next ? next.chain.map((lesson) => lesson.id) : []);
  const bodyLessons = lessons.filter((lesson) => !excludedIds.has(lesson.id));
  const groups = groupUpcoming(bodyLessons, todayMonday);

  return (
    <div className="flex flex-col flex-1 bg-background">
      <main id="main-content" className="flex-1">
        <div className="mx-auto w-full max-w-[640px] px-page pt-6 pb-20 tablet:pt-10 tablet:pb-28">
          <header>
            <h1 className="text-3xl tablet:text-4xl text-heading">Lessons</h1>
            <p className="mt-1 text-sm text-text-secondary">
              {lessons.length} upcoming
            </p>
          </header>

          <TabsHeader tab={tab} setTab={setTab} disabled={Boolean(suspenseFallback)} />

          {tab === "upcoming" ? (
            <div className="mt-5 flex flex-col">
              {next && <NextLessonCard selection={next} todayStr={todayStr} />}

              {groups.thisWeek && (
                <GroupSection
                  group={groups.thisWeek}
                  allLessons={lessons}
                  todayStr={todayStr}
                  countSuffix="more lesson"
                  firstInBody={!next}
                />
              )}
              {groups.nextWeek && (
                <GroupSection
                  group={groups.nextWeek}
                  allLessons={lessons}
                  todayStr={todayStr}
                  countSuffix="lesson"
                  firstInBody={!next && !groups.thisWeek}
                />
              )}
              {groups.months.map((group, index) => (
                <GroupSection
                  key={group.key}
                  group={group}
                  allLessons={lessons}
                  todayStr={todayStr}
                  countSuffix="lesson"
                  firstInBody={!next && !groups.thisWeek && !groups.nextWeek && index === 0}
                />
              ))}

              {loadError ? (
                <p className="mt-6 text-sm text-danger">
                  Failed to load more lessons.{" "}
                  <button
                    type="button"
                    onClick={handleShowMore}
                    className="font-semibold underline hover:opacity-80"
                  >
                    Try again
                  </button>
                </p>
              ) : hasMore ? (
                <div className="mt-6">
                  <button
                    type="button"
                    onClick={handleShowMore}
                    disabled={isPending}
                    className="inline-flex items-center justify-center rounded-button border-2 border-button-outline text-button-outline font-bold text-sm px-5 h-11 transition-colors duration-150 hover:opacity-80 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isPending ? "Loading…" : "Show more"}
                  </button>
                </div>
              ) : null}

              {lessons.length === 0 ? (
                <p className="mt-6 text-sm text-text-secondary">No upcoming lessons booked.</p>
              ) : (
                <p className="mt-6 text-center text-xs text-text-secondary">
                  Tap any lesson to reschedule or cancel.
                </p>
              )}
            </div>
          ) : (
            <div className="mt-5">
              {past.length === 0 ? (
                <p className="text-sm text-text-secondary">No past lessons yet.</p>
              ) : (
                <ul className="flex flex-col gap-2.5">
                  {past.map((lesson) => (
                    <li key={lesson.id}>
                      <LessonCard lesson={lesson} allLessons={lessons} />
                    </li>
                  ))}
                </ul>
              )}

              {pastError ? (
                <p className="mt-6 text-sm text-danger">
                  Failed to load more lessons.{" "}
                  <button
                    type="button"
                    onClick={handleLoadMorePast}
                    className="font-semibold underline hover:opacity-80"
                  >
                    Try again
                  </button>
                </p>
              ) : pastCursor !== null ? (
                <div className="mt-6">
                  <button
                    type="button"
                    onClick={handleLoadMorePast}
                    disabled={isLoadingPast}
                    className="inline-flex items-center justify-center rounded-button border-2 border-button-outline text-button-outline font-bold text-sm px-5 h-11 transition-colors duration-150 hover:opacity-80 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isLoadingPast ? "Loading…" : "Load more"}
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

// ── Tabs ──────────────────────────────────────────────────────────────────────

function TabsHeader({
  tab,
  setTab,
  disabled,
}: {
  tab: Tab;
  setTab: (tab: Tab) => void;
  disabled: boolean;
}) {
  function handleKey(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      setTab(tab === "upcoming" ? "past" : "upcoming");
    }
  }
  return (
    <div
      role="tablist"
      aria-label="Lesson timeline"
      className="mt-4 flex rounded-[14px] bg-surface-soft p-1"
    >
      <TabButton
        selected={tab === "upcoming"}
        onClick={() => setTab("upcoming")}
        onKeyDown={handleKey}
        disabled={disabled}
      >
        Upcoming
      </TabButton>
      <TabButton
        selected={tab === "past"}
        onClick={() => setTab("past")}
        onKeyDown={handleKey}
        disabled={disabled}
      >
        Past
      </TabButton>
    </div>
  );
}

function TabButton({
  selected,
  onClick,
  onKeyDown,
  disabled,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void;
  disabled: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      tabIndex={selected ? 0 : -1}
      disabled={disabled}
      onClick={onClick}
      onKeyDown={onKeyDown}
      className={[
        "flex-1 h-10 inline-flex items-center justify-center rounded-[11px] text-sm transition-colors duration-150",
        selected
          ? "bg-background text-heading font-bold shadow-[0_1px_3px_rgba(18,23,53,.12)]"
          : "text-text-secondary font-semibold hover:text-heading",
      ].join(" ")}
    >
      {children}
    </button>
  );
}

// ── Next lesson card ──────────────────────────────────────────────────────────

function NextLessonCard({
  selection,
  todayStr,
}: {
  selection: NextLessonSelection;
  todayStr: string;
}) {
  const { anchor, chain, endsAt, dayTag } = selection;
  const startsAt = new Date(anchor.startsAt);
  const timeRange = `${formatTime(startsAt)} to ${formatTime(endsAt)}`;
  const swimmerNames = anchor.swimmers.map((swimmer) => swimmer.firstName).join(", ");
  const directionsHref = buildDirectionsHref(anchor);
  const streetLine = buildStreetLine(anchor);
  const isPending = anchor.status === "pending";
  const statusLabel = isPending ? "Waiting for Jason" : "Confirmed";
  const backToBackSuffix =
    chain.length > 1 ? `${chain.length} lessons back to back · ` : "";
  // Keep todayStr out of the rendered output but still part of the prop
  // contract so the parent passes a stable "today" through here (the
  // dayTag was already derived upstream).
  void todayStr;

  const detailHref = `/dashboard/lessons/${anchor.id}`;

  return (
    <section
      aria-label="Next lesson"
      className="relative overflow-hidden rounded-[24px] text-white shadow-[0_14px_30px_rgba(18,23,53,.3)] bg-[radial-gradient(circle_at_100%_0%,rgba(26,68,232,.32),rgba(26,68,232,0)_55%),linear-gradient(160deg,#28326E_0%,#1A2150_50%,#121735_100%)]"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-6 top-5 h-[18px] w-[18px] rounded-full border-2 border-white/20"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-[54px] top-[52px] h-[10px] w-[10px] rounded-full border-2 border-white/15"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-5 top-[70px] h-[7px] w-[7px] rounded-full border-2 border-white/15"
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 390 60"
        preserveAspectRatio="none"
        className="pointer-events-none absolute left-0 bottom-0 h-[60px] w-full"
      >
        <path
          d="M0 30 Q 49 10 98 30 T 195 30 T 293 30 T 390 30 L390 60 L0 60 Z"
          fill="rgba(255,255,255,.045)"
        />
      </svg>

      <div className="relative p-5 pt-5 pb-[18px]">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center h-[26px] px-2.5 rounded-full bg-white/20 text-[12px] font-bold tracking-[.08em]">
            NEXT LESSON
          </span>
          <span className="inline-flex items-center h-[26px] px-2.5 rounded-full bg-[#DCE3FF] text-[#121735] text-[12px] font-bold">
            {dayTag}
          </span>
        </div>

        <div className="mt-3.5 text-[32px] font-bold leading-[1.05] font-heading">
          {formatDateHeading(startsAt)}
        </div>
        <div className="mt-1.5 text-[19px] font-bold">{timeRange}</div>
        <div className="mt-1 flex items-center gap-1.5 text-sm text-[#DDE8FF]">
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke={isPending ? "currentColor" : "#9BF0C4"}
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {isPending ? (
              <circle cx="12" cy="12" r="9" />
            ) : (
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            )}
          </svg>
          <span>
            {backToBackSuffix}
            {statusLabel}
          </span>
        </div>

        {swimmerNames && (
          <div className="mt-3.5 flex items-center gap-2 text-sm font-semibold text-[#EAF1FF]">
            <PersonIcon />
            {swimmerNames}
          </div>
        )}

        {streetLine && (
          <div className="mt-2 flex items-start gap-2 text-sm leading-snug text-[#EAF1FF]">
            <PinIcon className="mt-0.5" />
            <span>
              {anchor.locationName}
              <br />
              <span className="text-[#B9C6EE]">{streetLine}</span>
            </span>
          </div>
        )}

        <div className="mt-4 grid grid-cols-3 gap-2">
          {directionsHref ? (
            <ActionTile href={directionsHref} external label="Directions" icon={<CompassIcon />} />
          ) : (
            <ActionTilePlaceholder />
          )}
          {!isPending && (
            <ActionTile
              href={`/api/lessons/${anchor.id}/calendar.ics`}
              label="Calendar"
              icon={<CalendarIcon />}
            />
          )}
          {isPending && <ActionTilePlaceholder />}
          <ActionTile
            href={`${detailHref}/reschedule`}
            label="Reschedule"
            icon={<RescheduleIcon />}
          />
        </div>
      </div>
    </section>
  );
}

function ActionTile({
  href,
  label,
  icon,
  external,
}: {
  href: string;
  label: string;
  icon: React.ReactNode;
  external?: boolean;
}) {
  const commonClass =
    "flex h-[60px] flex-col items-center justify-center gap-1 rounded-[14px] bg-white/10 text-white text-[13px] font-semibold transition-colors duration-150 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60";
  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={commonClass}>
        {icon}
        {label}
      </a>
    );
  }
  return (
    <Link href={href} className={commonClass}>
      {icon}
      {label}
    </Link>
  );
}

function ActionTilePlaceholder() {
  return <div aria-hidden="true" className="h-[60px] rounded-[14px] bg-white/5" />;
}

// ── Group heading + card list ─────────────────────────────────────────────────

function GroupSection({
  group,
  allLessons,
  todayStr,
  countSuffix,
  firstInBody,
}: {
  group: UpcomingGroup;
  allLessons: readonly UpcomingLesson[];
  todayStr: string;
  countSuffix: string;
  firstInBody: boolean;
}) {
  // "1 more lesson" (This week) or "4 lessons" (month). Plural suffix
  // handled by appending an "s" when count != 1.
  const count = group.lessons.length;
  const noun = count === 1 ? countSuffix : `${countSuffix}s`;
  void todayStr;

  return (
    <div className={firstInBody ? "mt-0" : "mt-6"}>
      <div className="flex items-baseline justify-between">
        <h2 className="text-[21px] text-heading font-heading font-bold">{group.label}</h2>
        <span className="text-[13px] text-text-secondary">
          {count} {noun}
        </span>
      </div>
      <ul className="mt-2.5 flex flex-col gap-2.5">
        {group.lessons.map((lesson) => (
          <li key={lesson.id}>
            <LessonCard lesson={lesson} allLessons={allLessons} />
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── Lesson card ───────────────────────────────────────────────────────────────

function LessonCard({
  lesson,
  allLessons,
}: {
  lesson: UpcomingLesson;
  allLessons: readonly UpcomingLesson[];
}) {
  const startsAt = new Date(lesson.startsAt);
  const endsAt = lessonEndsAt(lesson);
  const weekdayShort = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
  }).format(startsAt).toUpperCase();
  const dayNumber = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    day: "numeric",
  }).format(startsAt);
  const timeRange = `${formatTime(startsAt)} to ${formatTime(endsAt)}`;
  const swimmerNames = lesson.swimmers.map((swimmer) => swimmer.firstName).join(", ");
  const streetLine = buildStreetLine(lesson);
  const isPending = lesson.status === "pending";
  const recurring = recurringLabel(lesson, allLessons);
  const detailHref = `/dashboard/lessons/${lesson.id}`;
  const tileLabel = formatDateAriaLabel(startsAt);

  return (
    <Link
      href={detailHref}
      aria-label={`Open lesson on ${tileLabel}`}
      className="flex items-center gap-3.5 rounded-[18px] border border-border p-3.5 transition-colors duration-150 hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      <div
        role="img"
        aria-label={tileLabel}
        className="flex-none self-start flex h-[60px] w-14 flex-col items-center justify-center rounded-[14px] bg-surface-soft"
      >
        <span className="text-[11px] font-bold tracking-[.1em] text-accent">{weekdayShort}</span>
        <span className="text-[24px] font-heading font-bold leading-[1.05] text-heading">
          {dayNumber}
        </span>
      </div>

      <div className="min-w-0 flex-1">
        <div className="text-[17px] font-bold text-heading">
          {timeRange}{" "}
          <span className="font-medium text-text-secondary">· {lesson.durationMinutes} min</span>
        </div>
        {swimmerNames && (
          <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-text">
            <PersonIcon small />
            {swimmerNames}
          </div>
        )}
        <div className="mt-0.5 flex items-center gap-1.5 text-[13.5px] text-text-secondary min-w-0">
          <PinIcon small />
          <span className="truncate">{lesson.locationName}</span>
        </div>
        {streetLine && (
          <div className="mt-px pl-[20px] text-[12.5px] text-text-secondary">{streetLine}</div>
        )}

        {(isPending || recurring) && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {isPending && (
              <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full bg-surface-soft text-text-secondary border border-border text-[12px] font-bold">
                <span className="h-[7px] w-[7px] rounded-full bg-accent" />
                Waiting for Jason
              </span>
            )}
            {recurring && (
              <span className="inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full bg-surface-soft text-accent text-[12px] font-semibold">
                <RepeatIcon />
                {recurring}
              </span>
            )}
          </div>
        )}
      </div>

      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="flex-none text-text-secondary"
      >
        <path d="M9 6l6 6-6 6" />
      </svg>
    </Link>
  );
}

// ── Icons ─────────────────────────────────────────────────────────────────────

function PersonIcon({ small }: { small?: boolean }) {
  const size = small ? 14 : 16;
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={small ? 2.2 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="flex-none"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </svg>
  );
}

function PinIcon({ small, className }: { small?: boolean; className?: string }) {
  const size = small ? 14 : 16;
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={small ? 2.2 : 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`flex-none ${className ?? ""}`}
    >
      <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </svg>
  );
}

function CompassIcon() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 11l18-8-8 18-2-8-8-2z" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" />
    </svg>
  );
}

function RescheduleIcon() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 11a8 8 0 1 0-2.3 5.7" />
      <path d="M20 4v7h-7" />
    </svg>
  );
}

function RepeatIcon() {
  return (
    <svg
      aria-hidden="true"
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M17 2l4 4-4 4" />
      <path d="M3 11V9a3 3 0 0 1 3-3h15" />
      <path d="M7 22l-4-4 4-4" />
      <path d="M21 13v2a3 3 0 0 1-3 3H3" />
    </svg>
  );
}

// ── Formatters ────────────────────────────────────────────────────────────────

function formatTime(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

function formatDateHeading(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(date);
}

function formatDateAriaLabel(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(date);
}

function buildStreetLine(lesson: UpcomingLesson): string | null {
  // Stub home pools (docs/plans/pool-delete.md) ship empty strings
  // rather than null, so check both to keep ", , CA " off the row.
  const hasAddress =
    lesson.locationAddress != null &&
    lesson.locationAddress !== "" &&
    lesson.locationCity != null &&
    lesson.locationCity !== "";
  if (!hasAddress) return null;
  return `${lesson.locationAddress}, ${lesson.locationCity}${
    lesson.locationState != null ? `, ${lesson.locationState}` : ""
  }${lesson.locationZip != null ? ` ${lesson.locationZip}` : ""}`;
}

function buildDirectionsHref(lesson: UpcomingLesson): string | null {
  const streetLine = buildStreetLine(lesson);
  // Home pools send families to their own driveway. Hide Directions.
  if (!streetLine || lesson.isHomePool === true) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(streetLine)}`;
}

// Re-exported for the dayTagFor consumer that lives elsewhere; this
// avoids an unused-import error on the barrel file.
export { dayTagFor };
