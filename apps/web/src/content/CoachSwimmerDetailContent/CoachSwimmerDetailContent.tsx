"use client";

import { createContext, useActionState, useContext, useMemo, useRef, useState } from "react";
import {
  type ClaimLinkInfo,
  type CoachSwimmerDetail,
  type EvaluationDraft,
  type GetEvaluationsItem,
  type League,
  type CategoriesResponse,
  type SwimmerSkillsResponse,
  type TimelineResponse,
  type MeetSwimResponse,
  type PersonalBest,
  type MeetResponse,
  type TimesViewResponse,
  SCREEN_NAMES,
} from "@swim-app/shared";

import AddNoteForm from "@/components/AddNoteForm";
import ConfirmDialog from "@/components/ConfirmDialog";
import EvaluationsList from "@/components/EvaluationsList";
import InlineError from "@/components/InlineError";
import TimeInput from "@/components/TimeInput";
import { formatSwimTime, parseSwimTime } from "@swim-app/shared";
import AddSwimForm from "./AddSwimForm";
import HidePublicButton from "./HidePublicButton";
import NotLinkedCard from "./NotLinkedCard";
import SwimmerTimeline from "./SwimmerTimeline";
import { editSwimForSwimmer, deleteSwimForSwimmer } from "./actions";
import type { EditSwimState, DeleteSwimState } from "./actions";

// Narrow ok/not-ok discriminator for a secondary fetch. The `reason` field
// from the shared LoadResult is dropped at this prop boundary — the UI only
// needs to know whether the fetch failed, not why.
export type SectionResult<T> = { ok: true; data: T } | { ok: false };

// Per-section failure flags for the secondary fetches on this page. When a
// flag is true the corresponding section renders an inline error (with a
// retry) instead of its normal empty / data render — so a 500 never looks
// like "nothing here yet."
export interface CoachSwimmerSectionFailures {
  // The skills fetch feeds coachingPriorities, which drives the Current
  // focus tile — a failure there matters even though the levels tab is gone.
  skills?: boolean;
  categories?: boolean;
  timeline?: boolean;
  swims?: boolean;
  meets?: boolean;
  drafts?: boolean;
  timesView?: boolean;
}

interface CoachSwimmerDetailContentProps {
  swimmer: CoachSwimmerDetail;
  coachingPriorities: SwimmerSkillsResponse["coachingPriorities"];
  categories: CategoriesResponse;
  timelineItems: TimelineResponse;
  swims: MeetSwimResponse[];
  personalBests: PersonalBest[];
  meets: MeetResponse[];
  // Pre-composed Times tab payload (ADR 035 / mock 2). Null when the
  // server fetch failed — TimesPane then renders an inline retry.
  // Optional so pre-existing tests that pre-date the Times tab rewrite
  // still render without threading the new fetch through every fixture.
  timesView?: TimesViewResponse | null;
  drafts: EvaluationDraft[];
  // Top 5 past evaluations for the Evaluations section (ADR 032). Driven by
  // GET /coach/swimmers/:id/evaluations. Distinguishes a failed fetch (shows
  // an inline error with retry) from an empty list ("No evaluations yet.").
  // Optional so existing unit tests that pre-date this section keep rendering
  // with an empty state.
  evaluationsResult?: SectionResult<GetEvaluationsItem[]>;
  sectionFailures?: CoachSwimmerSectionFailures;
  // Current family balance in cents, soft-fetched on the server page.
  // Null when the fetch fails — the snippet renders a muted "—" and the
  // Low badge stays off so a transient fetch error doesn't look like
  // "running low."
  familyBalanceCents?: number | null;
  // Current live claim link for an unlinked swimmer (ADR 038 Phase 3).
  // Null when none exists, or when the swimmer is linked. The NotLinkedCard
  // ignores this unless householdId is null.
  initialClaimLink?: ClaimLinkInfo | null;
  // When the coach just added this swimmer from /coach/swimmers/new,
  // the server page sees ?added=1 and sets this to true so the page
  // renders a one-shot confirmation banner. The flag disappears on
  // the next navigation.
  showAddedConfirmation?: boolean;
  // Deep link: ?tab=times from the /coach/meets Times tab opens the Times
  // tab here directly. Falls back to the Evaluations default when absent.
  initialTab?: TabId;
}

const LEAGUE_LABELS: Record<League, string> = {
  club: "Club",
  summer_league: "Summer League",
};

const STROKE_SHORT: Record<string, string> = {
  free: "Free",
  back: "Back",
  breast: "Breast",
  fly: "Fly",
  im: "IM",
};

const COURSE_LABELS: Record<string, string> = {
  scy: "SCY",
  scm: "SCM",
  lcm: "LCM",
};

// ── Date helpers (LA timezone, same as the rest of the project) ────────────

const LA = "America/Los_Angeles";

function formatRelativeDay(iso: string | null): string {
  if (!iso) return "Never";
  const date = new Date(iso);
  const now = new Date();
  const dayMs = 86_400_000;
  const start = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const diff = Math.round((start(now) - start(date)) / dayMs);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff > 1 && diff < 7) return `${diff} days ago`;
  if (diff >= 7 && diff < 14) return "Last week";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    month: "short",
    day: "numeric",
  }).format(date);
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

// lastEvaluatedAt comes back as a bare YYYY-MM-DD (date only, no time).
// Anchor to UTC noon so it falls on the same day everywhere between
// UTC-11 and UTC+13 — in particular in America/Los_Angeles, which is all
// the formatters below use.
function dateOnlyToAnchoredIso(dateStr: string | null): string | null {
  return dateStr ? `${dateStr}T12:00:00Z` : null;
}

function formatWeekdayDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

