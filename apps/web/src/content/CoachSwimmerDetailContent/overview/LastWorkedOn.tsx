import Link from "next/link";
import type {
  SkillInsightEvaluation,
  SkillInsightLevel,
  SkillInsightSession,
  SkillInsightSkill,
} from "@swim-app/shared";

import { evaluationEditHref } from "@/lib/evaluationEditHref";
import { SECTION_HEADING } from "../cardStyles";
import { formatWeekdayMonth } from "../helpers";
import SwimmerIcon from "../SwimmerIcon";
import { contextLabel, skillDisplayName } from "../skillWording";
import { swimmerTabHref } from "../swimmerTabs";
import MovedUpTile from "./MovedUpTile";
import { noteFont } from "./noteFont";

interface LastWorkedOnProps {
  swimmerId: string;
  evaluation: SkillInsightEvaluation;
  skills: SkillInsightSkill[];
  levels: SkillInsightLevel[];
}

interface RatedSkill {
  skill: SkillInsightSkill;
  session: SkillInsightSession;
}

const MOVED_UP_LIMIT = 4;
// The tiles fill the row, however many there are.
const TILE_COLUMNS = [
  "",
  "",
  "grid-cols-2",
  "tablet:grid-cols-3",
  "grid-cols-2 desktop:grid-cols-4",
];
const LABEL = "m-0 font-body text-sm font-normal text-text-secondary-on-section";
// The same Fraunces settings the page headings get.
const SOFT_SERIF = "[font-variation-settings:'SOFT'_100,'WONK'_0]";
const LINK =
  "inline-flex min-h-11 items-center gap-1 text-sm font-bold text-accent-on-section no-underline hover:text-text-on-section";

// A note on the skill in focus first, then any other note from that day.
function noteFor(rated: RatedSkill[], priority: string | null): string | null {
  const withNotes = rated.filter(({ session }) => session.notes.length > 0);
  const onFocus = withNotes.find(({ skill }) =>
    priority?.toLowerCase().includes(skill.name.toLowerCase()),
  );
  return (onFocus ?? withNotes[0])?.session.notes[0] ?? null;
}

export default function LastWorkedOn({ swimmerId, evaluation, skills, levels }: LastWorkedOnProps) {
  const rated = skills.flatMap((skill): RatedSkill[] => {
    const session = skill.sessions.find((entry) => entry.sessionId === evaluation.sessionId);
    return session && !skill.isComposite ? [{ skill, session }] : [];
  });
  const movedUp = rated.filter(({ session }) => session.change === "up");
  const note = noteFor(rated, evaluation.coachingPriority);
  const visible = movedUp.slice(0, MOVED_UP_LIMIT);
  const hiddenCount = movedUp.length - MOVED_UP_LIMIT;
  const evaluationHref = evaluationEditHref(
    { swimmerId, returnTo: swimmerTabHref(swimmerId, "overview") },
    evaluation.sessionId,
  );

  return (
    <section aria-labelledby="overview-last-heading" className="flex flex-col gap-3">
      <h2 id="overview-last-heading" className={SECTION_HEADING}>
        Last worked on
      </h2>
      <div className="rounded-card border border-divider-section bg-section p-5 text-text-on-section tablet:p-8">
        <div className={`flex items-center gap-4 ${evaluation.coachingPriority === null ? "" : "pb-5 tablet:pb-6"}`}>
          <span
            className={`${SOFT_SERIF} font-heading text-5xl leading-none font-semibold tabular-nums tablet:text-6xl`}
          >
            {Number(evaluation.sessionDate.slice(8))}
          </span>
          <p className="min-w-0 text-sm text-text-secondary-on-section">
            {formatWeekdayMonth(evaluation.sessionDate)}
            <span className="block">
              <b className="text-text-on-section">{evaluation.groupName} evaluation</b>,{" "}
              {contextLabel(evaluation.context)}
            </span>
          </p>
        </div>

        {evaluation.coachingPriority === null ? (
          <div className="flex flex-col gap-4 py-5 tablet:py-6">
            <div className="flex flex-col gap-x-6 rounded-xl border border-dashed border-placeholder-border px-4 py-3 tablet:flex-row tablet:items-center tablet:justify-between">
              <p className="text-sm text-text-secondary-on-section">
                No focus was set for next time in this evaluation.
              </p>
              <Link href={evaluationHref} className={`${LINK} flex-none self-start`}>
                Add a focus
                <SwimmerIcon name="chevronRight" size={14} />
              </Link>
            </div>
            {note !== null && <CoachNote note={note} />}
          </div>
        ) : (
          <div className="grid gap-4 border-t border-divider-section py-5 tablet:grid-cols-[minmax(0,3fr)_minmax(0,7fr)] tablet:items-center tablet:gap-8 tablet:py-6">
            <div className={note === null ? "tablet:col-span-2" : ""}>
              <h3 className={LABEL}>Focus for next time</h3>
              <p
                className={`${SOFT_SERIF} mt-1 font-heading text-2xl leading-tight font-semibold break-words tablet:text-3xl`}
              >
                {evaluation.coachingPriority}
              </p>
            </div>
            {note !== null && <CoachNote note={note} />}
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          <h3 className={LABEL}>Moved up that day</h3>
          <Link href={evaluationHref} className={LINK}>
            Open evaluation
            <SwimmerIcon name="chevronRight" size={14} />
          </Link>
        </div>
        {movedUp.length === 0 ? (
          <p className="text-sm text-text-secondary-on-section">No skills moved up that day.</p>
        ) : (
          <ul className={`mt-1 grid gap-3 ${TILE_COLUMNS[visible.length]}`}>
            {visible.map(({ skill, session }) => (
              <MovedUpTile
                key={skill.slug}
                skillName={skillDisplayName(skill)}
                fromGrade={session.previousGrade}
                toGrade={session.grade}
                levels={levels}
              />
            ))}
          </ul>
        )}
        {hiddenCount > 0 && (
          <Link href={evaluationHref} className={`${LINK} mt-2 -mb-3`}>
            +{hiddenCount} more
            <span className="sr-only"> moved up, open evaluation</span>
          </Link>
        )}
      </div>
    </section>
  );
}

function CoachNote({ note }: { note: string }) {
  return (
    <p
      className={`${noteFont.className} ${SOFT_SERIF} border-l-3 border-accent-on-section pl-4 text-lg break-words whitespace-pre-line`}
    >
      {note}
    </p>
  );
}
