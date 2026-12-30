import type {
  EvaluationContext,
  SkillGrade,
  SkillInsightLevel,
  SkillInsightSession,
  SkillInsightSkill,
  SkillStatus,
} from "@swim-app/shared";

import { formatDayMonth } from "./helpers";

export type SkillStatusKind = SkillStatus["kind"];

// One wording for the legend, the tooltips and the Skills tab.
export const STATUS_WORDING: Record<SkillStatusKind, { label: string; meaning: string }> = {
  slipped: {
    label: "Slipped",
    meaning: "Dropped a level since the last rating in the same context (drill, practice or race).",
  },
  holding: {
    label: "Holding",
    meaning:
      "Still Developing or lower after 2+ rated sessions in a row, with nothing underneath holding it back.",
  },
  waiting: {
    label: "Waiting",
    meaning: "A skill it's built on is still weaker, so that one comes up first.",
  },
};

// The order the page lists them in.
export const STATUS_ORDER: SkillStatusKind[] = ["slipped", "holding", "waiting"];

const CONTEXT_LABEL: Record<EvaluationContext, string> = {
  drill: "Drill",
  practice: "Practice",
  race: "Race",
};

export function contextLabel(context: EvaluationContext): string {
  return CONTEXT_LABEL[context];
}

export function contextInitial(context: EvaluationContext): string {
  return CONTEXT_LABEL[context].charAt(0);
}

export function gradeLabel(grade: SkillGrade, levels: SkillInsightLevel[]): string {
  if (grade === null) return "Not rated";
  if (grade === "not_legal") return "Not legal";
  if (grade === "no_concept") return "No concept";
  return levels.find((level) => level.level === grade)?.label ?? `Level ${grade}`;
}

// "Developing · 2 of 5"
export function gradeOfTotal(grade: SkillGrade, levels: SkillInsightLevel[]): string {
  const label = gradeLabel(grade, levels);
  return typeof grade === "number" ? `${label} · ${grade} of ${levels.length}` : label;
}

// "Track start: Height" for a part of a start, the plain name otherwise.
export function skillDisplayName(skill: Pick<SkillInsightSkill, "name" | "parentName">): string {
  return skill.parentName === null ? skill.name : `${skill.parentName}: ${skill.name}`;
}

export interface StatusExplanation {
  summary: string;
  detail: string;
}

export function explainStatus(
  skill: SkillInsightSkill,
  levels: SkillInsightLevel[],
): StatusExplanation | null {
  const { status } = skill;
  if (status === null) return null;

  if (status.kind === "slipped") {
    const context = contextLabel(status.context);
    return {
      summary: `${gradeLabel(status.fromGrade, levels)} to ${gradeLabel(status.toGrade, levels)}`,
      detail: `${context} on ${formatDayMonth(status.fromDate)}, ${context.toLowerCase()} on ${formatDayMonth(status.toDate)}`,
    };
  }

  const now = gradeLabel(skill.currentGrade, levels);
  if (status.kind === "waiting") {
    const foundation = skill.waitingOnName ?? "another skill";
    return {
      summary: `${now} · built on ${foundation}`,
      detail: `${foundation} is still ${gradeLabel(status.foundationGrade, levels)}, so this follows it`,
    };
  }

  const run = skill.sessions.slice(-status.sessionsInRow);
  const sameGrade = run.every((session) => session.grade === skill.currentGrade);
  const level = sameGrade ? now : "Developing or lower";
  const span =
    skill.sessions.length === 2
      ? "in both rated sessions"
      : `in the last ${status.sessionsInRow} rated sessions`;
  return {
    summary: `${level} ${span}`,
    detail: `${describeRun(run)} · not waiting on another skill`,
  };
}

// "Practice on Dec 15 and Dec 16", "Drill on Dec 15, practice on Dec 16", or
// "Since Nov 3" once the run is longer than two.
function describeRun(run: SkillInsightSession[]): string {
  const first = run[0]!;
  const last = run[run.length - 1]!;
  if (run.length > 2) return `Since ${formatDayMonth(first.sessionDate)}`;
  if (first.sessionDate === last.sessionDate) return `Twice on ${formatDayMonth(first.sessionDate)}`;
  const firstPart = `${contextLabel(first.context)} on ${formatDayMonth(first.sessionDate)}`;
  return first.context === last.context
    ? `${firstPart} and ${formatDayMonth(last.sessionDate)}`
    : `${firstPart}, ${contextLabel(last.context).toLowerCase()} on ${formatDayMonth(last.sessionDate)}`;
}

// Skills with a status, slipped first, then the weakest first.
export function skillsNeedingAttention(skills: SkillInsightSkill[]): SkillInsightSkill[] {
  const rank = (skill: SkillInsightSkill) =>
    typeof skill.currentGrade === "number" ? skill.currentGrade : 0;
  return skills
    .filter((skill) => skill.status !== null)
    .sort(
      (skillA, skillB) =>
        STATUS_ORDER.indexOf(skillA.status!.kind) - STATUS_ORDER.indexOf(skillB.status!.kind) ||
        rank(skillA) - rank(skillB),
    );
}
