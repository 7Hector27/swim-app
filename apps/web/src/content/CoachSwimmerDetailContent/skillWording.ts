import { PROGRESS_GROUP_LABELS, gradeRank } from "@swim-app/shared";
import type {
  EvaluationContext,
  SkillGrade,
  SkillInsightLevel,
  SkillInsightSkill,
  SkillInsightsResponse,
  SkillStatus,
  SlippedStatus,
} from "@swim-app/shared";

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

// A part of a start always goes under Starts and turns, even when it was rated
// in a stroke's evaluation. Any other skill goes by the group being evaluated
// when it slipped, since a shared skill sits in several.
export function slipGroupName(
  { skill, slip }: SlippedSkill,
  { skills, evaluations }: Pick<SkillInsightsResponse, "skills" | "evaluations">,
): string {
  const parent = skills.find((entry) => entry.slug === skill.parentSlug);
  if (parent?.isComposite) return PROGRESS_GROUP_LABELS.starts;
  const session = skill.sessions.find(
    ({ sessionDate, context, change }) =>
      sessionDate === slip.toDate && context === slip.context && change === "slipped",
  );
  return evaluations.find(({ sessionId }) => sessionId === session?.sessionId)?.groupName ?? "";
}

// "Tempo" instead of "Tempo (Butterfly)" under a label that says Butterfly.
export function nameWithinGroup(skill: SkillInsightSkill, groupName: string): string {
  const name = skillDisplayName(skill);
  const suffix = ` (${groupName})`;
  return name.endsWith(suffix) ? name.slice(0, -suffix.length) : name;
}
