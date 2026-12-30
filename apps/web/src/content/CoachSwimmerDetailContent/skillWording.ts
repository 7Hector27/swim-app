import { gradeRank } from "@swim-app/shared";
import type {
  EvaluationContext,
  SkillGrade,
  SkillInsightLevel,
  SkillInsightSkill,
  SkillStatus,
  SlippedStatus,
} from "@swim-app/shared";

import { formatDayMonth } from "./helpers";

export type SkillStatusKind = SkillStatus["kind"];

// One wording for Overview and the Skills tab.
export const STATUS_WORDING: Record<SkillStatusKind, { label: string; meaning: string }> = {
  slipped: {
    label: "Slipped",
    meaning:
      "Dropped a level in the last 30 days and isn't back to it yet in the same context (drill, practice or race).",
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

// The order the Skills tab lists them in.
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

// "Advanced to Developing", plus where it is now once partly recovered.
export function slipSummary(slip: SlippedStatus, levels: SkillInsightLevel[]): string {
  const drop = `${gradeLabel(slip.fromGrade, levels)} to ${gradeLabel(slip.toGrade, levels)}`;
  return slip.nowGrade === slip.toGrade
    ? drop
    : `${drop} · now ${gradeLabel(slip.nowGrade, levels)}`;
}

export function slipDates(slip: SlippedStatus): string {
  const context = contextLabel(slip.context);
  return `${context} on ${formatDayMonth(slip.fromDate)}, ${context.toLowerCase()} on ${formatDayMonth(slip.toDate)}`;
}

export interface SlippedSkill {
  skill: SkillInsightSkill;
  slip: SlippedStatus;
}

// The weakest first.
export function slippedSkills(skills: SkillInsightSkill[]): SlippedSkill[] {
  return skills
    .flatMap((skill) => (skill.status?.kind === "slipped" ? [{ skill, slip: skill.status }] : []))
    .sort(
      (entryA, entryB) =>
        (gradeRank(entryA.skill.currentGrade) ?? 0) - (gradeRank(entryB.skill.currentGrade) ?? 0),
    );
}