function formatLessonTime(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

// ── Times sub-components ──────────────────────────────────────────────────────

interface SwimRowProps {
  swim: MeetSwimResponse;
  swimmerId: string;
  isPB: boolean;
}

function SwimRow({ swim, swimmerId, isPB }: SwimRowProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(false);

  // Controlled edit-form state. Seeded from `swim` on mount; kept in state so
  // an action-returned error never wipes typed values.
  const [editTime, setEditTime] = useState<number | null>(() => parseSwimTime(swim.timeString));
  const [editSwumOn, setEditSwumOn] = useState<string>(swim.swumOn);

  const [deleteState, deleteAction, isDeleting] = useActionState<DeleteSwimState, FormData>(
    deleteSwimForSwimmer.bind(null, swimmerId, swim.id),
    { status: "idle" },
  );
  const [editState, editAction, isEditing] = useActionState<EditSwimState, FormData>(
    editSwimForSwimmer.bind(null, swimmerId, swim.id),
    { status: "idle" },
  );

  if (editState.status === "success" && editing) setEditing(false);

  const eventLabel = `${swim.eventDistance} ${STROKE_SHORT[swim.eventStroke] ?? swim.eventStroke}`;

  return (
    <>
      <li className="flex items-start gap-3 py-3 border-t border-border first:border-t-0">
        <div className="flex flex-col gap-0.5 flex-1 min-w-0 text-sm">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-text">{eventLabel}</span>
            <span className="text-text-secondary">{COURSE_LABELS[swim.course] ?? swim.course}</span>
            <span
              className="tabular-nums font-semibold text-text"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {swim.timeString}
            </span>
            {swim.swimType === "practice" && (
              <span className="text-xs font-semibold text-text-secondary border border-border px-1.5 py-0.5 rounded">
                Practice
              </span>
            )}
            {isPB && swim.swimType !== "practice" && (
              <span className="text-xs font-semibold text-accent-on-section bg-section px-1.5 py-0.5 rounded">
                PB
              </span>
            )}
          </div>
          <p className="text-xs text-text-secondary">
            {swim.swumOn}
            {swim.meetName ? ` · ${swim.meetName}` : ""}
          </p>

          {editing && (
            <form action={editAction} className="flex flex-col gap-2 mt-2">
              <input
                type="hidden"
                name="timeString"
                value={editTime === null ? "" : formatSwimTime(editTime)}
              />
              <input type="hidden" name="swumOn" value={editSwumOn} />
              <div className="flex gap-2 flex-wrap items-end">
                <TimeInput value={editTime} onChange={setEditTime} />
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={`edit-date-${swim.id}`}
                    className="text-xs font-semibold text-text-secondary"
                  >
                    Date
                  </label>
                  <input
                    id={`edit-date-${swim.id}`}
                    type="date"
                    value={editSwumOn}
                    onChange={(event) => setEditSwumOn(event.target.value)}
                    className="h-11 px-3 rounded-lg border border-border bg-background text-text text-base focus:outline focus:outline-2 focus:outline-focus-ring"
                  />
                </div>
              </div>
              {editState.status === "error" && (
                <p role="alert" className="text-xs text-danger">
                  {editState.message}
                </p>
              )}
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={isEditing}
                  className="inline-flex items-center justify-center px-3 h-9 font-bold text-xs rounded-button disabled:opacity-60 bg-accent text-on-accent transition-transform duration-150 active:scale-[0.97]"
                >
                  {isEditing ? "Saving…" : "Save"}
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="inline-flex items-center justify-center px-3 h-9 font-semibold text-xs rounded-button border border-border text-text"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>

        {!editing && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="text-xs font-semibold text-text-secondary hover:text-text min-h-[44px] px-2"
            >
              Edit
            </button>
            <form id={`delete-swim-${swim.id}`} action={deleteAction} className="hidden" />
            <button
              type="button"
              onClick={() => dialogRef.current?.showModal()}
              className="text-xs font-semibold text-danger hover:opacity-80 min-h-[44px] px-2"
            >
              Delete
            </button>
          </div>
        )}
      </li>

      <ConfirmDialog
        dialogRef={dialogRef}
        title="Delete this swim?"
        description={`${eventLabel} · ${swim.timeString} on ${swim.swumOn} will be permanently removed.`}
        formId={`delete-swim-${swim.id}`}
        confirmLabel="Delete"
        confirmDanger
        isPending={isDeleting}
        {...(deleteState.status === "error" && { errorMessage: deleteState.message })}
        onCancel={() => dialogRef.current?.close()}
      />
    </>
  );
}

// Section that renders Times tab contents. formMode is lifted to the parent
// so the header "Add time" button can open the form from outside the tab.

interface TimesPaneProps {
  swimmerId: string;
  swimmerName: string;
  swims: MeetSwimResponse[];
  personalBests: PersonalBest[];
  meets: MeetResponse[];
  // Pre-composed times-view payload (mock 2). Null when the server fetch
  // failed or when a caller (older test) hasn't threaded it through; the
  // pane then falls back to the pre-rewrite swims list.
  timesView: TimesViewResponse | null;
  timesViewFailed: boolean;
  formMode: "closed" | "meet";
  onFormModeChange: (mode: "closed" | "meet") => void;
  swimsFailed: boolean;
  meetsFailed: boolean;
}

function TimesPane({
  swimmerId,
  swimmerName,
  swims,
  personalBests,
  meets,
  timesView,
  timesViewFailed,
  formMode,
  onFormModeChange,
  swimsFailed,
  meetsFailed,
}: TimesPaneProps) {
  // Hide "+ Add meet time" when the meets list didn't load — the form's
  // dropdown would be empty and submitting would lose the swim.
  const canAddMeet = !meetsFailed;
  return (
    <section className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-bold text-text">Best times</h2>
        {formMode === "closed" && canAddMeet && (
          <button
            type="button"
            onClick={() => onFormModeChange("meet")}
            className="text-xs font-semibold text-accent hover:opacity-80 min-h-[44px] px-2"
          >
            + Add meet time
          </button>
        )}
      </div>
      {swimsFailed && (
        <InlineError
          message="Couldn't load times for this swimmer."
          reloadOnRetry
        />
      )}
      {meetsFailed && !swimsFailed && (
        <InlineError
          message="Couldn't load the meets list. Add meet time is unavailable until reload."
          reloadOnRetry
        />
      )}
      {timesViewFailed && !swimsFailed && (
        <InlineError
          message="Couldn't load the standards view. Showing raw swims instead."
          reloadOnRetry
        />
      )}

      {formMode === "meet" && (
        <AddSwimForm
          swimmerId={swimmerId}
          swimmerName={swimmerName}
          meets={meets}
          personalBests={personalBests}
          onSuccess={() => onFormModeChange("closed")}
        />
      )}

      {timesView !== null && timesView.courses.length > 0 ? (
        <TimesViewLayout view={timesView} />
      ) : swims.length === 0 ? (
        formMode === "closed" && (
          <p className="text-sm text-text-secondary">No times recorded yet.</p>
        )
      ) : (
        // Fallback: raw swims list, kept for the server-error path and for
        // older tests that call this pane without a times-view fixture.
        <LegacySwimsFallback
          swims={swims}
          personalBests={personalBests}
          swimmerId={swimmerId}
        />
      )}
    </section>
  );
}

// Fallback list used when the times-view fetch fails. Identical to the
// pre-mock-2 Times tab UI so coaches still have access to the raw swim
// log on a server-error day.
function LegacySwimsFallback({
  swims,
  personalBests,
  swimmerId,
}: {
  swims: MeetSwimResponse[];
  personalBests: PersonalBest[];
  swimmerId: string;
}) {
  const pbSet = new Set(personalBests.map((pb) => pb.swimId));
  return (
    <>
      {personalBests.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
            Personal bests
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="text-left font-semibold text-text-secondary pb-1 pr-4 text-xs">
                    Event
                  </th>
                  <th className="text-left font-semibold text-text-secondary pb-1 pr-4 text-xs">
                    Course
                  </th>
                  <th className="text-right font-semibold text-text-secondary pb-1 text-xs">
                    Time
                  </th>
                </tr>
              </thead>
              <tbody>
                {personalBests.map((pb) => (
                  <tr
                    key={`${pb.eventDistance}-${pb.eventStroke}-${pb.course}`}
                    className="border-t border-border"
                  >
                    <td className="py-2 pr-4 font-semibold text-text">
                      {pb.eventDistance} {STROKE_SHORT[pb.eventStroke] ?? pb.eventStroke}
                    </td>
                    <td className="py-2 pr-4 text-text-secondary">
                      {COURSE_LABELS[pb.course] ?? pb.course}
                    </td>
                    <td
                      className="py-2 text-right tabular-nums font-semibold text-accent"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {pb.timeString}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <ul className="flex flex-col">
        {swims.map((swim) => (
          <SwimRow key={swim.id} swim={swim} swimmerId={swimmerId} isPB={pbSet.has(swim.id)} />
        ))}
      </ul>
    </>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

type TabId = "evaluations" | "notes" | "times";

export default function CoachSwimmerDetailContent({
  swimmer,
  coachingPriorities,
  categories,
  timelineItems,
  swims,
  personalBests,
  meets,
  timesView = null,
  drafts,
  evaluationsResult = { ok: true, data: [] },
  sectionFailures = {},
  familyBalanceCents = null,
  initialClaimLink = null,
  showAddedConfirmation = false,
  initialTab = "evaluations",
}: CoachSwimmerDetailContentProps) {
  const [activeTab, setActiveTab] = useState<TabId>(initialTab);
  const [timesFormMode, setTimesFormMode] = useState<"closed" | "meet">("closed");

  // ── Derived "at a glance" values ─────────────────────────────────────────
  //
  // Current focus: prefer the latest coach-authored priority note (freshest
  // narrative), falling back to the algorithmic focus-skill name derived
  // from coachingPriorities. The latter matches what the old "Focus on …"
  // list surfaced.
  const slugToName = useMemo(() => {
    const map = new Map<string, string>();
    for (const category of categories) {
      for (const skill of category.skills) {
        map.set(skill.slug, skill.name);
      }
    }
    return map;
  }, [categories]);

  const latestPriorityNote = timelineItems.find((item) => item.type === "coaching_priority");

  const focusSkillNames = useMemo(() => {
    const names: string[] = [];
    const seen = new Set<string>();
    for (const priority of coachingPriorities) {
      const lastSlug = priority.chain[priority.chain.length - 1]?.slug;
      if (!lastSlug) continue;
      const name = slugToName.get(lastSlug) ?? lastSlug;
      if (seen.has(name)) continue;
      seen.add(name);
      names.push(name);
      if (names.length >= 3) break;
    }
    return names;
  }, [coachingPriorities, slugToName]);

  const lastEvaluatedISO = dateOnlyToAnchoredIso(swimmer.lastEvaluatedAt);
  const { nextLesson } = swimmer;
  const nextLessonSecondary = nextLesson
    ? [
        `${formatLessonTime(nextLesson.startsAt)}${nextLesson.poolName ? ` · ${nextLesson.poolName}` : ""}`,
        nextLesson.status === "pending" ? "Pending" : null,
      ]
        .filter((part): part is string => part !== null)
        .join(" · ")
    : null;

  // The primary club name shown next to age. Mirrors the resolver used by
  // the roster: otherClubName takes precedence, then resolved clubName.
  const primaryClub =
    swimmer.clubs[0]?.otherClubName ?? swimmer.clubs[0]?.clubName ?? null;

  function handleAddTimeFromHeader(): void {
    setActiveTab("times");
    setTimesFormMode("meet");
  }

  const hasDetails =
    swimmer.members.length > 0 || swimmer.clubs.length > 0 || swimmer.isPublic;

  return (
    <div className="flex flex-col flex-1">
      <main className="flex-1 px-page py-8 tablet:py-10">
        <div className="mx-auto max-w-content">
          <a
            href="/coach/swimmers"
            className="text-sm text-link underline hover:text-link-hover mb-4 inline-block"
          >
            ← All swimmers
          </a>

          {showAddedConfirmation && (
            <div
              role="status"
              aria-live="polite"
              data-testid="coach-swimmer-added-banner"
              className="mb-6 rounded-card border border-divider-section bg-card text-text-on-section p-4"
            >
              <p className="font-body font-semibold">
                {swimmer.firstName} {swimmer.lastName} added.
              </p>
            </div>
          )}

          {/*
            Desktop (1248+): sticky left rail + content.
            Phone / tablet: single column, header card on top, stats strip,
            then tabs. The rail content (family, drafts, details) moves
            below the tabs on narrow widths so nothing competes with the
            tabbed content for the top of the screen.
          */}
          <div className="flex flex-col gap-6 desktop:grid desktop:grid-cols-[280px_1fr] desktop:gap-8 desktop:items-start">
            {/* ── Left rail ──────────────────────────────────────────── */}
            <aside className="desktop:sticky desktop:top-6 flex flex-col gap-4">
              <section
                aria-label="Swimmer summary"
                className="rounded-lg border border-border bg-background p-5 flex flex-col gap-4"
              >
                <div className="flex items-start gap-4">
                  <InitialsAvatar firstName={swimmer.firstName} lastName={swimmer.lastName} />
                  <div className="min-w-0 flex-1">
                    <h1 className="font-heading text-2xl text-heading leading-tight">
                      {swimmer.firstName} {swimmer.lastName}
                    </h1>
                    <p className="text-sm text-text-secondary mt-1">
                      Age {swimmer.age}
                      {primaryClub ? ` · ${primaryClub}` : ""}
                    </p>
                    <div className="mt-2 flex gap-1 flex-wrap">
                      {swimmer.currentLeagues.map((league) => (
                        <span
                          key={league}
                          className="inline-flex items-center h-6 px-2 rounded-full border border-border bg-background text-xs font-semibold text-text-secondary"
                        >
                          {LEAGUE_LABELS[league]}
                        </span>
                      ))}
                      {!swimmer.isPublic && (
                        <span className="inline-flex items-center h-6 px-2 rounded-full border border-border bg-background text-xs font-semibold text-text-secondary">
                          Hidden
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/*
                  Header actions. On phone they wrap under the name instead
                  of squeezing; min-height stays at least 44px. Evaluate is
                  the primary CTA; Book lesson, Add time, and View progress
                  are secondary and share the same shape so the group reads
                  as one row on tablet+ and a tappable column on phones.
                */}
                <div className="flex gap-2 flex-wrap">
                  <a
                    href={`/coach/swimmers/${swimmer.id}/evaluate`}
                    className="inline-flex items-center justify-center h-11 px-4 rounded-full font-bold text-sm bg-accent text-on-accent transition-transform duration-150 active:scale-[0.97] focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-focus-ring"
                  >
                    Evaluate {swimmer.firstName}
                  </a>
                  <a
                    href={`/coach/book?household=${swimmer.householdId}&swimmer=${swimmer.id}`}
                    className="inline-flex items-center justify-center h-11 px-4 rounded-full font-semibold text-sm border border-border text-text bg-background transition-transform duration-150 active:scale-[0.97] focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-focus-ring"
                  >
                    Book lesson
                  </a>
                  <button
                    type="button"
                    onClick={handleAddTimeFromHeader}
                    className="inline-flex items-center justify-center h-11 px-4 rounded-full font-semibold text-sm border border-border text-text bg-background transition-transform duration-150 active:scale-[0.97] focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-focus-ring"
                  >
                    Add time
                  </button>
                  <a
                    href={`/coach/swimmers/${swimmer.id}/progress`}
                    className="inline-flex items-center justify-center h-11 px-4 rounded-full font-semibold text-sm border border-border text-text bg-background transition-transform duration-150 active:scale-[0.97] focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-focus-ring"
                  >
                    View progress
                  </a>
                </div>
              </section>

              {sectionFailures.drafts ? (
                // Critical: never collapse a failed drafts fetch to "no
                // drafts" or Jason may start a second evaluation on top of
                // an in-progress one.
                <section aria-label="Drafts">
                  <InlineError message="Couldn't load drafts." reloadOnRetry />
                </section>
              ) : (
                drafts.length > 0 && (
                  <section
                    aria-label="Drafts"
                    className="rounded-lg border border-accent bg-background p-4 flex flex-col gap-2"
                  >
                    <p className="text-[10px] font-bold uppercase tracking-wider text-accent">
                      Drafts waiting
                    </p>
                    {drafts.map((draft) => (
                      <a
                        key={draft.id}
                        href={`/coach/swimmers/${swimmer.id}/evaluate?resumeDraft=${draft.id}`}
                        className="inline-flex items-center justify-center min-h-[44px] px-3 rounded-full border border-accent text-accent text-xs font-bold transition-transform duration-150 active:scale-[0.97]"
                      >
                        Resume {SCREEN_NAMES[draft.screenSlug] ?? draft.screenSlug}
                      </a>
                    ))}
                  </section>
                )
              )}

              {/* ADR 038: unlinked swimmers get the Not-linked card here
                  (link / delete actions). Linked swimmers get the family
                  balance snippet. Phase 3 adds claim links; Phase 4 adds
                  merge. */}
              {swimmer.householdId === null ? (
                <NotLinkedCard
                  swimmerId={swimmer.id}
                  swimmerFirstName={swimmer.firstName}
                  initialClaimLink={initialClaimLink}
                />
              ) : (
                <FamilyBalanceSnippet
                  householdId={swimmer.householdId}
                  balanceCents={familyBalanceCents}
                />
              )}

              {hasDetails && (
                <section
                  aria-label="Details"
                  className="rounded-lg border border-border bg-background p-4 flex flex-col gap-4"
                >
                  <h2 className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
                    Details
                  </h2>

                  {swimmer.members.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
                        Household
                      </p>
                      <ul className="flex flex-col gap-2">
                        {swimmer.members.map((guardian) => (
                          <li
                            key={`${guardian.fullName ?? ""}\u001f${guardian.phone ?? ""}`}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="text-sm text-text truncate">
                              {guardian.fullName ?? "Unknown"}
                            </span>
                            {guardian.phone !== null && (
                              <a
                                href={`tel:${guardian.phone}`}
                                className="text-sm text-link tabular-nums underline underline-offset-2 shrink-0"
                              >
                                {guardian.phone}
                              </a>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {swimmer.clubs.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
                        Clubs
                      </p>
                      <ul className="flex flex-col gap-1 text-sm text-text">
                        {swimmer.clubs.map((club) => (
                          <li key={club.id}>
                            {club.otherClubName ?? club.clubName ?? "Unknown club"}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {swimmer.isPublic && (
                    <HidePublicButton swimmerId={swimmer.id} firstName={swimmer.firstName} />
                  )}
                </section>
              )}
            </aside>

            {/* ── Content column ─────────────────────────────────────── */}
            <div className="flex flex-col gap-6 min-w-0">
              {/* At-a-glance stats. Three columns on tablet+, stacked on phone. */}
              <section
                aria-label="At a glance"
                className="grid grid-cols-1 tablet:grid-cols-3 gap-3"
              >
                <GlanceTile
                  label="Current focus"
                  primary={focusSkillNames[0] ?? "Not set"}
                  tone={focusSkillNames.length > 0 ? "accent" : "muted"}
                  {...(latestPriorityNote?.body !== undefined && {
                    secondary: latestPriorityNote.body,
                  })}
                />
                <GlanceTile
                  label="Last evaluated"
                  primary={formatRelativeDay(lastEvaluatedISO)}
                  secondary={lastEvaluatedISO ? formatShortDate(lastEvaluatedISO) : "No evaluations yet"}
                />
                {nextLesson ? (
                  <GlanceTile
                    label="Next lesson"
                    primary={formatWeekdayDate(nextLesson.startsAt)}
                    {...(nextLessonSecondary && { secondary: nextLessonSecondary })}
                    href={`/coach/lessons/${nextLesson.id}`}
                  />
                ) : (
                  <GlanceTile
                    label="Next lesson"
                    primary="Not scheduled"
                    secondary="Tap Book lesson above"
                  />
                )}
              </section>

              {/* Tabs. Tab list is sticky-free (no sticky header on this page
                  yet) and horizontally scrollable on phone via the shared
                  scrollbar-none utility. */}
              <div className="rounded-lg border border-border bg-background">
                <div
                  role="tablist"
                  aria-label="Swimmer sections"
                  className="flex items-center gap-1 px-3 pt-3 border-b border-border overflow-x-auto scrollbar-none"
                >
                  <Tab
                    active={activeTab === "evaluations"}
                    onClick={() => setActiveTab("evaluations")}
                  >
                    Evaluations
                  </Tab>
                  <Tab active={activeTab === "notes"} onClick={() => setActiveTab("notes")}>
                    Notes
                  </Tab>
                  <Tab active={activeTab === "times"} onClick={() => setActiveTab("times")}>
                    Times
                  </Tab>
                </div>

                <div className="p-5 tablet:p-6">
                  {activeTab === "evaluations" && (
                    <EvaluationsPane
                      swimmerId={swimmer.id}
                      evaluationsResult={evaluationsResult}
                    />
                  )}
                  {activeTab === "notes" && (
                    <NotesPane
                      swimmerId={swimmer.id}
                      categories={categories}
                      timelineItems={timelineItems}
                      timelineFailed={sectionFailures.timeline ?? false}
                      categoriesFailed={sectionFailures.categories ?? false}
                    />
                  )}
                  {activeTab === "times" && (
                    <TimesPane
                      swimmerId={swimmer.id}
                      swimmerName={swimmer.firstName}
                      swims={swims}
                      personalBests={personalBests}
                      meets={meets}
                      timesView={timesView}
                      timesViewFailed={sectionFailures.timesView ?? false}
                      formMode={timesFormMode}
                      onFormModeChange={setTimesFormMode}
                      swimsFailed={sectionFailures.swims ?? false}
                      meetsFailed={sectionFailures.meets ?? false}
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

// ── Supporting sub-components ─────────────────────────────────────────────────

interface InitialsAvatarProps {
  firstName: string;
  lastName: string;
}

function InitialsAvatar({ firstName, lastName }: InitialsAvatarProps) {
  const initials = `${firstName[0] ?? ""}${lastName[0] ?? ""}`.toUpperCase();
  return (
    <div
      aria-hidden
      className="w-12 h-12 shrink-0 rounded-full bg-surface-soft flex items-center justify-center"
    >
      <span className="font-heading text-lg text-text-secondary select-none">{initials}</span>
    </div>
  );
}

interface GlanceTileProps {
  label: string;
  primary: string;
  secondary?: string;
  tone?: "neutral" | "accent" | "muted";
  href?: string;
}

function GlanceTile({ label, primary, secondary, tone = "neutral", href }: GlanceTileProps) {
  const border = tone === "accent" ? "border-accent" : "border-border";
  const primaryColor = tone === "accent" ? "text-accent" : tone === "muted" ? "text-text-secondary" : "text-heading";
  const baseClass = `rounded-lg border ${border} bg-background p-4 flex flex-col gap-1`;
  const body = (
    <>
      <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
        {label}
      </span>
      <span className={`font-heading text-lg leading-tight ${primaryColor}`}>{primary}</span>
      {secondary && (
        <span className="text-xs text-text-secondary leading-snug line-clamp-2">{secondary}</span>
      )}
    </>
  );
  if (href) {
    return (
      <a
        href={href}
        className={`${baseClass} transition-colors duration-150 hover:border-accent focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-focus-ring`}
      >
        {body}
      </a>
    );
  }
  return <section className={baseClass}>{body}</section>;
}

interface TabProps {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

function Tab({ active, onClick, children }: TabProps) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={[
        "relative px-3 h-11 inline-flex items-center font-semibold text-sm whitespace-nowrap",
        active ? "text-text" : "text-text-secondary",
        "transition-colors duration-150 focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-focus-ring",
      ].join(" ")}
    >
      {children}
      {active && (
        <span
          aria-hidden
          className="absolute left-3 right-3 bottom-0 h-[2px] rounded-full bg-accent"
        />
      )}
    </button>
  );
}

// ── Panes ─────────────────────────────────────────────────────────────────────

interface EvaluationsPaneProps {
  swimmerId: string;
  evaluationsResult: SectionResult<GetEvaluationsItem[]>;
}

function EvaluationsPane({ swimmerId, evaluationsResult }: EvaluationsPaneProps) {
  const returnTo = `/coach/swimmers/${swimmerId}`;
  const evaluations = evaluationsResult.ok ? evaluationsResult.data : [];
  return (
    <section className="flex flex-col gap-3" data-testid="coach-detail-evaluations-section">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-bold text-sm text-text uppercase tracking-wider">Evaluations</h2>
        {evaluationsResult.ok && evaluations.length > 0 && (
          <a
            href={`/coach/swimmers/${swimmerId}/evaluations`}
            className="text-xs font-semibold text-link hover:text-link-hover"
            data-testid="coach-detail-see-all-evaluations"
          >
            See all evaluations →
          </a>
        )}
      </div>
      {!evaluationsResult.ok ? (
        <InlineError message="Couldn't load evaluations." reloadOnRetry />
      ) : evaluations.length === 0 ? (
        <p className="text-sm text-text-secondary">No evaluations yet.</p>
      ) : (
        <EvaluationsList
          swimmerId={swimmerId}
          evaluations={evaluations}
          returnTo={returnTo}
        />
      )}
    </section>
  );
}

interface NotesPaneProps {
  swimmerId: string;
  categories: CategoriesResponse;
  timelineItems: TimelineResponse;
  timelineFailed: boolean;
  categoriesFailed: boolean;
}

function NotesPane({
  swimmerId,
  categories,
  timelineItems,
  timelineFailed,
  categoriesFailed,
}: NotesPaneProps) {
  return (
    <div className="flex flex-col gap-6">
      {categoriesFailed ? (
        <section
          className="flex flex-col gap-3"
          data-testid="coach-detail-addnote-section"
        >
          <InlineError
            message="Couldn't load skill categories; note targeting is disabled."
            reloadOnRetry
          />
        </section>
      ) : (
        <AddNoteForm swimmerId={swimmerId} categories={categories} />
      )}

      {timelineFailed ? (
        <section aria-label="Notes" data-testid="coach-detail-timeline-section">
          <InlineError message="Couldn't load notes." reloadOnRetry />
        </section>
      ) : (
        <SwimmerTimeline swimmerId={swimmerId} items={timelineItems} categories={categories} />
      )}
    </div>
  );
}

// ADR 036 Phase 6: a compact balance snippet on the swimmer detail's left
// rail. Links through to the full /coach/families/:id detail where the
// coach can see the history + adjust the balance; this card stays
// read-only so the swimmer page never grows a parallel adjust UI.
const FAMILY_LOW_BALANCE_THRESHOLD_CENTS = 6_000;

function FamilyBalanceSnippet({
  householdId,
  balanceCents,
}: {
  householdId: string;
  balanceCents: number | null;
}) {
  const isLow =
    balanceCents !== null && balanceCents < FAMILY_LOW_BALANCE_THRESHOLD_CENTS;
  const display =
    balanceCents === null
      ? "-"
      : `$${Math.floor(balanceCents / 100).toLocaleString("en-US")}.${String(
          Math.abs(balanceCents % 100),
        ).padStart(2, "0")}`;
  return (
    <section
      aria-label="Family balance"
      data-testid="coach-swimmer-family-balance"
      className="rounded-lg border border-border bg-background p-4 flex flex-col gap-2"
    >
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
          Family balance
        </h2>
        {isLow && (
          <span className="inline-flex items-center rounded-full border border-danger/50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-danger">
            Low
          </span>
        )}
      </div>
      <p
        className="text-xl font-semibold text-text"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {display}
      </p>
      <a
        href={`/coach/families/${householdId}`}
        className="text-xs font-semibold text-link underline underline-offset-2"
      >
        Open family
      </a>
    </section>
  );
}

// ── Times view (mock 2) ──────────────────────────────────────────────────────

const COURSE_PICK: Array<{ value: "scy" | "scm" | "lcm"; label: string }> = [
  { value: "scy", label: "SCY" },
  { value: "scm", label: "SCM" },
  { value: "lcm", label: "LCM" },
];

// Formats an ISO yyyy-mm-dd to "Mar 4" in the LA zone — same style as the
// rest of the swimmer detail page. Date-only strings get anchored to UTC
// noon so they land on the intended day everywhere between UTC-11 and
// UTC+13 (per dateOnlyToAnchoredIso above).
function formatMonthDay(isoDate: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    month: "short",
    day: "numeric",
  }).format(new Date(`${isoDate}T12:00:00Z`));
}

function TimesViewLayout({ view }: { view: TimesViewResponse }) {
  // Course toggle: start on the server-picked default (course with the
  // most swims today). The toggle only shows courses the swimmer has
  // actually raced in so there are never empty tabs.
  const availableCourses = view.courses.map((block) => block.course);
  const [activeCourse, setActiveCourse] = useState<"scy" | "scm" | "lcm">(() =>
    availableCourses.includes(view.defaultCourse)
      ? view.defaultCourse
      : (availableCourses[0] ?? "scy"),
  );
  const activeBlock = view.courses.find((block) => block.course === activeCourse);

  // Build the set-name / age-group-label lookup for the active block so
  // every event card's "No X cut for Y" row and chip label can resolve
  // human text from a stable set id.
  const contextValue = useMemo<TimesViewSetContextValue>(() => {
    const setNamesById = new Map<string, string>();
    const ageGroupLabelsById = new Map<string, string>();
    if (activeBlock !== undefined) {
      for (const set of activeBlock.sets) {
        setNamesById.set(set.id, set.name);
        if (set.ageGroupLabel !== null) {
          ageGroupLabelsById.set(set.id, set.ageGroupLabel);
        }
      }
    }
    return { setNamesById, ageGroupLabelsById };
  }, [activeBlock]);

  return (
    <TimesViewSetContext.Provider value={contextValue}>
      <div className="flex flex-col gap-5">
      {/* Course toggle */}
      <div
        role="tablist"
        aria-label="Course"
        className="flex gap-2 flex-wrap"
      >
        {COURSE_PICK.filter((option) => availableCourses.includes(option.value)).map((option) => {
          const isActive = option.value === activeCourse;
          return (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveCourse(option.value)}
              className={[
                "inline-flex items-center justify-center h-11 px-4 rounded-full font-semibold text-sm",
                "transition-transform duration-150 active:scale-[0.97]",
                "focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-focus-ring",
                isActive
                  ? "bg-accent text-on-accent border border-accent"
                  : "border border-border text-text bg-background",
              ].join(" ")}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {activeBlock !== undefined && (
        <>
          {/* Set chip strip: one row per applicable set with age-group +
              optional aging-up chip. Lets the coach confirm the bracket
              the cuts are being compared against. */}
          {activeBlock.sets.length > 0 && (
            <div className="flex flex-col gap-2">
              {activeBlock.sets.map((set) => (
                <div
                  key={set.id}
                  className="flex items-center gap-2 flex-wrap text-xs"
                >
                  <span className="font-semibold text-text">{set.name}</span>
                  {set.ageGroupLabel !== null && (
                    <span className="inline-flex items-center h-6 px-2 rounded-full bg-section text-accent-on-section">
                      {set.ageGroupLabel}
                    </span>
                  )}
                  {set.agingUp !== null && (
                    <span className="inline-flex items-center h-6 px-2 rounded-full border border-border text-text-secondary">
                      Ages up to {set.agingUp.nextAgeGroupLabel} on{" "}
                      {formatMonthDay(set.agingUp.birthday)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Focus events: 2-3 closest cuts across the course's events. */}
          {activeBlock.focusEvents.length > 0 && (
            <div className="flex flex-col gap-2 rounded-lg border border-border bg-background p-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
                Focus events
              </p>
              <ul className="flex flex-col gap-1">
                {activeBlock.focusEvents.map((focus) => (
                  <li
                    key={`${focus.setId}-${focus.eventDistance}-${focus.eventStroke}`}
                    className="flex items-baseline justify-between gap-3 text-sm"
                  >
                    <span className="text-text">
                      {focus.eventDistance} {STROKE_SHORT[focus.eventStroke] ?? focus.eventStroke}
                      <span className="text-text-secondary"> · {focus.setName}</span>
                    </span>
                    <span className="font-semibold text-accent">{focus.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Event cards. Two columns on desktop so the page scans quickly;
              single column everywhere else. */}
          {activeBlock.events.length === 0 ? (
            <p className="text-sm text-text-secondary">No times recorded in this course yet.</p>
          ) : (
            <div className="grid grid-cols-1 desktop:grid-cols-2 gap-4">
              {activeBlock.events.map((card) => (
                <TimesEventCard key={`${card.eventDistance}-${card.eventStroke}`} card={card} />
              ))}
            </div>
          )}
        </>
      )}
      </div>
    </TimesViewSetContext.Provider>
  );
}

interface TimesEventCardProps {
  card: TimesViewResponse["courses"][number]["events"][number];
}

function TimesEventCard({ card }: TimesEventCardProps) {
  const eventLabel = `${card.eventDistance} ${STROKE_SHORT[card.eventStroke] ?? card.eventStroke}`;
  return (
    <article
      aria-label={`${eventLabel} event`}
      className="rounded-lg border border-border bg-background p-4 flex flex-col gap-4"
    >
      {/* Header: event name + best time + meet reference. When the
          swimmer has no non-DQ swims yet, we surface "No valid time yet"
          instead so the DQ history still gets a card. */}
      <header className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0">
          <h3 className="font-heading text-lg text-heading leading-tight">{eventLabel}</h3>
          {card.bestTimeString !== null && card.bestSwumOn !== null ? (
            <p className="text-xs text-text-secondary">
              Best{" "}
              <span
                className="font-semibold text-text tabular-nums"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {card.bestTimeString}
              </span>
              {card.bestMeetName !== null && (
                <>
                  {" · "}
                  {card.bestMeetId !== null ? (
                    <a
                      href={`/coach/meets/${card.bestMeetId}`}
                      className="text-link underline underline-offset-2"
                    >
                      {card.bestMeetName}
                    </a>
                  ) : (
                    <span>{card.bestMeetName}</span>
                  )}
                </>
              )}
              {" · "}
              {formatMonthDay(card.bestSwumOn)}
            </p>
          ) : (
            <p className="text-xs text-text-secondary italic">No valid time yet</p>
          )}
        </div>
      </header>

      {/* Per-set chip rows — only when the swimmer has a PB to match
          against. DQ-only events render just the header + history. */}
      {card.bestTimeHundredths !== null && card.perSet.length > 0 && (
        <div className="flex flex-col gap-3">
          {card.perSet.map((chip) => (
            <TimesEventSetRow key={chip.setId} chip={chip} card={card} />
          ))}
        </div>
      )}

      {/* Meet history list. */}
      {card.history.length > 0 && (
        <div className="flex flex-col gap-2 pt-3 border-t border-border">
          <p className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
            Meet history
          </p>
          <ul className="flex flex-col">
            {card.history.map((row) => (
              <li
                key={row.swimId}
                className="flex items-baseline justify-between gap-3 py-2 border-b border-border last:border-b-0 text-sm"
              >
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-text">
                    {row.meetName !== null && row.meetId !== null ? (
                      <a
                        href={`/coach/meets/${row.meetId}`}
                        className="text-link underline underline-offset-2"
                      >
                        {row.meetName}
                      </a>
                    ) : (
                      row.meetName ?? "Unknown meet"
                    )}
                  </span>
                  <span className="text-xs text-text-secondary">
                    {formatMonthDay(row.swumOn)}
                    {row.isPb && <span className="text-accent font-semibold"> · PB</span>}
                    {row.newCutLabel !== null && (
                      <span className="text-accent font-semibold">
                        {" "}
                        · new {row.newCutLabel} cut
                      </span>
                    )}
                    {row.isDq && <span className="text-danger font-semibold"> · DQ</span>}
                  </span>
                </div>
                <span
                  className="tabular-nums font-semibold text-text"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {row.timeString}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

// Finds the set name for a chip by looking it up on the parent card's
// course block. `perSet` only carries a setId — the UI needs the human
// name for the "No X cut for Y" muted message.
function TimesEventSetRow({
  chip,
  card,
}: {
  chip: TimesViewResponse["courses"][number]["events"][number]["perSet"][number];
  card: TimesViewResponse["courses"][number]["events"][number];
}) {
  // Find the display name from the ambient course block via the DOM's
  // The card doesn't carry the set name or the age-group label directly;
  // both come from the shared TimesViewSetContext populated by the parent
  // course block, keyed by set id.
  const { setNamesById, ageGroupLabelsById } = useTimesViewSetContext();
  const setName = setNamesById.get(chip.setId) ?? null;
  const ageGroupLabel = ageGroupLabelsById.get(chip.setId) ?? null;

  if (!chip.hasCut) {
    // Server contract: a chip only lands in `perSet` when the swimmer has
    // an age group in this set, so both `setName` and `ageGroupLabel`
    // should be non-null here. If either is missing we must still emit a
    // useful sentence rather than "No undefined cut for undefined", so
    // fall back to the course label — a visible gap signals that the
    // contract was violated instead of rendering a confusing blank.
    const setLabel = setName ?? "this set";
    const groupLabel = ageGroupLabel ?? card.course.toUpperCase();
    return (
      <div className="flex items-center gap-2 text-xs text-text-secondary">
        <span>
          No {setLabel} cut for {groupLabel}
        </span>
      </div>
    );
  }

  if (chip.setKind === "levels") {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center h-6 px-2 rounded-full bg-accent text-on-accent text-xs font-bold">
              {chip.reachedLevelName ?? "Below"}
            </span>
            <span className="text-xs text-text-secondary truncate">{setName}</span>
          </div>
          {chip.nextLevelName !== null && chip.secondsAwayToNext !== null && (
            <span className="text-sm font-semibold text-accent tabular-nums">
              {chip.secondsAwayToNext.toFixed(2)} s to {chip.nextLevelName}
            </span>
          )}
        </div>
        {chip.progressPercent !== null && (
          <div
            role="progressbar"
            aria-label={`Progress to ${chip.nextLevelName ?? "next cut"}`}
            aria-valuenow={Math.round(chip.progressPercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="relative h-2 rounded-full bg-section text-text-on-section"
          >
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-accent"
              style={{ width: `${chip.progressPercent}%` }}
            />
          </div>
        )}
        {chip.previousLevelCutString !== null && chip.nextLevelCutString !== null && (
          <div className="flex justify-between text-xs text-text-secondary tabular-nums">
            <span>
              {chip.reachedLevelName} {chip.previousLevelCutString}
            </span>
            <span>
              {chip.nextLevelName} {chip.nextLevelCutString}
            </span>
          </div>
        )}
      </div>
    );
  }

  // Qualifying set
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-xs text-text-secondary">{setName}</span>
      {chip.qualifiedLevelName !== null ? (
        <span className="inline-flex items-center h-6 px-2 rounded-full bg-accent text-on-accent text-xs font-bold">
          {chip.qualifiedLevelName} qualified
        </span>
      ) : chip.secondsAwayToQualify !== null && chip.qualifiedCutString !== null ? (
        <span className="font-semibold text-accent tabular-nums">
          {chip.secondsAwayToQualify.toFixed(2)} s to qualify
        </span>
      ) : null}
    </div>
  );
}

// Tiny context used so each event card's set-chip row can look up the
// human-visible set name and age-group label without re-plumbing them
// through every event prop. Values live on the course block — there's one
// of each per set, shared across all event cards in the block.
interface TimesViewSetContextValue {
  setNamesById: Map<string, string>;
  ageGroupLabelsById: Map<string, string>;
}
const TimesViewSetContext = createContext<TimesViewSetContextValue>({
  setNamesById: new Map(),
  ageGroupLabelsById: new Map(),
});

function useTimesViewSetContext(): TimesViewSetContextValue {
  return useContext(TimesViewSetContext);
}
