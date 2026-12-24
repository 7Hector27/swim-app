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

  // Flatten into a single ordered list so `firstInBody` can mean
  // "first VISIBLE group" rather than "first element after a (possibly
  // absent) next-lesson card". The old logic kept a top margin on the
  // first group whenever a next-lesson card existed, which on desktop
  // pushed the right column ~30px below the left (groups and next-card
  // sit in separate grid columns, so no visual stacking is needed).
  const visibleGroups: Array<{ group: UpcomingGroup; countSuffix: string }> = [];
  if (groups.thisWeek) visibleGroups.push({ group: groups.thisWeek, countSuffix: "more lesson" });
  if (groups.nextWeek) visibleGroups.push({ group: groups.nextWeek, countSuffix: "lesson" });
  for (const month of groups.months) visibleGroups.push({ group: month, countSuffix: "lesson" });

  const upcomingBody = (
    <>
      {visibleGroups.map((entry, index) => (
        <GroupSection
          key={entry.group.key}
          group={entry.group}
          allLessons={lessons}
          countSuffix={entry.countSuffix}
          firstInBody={index === 0}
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
        <HelperLine />
      )}
    </>
  );

  const pastBody = (
    <>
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
    </>
  );

  // Desktop (>=1024px) swaps the centered single column for a 384px +
  // flexible two-column grid: the next-lesson card and the month
  // calendar sit in a sticky left rail; the groups fill the right
  // column. Below 1024px we keep the mobile layout exactly as it was —
  // mobile-only content is a single flex column where the calendar is
  // hidden. Each piece of content renders exactly once in the DOM so
  // getByText-style assertions don't double-match.
  return (
    <div className="flex flex-col flex-1 bg-background">
      <main id="main-content" className="flex-1">
        {/* Width swap is explicit: below 1024px we cap at 640px (the
           mobile/tablet single-column), at 1024px+ we open up to the
           dashboard's content width (1200px). Both values use
           Tailwind-generated arbitrary utilities — the custom
           `max-w-content` utility from globals.css is NOT variant-aware
           in Tailwind v4, which is why a `min-[1024px]:max-w-content`
           would silently fall back to the 640px wrapper. */}
        <div className="mx-auto w-full max-w-[640px] min-[1024px]:max-w-[1200px] px-page pt-6 pb-20 tablet:pt-10 tablet:pb-28 min-[1024px]:pt-11">
          <header className="min-[1024px]:flex min-[1024px]:items-end min-[1024px]:justify-between min-[1024px]:gap-6">
            <div>
              <h1 className="text-3xl tablet:text-4xl text-heading">Lessons</h1>
              <p className="mt-1 text-sm text-text-secondary min-[1024px]:mt-1.5 min-[1024px]:text-base">
                {lessons.length} upcoming
              </p>
            </div>
            <div className="mt-4 min-[1024px]:mt-0 min-[1024px]:w-[300px]">
              <TabsHeader tab={tab} setTab={setTab} disabled={Boolean(suspenseFallback)} />
            </div>
          </header>

          <div className="mt-5 min-[1024px]:mt-7 min-[1024px]:grid min-[1024px]:grid-cols-[384px_minmax(0,1fr)] min-[1024px]:gap-8 min-[1024px]:items-start">
            {/* Left rail — renders once. On mobile this div flows in
               document order above the body (NextLessonCard at top,
               calendar hidden). On desktop it becomes grid column 1 and
               sticks to top-6 while the right column scrolls. */}
            <aside className="min-[1024px]:sticky min-[1024px]:top-6 min-[1024px]:self-start min-[1024px]:min-w-0">
              {tab === "upcoming" && next && <NextLessonCard selection={next} />}
              <div
                className={`hidden min-[1024px]:block ${tab === "upcoming" && next ? "min-[1024px]:mt-4" : ""}`}
              >
                <MonthCalendarCard
                  lessons={lessons}
                  anchorId={next?.anchor.id ?? null}
                  todayStr={todayStr}
                />
              </div>
            </aside>

            {/* `min-w-0` lets this grid column shrink to the available
               track width instead of growing to its intrinsic content
               size. Without it, long address strings on lesson cards
               would force the right column to blow past its 1fr track
               and push the layout wider than the viewport. */}
            <div
              className={`min-[1024px]:min-w-0 ${tab === "upcoming" && next ? "mt-6 min-[1024px]:mt-0" : ""}`}
            >
              {tab === "upcoming" ? <div className="flex flex-col">{upcomingBody}</div> : pastBody}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function HelperLine() {
  // "Tap" on phone, "Select" on desktop. Separate spans with the same
  // text styling are the simplest honest way to vary copy by viewport
  // without JS or inline style.
  return (
    <p className="mt-6 text-center text-xs text-text-secondary min-[1024px]:text-sm">
      <span className="min-[1024px]:hidden">Tap any lesson to reschedule or cancel.</span>
      <span className="hidden min-[1024px]:inline">Select any lesson to reschedule or cancel.</span>
    </p>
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

function NextLessonCard({ selection }: { selection: NextLessonSelection }) {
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
  const detailHref = `/dashboard/lessons/${anchor.id}`;

  return (
    <section
      id="next-lesson"
      tabIndex={-1}
      aria-label="Next lesson"
      className="relative overflow-hidden rounded-[24px] text-white shadow-[0_14px_30px_rgba(18,23,53,.3)] bg-[radial-gradient(circle_at_100%_0%,rgba(26,68,232,.32),rgba(26,68,232,0)_55%),linear-gradient(160deg,#28326E_0%,#1A2150_50%,#121735_100%)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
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

        <ActionRow
          directionsHref={directionsHref}
          calendarHref={isPending ? null : `/api/lessons/${anchor.id}/calendar.ics`}
          rescheduleHref={`${detailHref}/reschedule`}
        />
      </div>
    </section>
  );
}

// Drops any action whose href is null (home pool hides Directions,
// pending lessons hide Calendar) so the remaining tiles fill the row
// edge to edge instead of leaving a visible empty slot.
function ActionRow({
  directionsHref,
  calendarHref,
  rescheduleHref,
}: {
  directionsHref: string | null;
  calendarHref: string | null;
  rescheduleHref: string;
}) {
  const actions: ActionTileProps[] = [];
  if (directionsHref) {
    actions.push({ href: directionsHref, external: true, label: "Directions", icon: <CompassIcon /> });
  }
  if (calendarHref) {
    actions.push({ href: calendarHref, label: "Calendar", icon: <CalendarIcon /> });
  }
  actions.push({ href: rescheduleHref, label: "Reschedule", icon: <RescheduleIcon /> });

  // grid-cols-1/2/3 so the remaining tiles stretch to fill when
  // Directions or Calendar is omitted.
  const colsClass =
    actions.length === 1 ? "grid-cols-1" : actions.length === 2 ? "grid-cols-2" : "grid-cols-3";
  return (
    <div className={`mt-4 grid ${colsClass} gap-2`}>
      {actions.map((action) => (
        <ActionTile key={action.label} {...action} />
      ))}
    </div>
  );
}

interface ActionTileProps {
  href: string;
  label: string;
  icon: React.ReactNode;
  external?: boolean;
}

function ActionTile({ href, label, icon, external }: ActionTileProps) {
  // Mobile: 60px tall, icon above label (matches the phone mock).
  // Desktop (>=1024px): 48px tall, icon beside label (matches the
  // desktop mock's "Add to calendar" / "Reschedule" row).
  const commonClass =
    "flex h-[60px] flex-col items-center justify-center gap-1 rounded-[14px] bg-white/10 text-white text-[13px] font-semibold transition-colors duration-150 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 min-[1024px]:h-[48px] min-[1024px]:flex-row min-[1024px]:gap-2 min-[1024px]:text-sm";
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

// ── Group heading + card list ─────────────────────────────────────────────────

function GroupSection({
  group,
  allLessons,
  countSuffix,
  firstInBody,
}: {
  group: UpcomingGroup;
  allLessons: readonly UpcomingLesson[];
  countSuffix: string;
  firstInBody: boolean;
}) {
  // "1 more lesson" (This week) or "4 lessons" (month). Plural suffix
  // handled by appending an "s" when count != 1.
  const count = group.lessons.length;
  const noun = count === 1 ? countSuffix : `${countSuffix}s`;

  return (
    <section
      id={`group-${group.key}`}
      data-group-key={group.key}
      className={firstInBody ? "mt-0" : "mt-6 min-[1024px]:mt-8"}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="whitespace-nowrap text-[21px] text-heading font-heading font-bold min-[1024px]:text-[24px]">
          {group.label}
        </h2>
        <span className="whitespace-nowrap text-[13px] text-text-secondary min-[1024px]:text-sm">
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
    </section>
  );
}

// ── Month calendar card (desktop only) ────────────────────────────────────────
// Renders the month containing the anchor lesson (or today when there's no
// anchor), Sunday-first, with a day state for next / lesson / today / past.
// Pending lessons count as lesson days. Clicking a lesson day scrolls that
// lesson's card into view and focuses it; clicking the anchor day scrolls to
// the next-lesson card. The "N more lesson(s) in <month>" link below the
// legend points at the first later month that has lessons.

function MonthCalendarCard({
  lessons,
  anchorId,
  todayStr,
}: {
  lessons: readonly UpcomingLesson[];
  anchorId: string | null;
  todayStr: string;
}) {
  const anchor = anchorId ? lessons.find((lesson) => lesson.id === anchorId) ?? null : null;
  const anchorDate = anchor ? lessonDateLA(anchor.startsAt) : todayStr;
  const anchorMonthKey = anchorDate.slice(0, 7);
  const [viewedMonth, setViewedMonth] = useState(anchorMonthKey);

  const lessonDatesInMonth = new Map<string, UpcomingLesson[]>();
  for (const lesson of lessons) {
    const date = lessonDateLA(lesson.startsAt);
    if (date.slice(0, 7) !== viewedMonth) continue;
    const bucket = lessonDatesInMonth.get(date) ?? [];
    bucket.push(lesson);
    lessonDatesInMonth.set(date, bucket);
  }

  const [viewedYear, viewedMonthNumber] = viewedMonth.split("-").map(Number) as [number, number];
  const firstOfMonth = new Date(Date.UTC(viewedYear, viewedMonthNumber - 1, 1));
  const daysInMonth = new Date(Date.UTC(viewedYear, viewedMonthNumber, 0)).getUTCDate();
  const firstWeekday = firstOfMonth.getUTCDay(); // 0 = Sun
  const monthLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(firstOfMonth);

  const days: Array<{ date: string; day: number } | null> = [];
  for (let index = 0; index < firstWeekday; index += 1) days.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${String(viewedYear).padStart(4, "0")}-${String(viewedMonthNumber).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    days.push({ date, day });
  }
  while (days.length % 7 !== 0) days.push(null);

  const laterMonthWithLessons = findLaterMonthWithLessons(lessons, viewedMonth);

  function goPrev() {
    setViewedMonth(shiftMonth(viewedMonth, -1));
  }
  function goNext() {
    setViewedMonth(shiftMonth(viewedMonth, 1));
  }

  return (
    <section
      aria-label="Lessons calendar"
      className="rounded-[20px] border border-border p-5"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-[20px] font-heading font-bold text-heading">{monthLabel}</h2>
        <div className="flex gap-1.5">
          <button
            type="button"
            aria-label="Previous month"
            onClick={goPrev}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-border text-text-secondary transition-colors duration-150 hover:bg-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <ChevronIcon direction="left" />
          </button>
          <button
            type="button"
            aria-label="Next month"
            onClick={goNext}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-border text-heading transition-colors duration-150 hover:bg-surface-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <ChevronIcon direction="right" />
          </button>
        </div>
      </div>

      <div className="mt-3.5 grid grid-cols-7 gap-1">
        {["S", "M", "T", "W", "T", "F", "S"].map((letter, index) => (
          <span
            key={index}
            className="text-center text-[11.5px] font-bold tracking-[.06em] text-text-secondary"
          >
            {letter}
          </span>
        ))}
      </div>

      <div className="mt-1.5 grid grid-cols-7 gap-y-1">
        {days.map((cell, index) =>
          cell === null ? (
            <span key={`pad-${index}`} />
          ) : (
            <CalendarDay
              key={cell.date}
              date={cell.date}
              day={cell.day}
              todayStr={todayStr}
              anchorDate={anchor ? anchorDate : null}
              lessonsOnDay={lessonDatesInMonth.get(cell.date) ?? []}
              isAnchorMonth={viewedMonth === anchorMonthKey}
            />
          ),
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-[18px] gap-y-2 border-t border-border pt-3.5 text-[13px] text-text-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-heading" />
          Next lesson
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-surface-soft ring-1 ring-inset ring-border" />
          Lesson
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full ring-[1.5px] ring-inset ring-text-secondary" />
          Today
        </span>
      </div>

      {laterMonthWithLessons && (
        <a
          href={`#group-${laterMonthWithLessons.monthKey}`}
          className="mt-3 inline-block text-sm font-bold text-accent hover:opacity-80"
        >
          {laterMonthWithLessons.count} more lesson
          {laterMonthWithLessons.count === 1 ? "" : "s"} in {laterMonthWithLessons.label} →
        </a>
      )}
    </section>
  );
}

function CalendarDay({
  date,
  day,
  todayStr,
  anchorDate,
  lessonsOnDay,
  isAnchorMonth,
}: {
  date: string;
  day: number;
  todayStr: string;
  anchorDate: string | null;
  lessonsOnDay: readonly UpcomingLesson[];
  isAnchorMonth: boolean;
}) {
  const isToday = date === todayStr;
  const isAnchor = isAnchorMonth && anchorDate !== null && date === anchorDate;
  const isPast = date < todayStr;
  const hasLesson = lessonsOnDay.length > 0 && !isAnchor;

  const ariaLabelDate = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date(`${date}T12:00:00Z`));

  // Priority: anchor (solid navy) > lesson (light blue) > today (ring) > past (greyed)
  // > default. Keeps the hierarchy the mock shows even when a lesson day is
  // today or in the past.
  const base =
    "mx-auto flex h-[38px] w-[38px] items-center justify-center rounded-full text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring";

  function handleClick() {
    if (isAnchor) {
      scrollToElement("next-lesson");
      return;
    }
    const firstLesson = lessonsOnDay[0];
    if (firstLesson) scrollToElement(`lesson-${firstLesson.id}`);
  }

  if (isAnchor) {
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-label={`${ariaLabelDate}, next lesson`}
        className={`${base} bg-heading font-bold text-background hover:opacity-90`}
      >
        {day}
      </button>
    );
  }

  if (hasLesson) {
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-label={`${ariaLabelDate}, lesson`}
        className={`${base} bg-surface-soft font-bold text-accent hover:opacity-90`}
      >
        {day}
      </button>
    );
  }

  if (isToday) {
    return (
      <span
        aria-label={`Today, ${ariaLabelDate}`}
        className={`${base} font-semibold text-heading ring-[1.5px] ring-inset ring-text-secondary`}
      >
        {day}
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${base} ${isPast ? "text-text-secondary/50" : "text-text-secondary"}`}
    >
      {day}
    </span>
  );
}

function ChevronIcon({ direction }: { direction: "left" | "right" }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {direction === "left" ? <path d="M15 6l-6 6 6 6" /> : <path d="M9 6l6 6-6 6" />}
    </svg>
  );
}

function shiftMonth(monthKey: string, delta: number): string {
  const [year, month] = monthKey.split("-").map(Number) as [number, number];
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  const nextYear = date.getUTCFullYear();
  const nextMonth = date.getUTCMonth() + 1;
  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}`;
}

function findLaterMonthWithLessons(
  lessons: readonly UpcomingLesson[],
  currentMonth: string,
): { monthKey: string; label: string; count: number } | null {
  const bucket = new Map<string, number>();
  for (const lesson of lessons) {
    const monthKey = lessonDateLA(lesson.startsAt).slice(0, 7);
    if (monthKey <= currentMonth) continue;
    bucket.set(monthKey, (bucket.get(monthKey) ?? 0) + 1);
  }
  if (bucket.size === 0) return null;
  const sorted = Array.from(bucket.keys()).sort();
  const first = sorted[0];
  if (!first) return null;
  const [year, month] = first.split("-").map(Number) as [number, number];
  const label = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long" }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
  return { monthKey: first, label, count: bucket.get(first) ?? 0 };
}

function scrollToElement(id: string): void {
  const element = document.getElementById(id);
  if (!element) return;
  element.scrollIntoView({ behavior: "smooth", block: "center" });
  // Give keyboard focus to the target lesson/next card so the viewport
  // move also establishes a clear focus landing for screen readers and
  // keyboard users.
  if (element instanceof HTMLElement) element.focus({ preventScroll: true });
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
      id={`lesson-${lesson.id}`}
      href={detailHref}
      aria-label={`Open lesson on ${tileLabel}`}
      className="flex items-center gap-3.5 rounded-[18px] border border-border p-3.5 transition-colors duration-150 hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background min-[1024px]:gap-[18px] min-[1024px]:px-5 min-[1024px]:py-4"
    >
      <div
        role="img"
        aria-label={tileLabel}
        className="flex-none self-start flex h-[60px] w-14 flex-col items-center justify-center rounded-[14px] bg-surface-soft min-[1024px]:self-center"
      >
        <span className="text-[11px] font-bold tracking-[.1em] text-accent">{weekdayShort}</span>
        <span className="text-[24px] font-heading font-bold leading-[1.05] text-heading">
          {dayNumber}
        </span>
      </div>

      <div className="min-w-0 flex-1">
        {/* Time line stays on one row at every width. `whitespace-nowrap`
           on each half keeps the time range intact and prevents the " ·"
           duration separator from orphaning onto its own line. If the
           card is narrower than the combined time + duration, the two
           halves wrap at the single intermediate space between them —
           never inside either half. */}
        <div className="text-[17px] font-bold text-heading">
          <span className="whitespace-nowrap">{timeRange}</span>{" "}
          <span className="whitespace-nowrap font-medium text-text-secondary">
            · {lesson.durationMinutes} min
          </span>
        </div>
        {/* Layout switches at 1024px: mobile stacks swimmer / pool / address
           indented under the pin; desktop puts all three on one row so
           the pool name is readable in full and the address trails with
           "· …" right after it. The pool / address pair lives in a
           single inner wrapper so the "·" sits adjacent to the pool
           name (no 18px flex gap in front of the dot). Single DOM copy
           of every string, for accessibility and getByText tests. */}
        <div className="mt-1 flex flex-col gap-0.5 text-sm min-[1024px]:mt-1.5 min-[1024px]:flex-row min-[1024px]:flex-wrap min-[1024px]:items-center min-[1024px]:gap-x-[18px] min-[1024px]:gap-y-1">
          {swimmerNames && (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-semibold text-text">
              <PersonIcon small />
              {swimmerNames}
            </span>
          )}
          <span className="inline-flex min-w-0 items-start gap-1.5 text-[13.5px] text-text-secondary min-[1024px]:items-center min-[1024px]:text-sm">
            <PinIcon small className="min-[1024px]:mt-px" />
            {/* Inner wrapper is a block container. On mobile the two
               children have `max-[1023px]:block` so pool and address
               stack naturally (address indents under the pool via the
               pin's own 20px footprint). On desktop the children are
               inline, so pool + " · " + address flow as one sentence;
               if the parent wraps, the browser breaks at the space
               before " · " and the address drops to the next line. */}
            <span className="min-w-0 flex-1">
              <span className="text-text max-[1023px]:block max-[1023px]:truncate min-[1024px]:whitespace-nowrap">
                {lesson.locationName}
              </span>
              {streetLine && (
                <>
                  <span aria-hidden="true" className="hidden min-[1024px]:inline">
                    {" · "}
                  </span>
                  <span className="text-text-secondary max-[1023px]:block max-[1023px]:text-[12.5px]">
                    {streetLine}
                  </span>
                </>
              )}
            </span>
          </span>
        </div>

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
