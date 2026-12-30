"use client";

import { createContext, useActionState, useContext, useMemo, useRef, useState } from "react";
import {
  formatSwimTime,
  parseSwimTime,
  type MeetResponse,
  type MeetSwimResponse,
  type PersonalBest,
  type TimesViewResponse,
} from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import InlineError from "@/components/InlineError";
import TimeInput from "@/components/TimeInput";
import AddSwimForm from "../AddSwimForm";
import { deleteSwimForSwimmer, editSwimForSwimmer } from "../actions";
import type { DeleteSwimState, EditSwimState } from "../actions";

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

const LA = "America/Los_Angeles";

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

interface TimesTabProps {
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
  // ?add=1 from the header menu opens the add form straight away.
  startAdding: boolean;
  swimsFailed: boolean;
  meetsFailed: boolean;
}

export default function TimesTab({
  swimmerId,
  swimmerName,
  swims,
  personalBests,
  meets,
  timesView,
  timesViewFailed,
  startAdding,
  swimsFailed,
  meetsFailed,
}: TimesTabProps) {
  const [formMode, setFormMode] = useState<"closed" | "meet">(startAdding ? "meet" : "closed");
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
            onClick={() => setFormMode("meet")}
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
          onSuccess={() => setFormMode("closed")}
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
              <p className="text-xs font-bold uppercase tracking-wider text-text-secondary">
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
          <p className="text-xs font-bold uppercase tracking-wider text-text-secondary">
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
