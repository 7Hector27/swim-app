import {
  gradeRank,
  isRatedGrade,
  skillPace,
  type MeasurementUnit,
  type SkillGrade,
  type SkillInsightEvaluation,
  type SkillInsightGroup,
  type SkillInsightSkill,
  type SkillPace,
} from "@swim-app/shared";

import { skillDisplayName } from "../skillWording";
import { swimmerTabHref } from "../swimmerTabs";

export type SkillFilter = "all" | "slipped" | "holding" | "waiting" | "movedUp" | "notRated";

export const SKILL_FILTERS: { value: SkillFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "slipped", label: "Slipped" },
  { value: "holding", label: "Holding" },
  { value: "waiting", label: "Waiting" },
  { value: "movedUp", label: "Moved up" },
  { value: "notRated", label: "Not rated" },
];

// ?show= on the Skills tab.
export function parseSkillFilter(value: string | string[] | undefined): SkillFilter {
  const raw = Array.isArray(value) ? value[0] : value;
  return SKILL_FILTERS.find((filter) => filter.value === raw)?.value ?? "all";
}

export function skillFilterHref(swimmerId: string, filter: SkillFilter): string {
  return `${swimmerTabHref(swimmerId, "skills")}&show=${filter}`;
}

// How many evaluations the heatmap shows before "Show older evaluations".
export const RECENT_COLUMNS = 6;
export const RECENT_COLUMNS_PHONE = 4;

export function latestSession(skill: SkillInsightSkill) {
  return skill.sessions[skill.sessions.length - 1];
}

// The same rule as "Skills rated": no concept doesn't count.
export function isRated(skill: SkillInsightSkill): boolean {
  return isRatedGrade(skill.currentGrade);
}

// "All" means every rated skill. The unrated ones have their own filter.
export function matchesFilter(skill: SkillInsightSkill, filter: SkillFilter): boolean {
  switch (filter) {
    case "all":
      return isRated(skill);
    case "notRated":
      return !isRated(skill);
    case "movedUp":
      return latestSession(skill)?.change === "up";
    default:
      return skill.status?.kind === filter;
  }
}

// The skills a filter picks from. A start has no status of its own, so the
// status filters also look at its parts, under their full name. The other
// filters count the start itself, and its parts would count it twice.
export function skillsForFilter(
  skills: SkillInsightSkill[],
  filter: SkillFilter,
): SkillInsightSkill[] {
  const grouped = skills.filter((skill) => skill.groupSlugs.length > 0);
  if (filter !== "slipped" && filter !== "holding" && filter !== "waiting") return grouped;
  const startSlugs = new Set(
    grouped.filter((skill) => skill.isComposite).map((skill) => skill.slug),
  );
  const startParts = skills
    .filter((skill) => skill.groupSlugs.length === 0 && startSlugs.has(skill.parentSlug ?? ""))
    .map((part) => ({ ...part, name: skillDisplayName(part) }));
  return [...grouped, ...startParts];
}

export function countByFilter(skills: SkillInsightSkill[]): Record<SkillFilter, number> {
  const counts = { all: 0, slipped: 0, holding: 0, waiting: 0, movedUp: 0, notRated: 0 };
  for (const { value } of SKILL_FILTERS) {
    counts[value] = skillsForFilter(skills, value).filter((skill) =>
      matchesFilter(skill, value),
    ).length;
  }
  return counts;
}

// The group's skills in the order the evaluate screen lists them, with any
// parts of a start right after it.
export function skillsInGroup(
  group: SkillInsightGroup,
  skills: SkillInsightSkill[],
): SkillInsightSkill[] {
  const bySlug = new Map(skills.map((skill) => [skill.slug, skill]));
  return group.skillSlugs.flatMap((slug) => {
    const skill = bySlug.get(slug);
    const parts = skills.filter((entry) => entry.groupSlugs.length === 0 && entry.parentSlug === slug);
    return skill ? [skill, ...parts] : parts;
  });
}

// Evaluations that rated at least one of these skills, oldest first.
export function evaluationsFor(
  skills: SkillInsightSkill[],
  evaluations: SkillInsightEvaluation[],
): SkillInsightEvaluation[] {
  const sessionIds = new Set(
    skills.flatMap((skill) => skill.sessions.map((session) => session.sessionId)),
  );
  return evaluations.filter((evaluation) => sessionIds.has(evaluation.sessionId));
}

// Levels gained or lost since the first rating. Null with fewer than two.
export function changeSinceFirst(skill: SkillInsightSkill): number | null {
  if (skill.sessions.length < 2) return null;
  const first = gradeRank(skill.sessions[0]!.grade);
  const latest = gradeRank(latestSession(skill)!.grade);
  return first === null || latest === null ? null : latest - first;
}

export function formatChange(change: number): string {
  if (change === 0) return "0";
  return change > 0 ? `+${change}` : `-${Math.abs(change)}`;
}

export function changeTone(change: number | null): string {
  if (change === null || change === 0) return "text-text-secondary";
  return change > 0 ? "text-success" : "text-danger";
}

export interface PacedSkill {
  skill: SkillInsightSkill;
  pace: SkillPace;
}

export function skillsByPace(skills: SkillInsightSkill[]): PacedSkill[] {
  return skills
    .flatMap((skill) => {
      const pace = skillPace(skill.sessions);
      return pace === null ? [] : [{ skill, pace }];
    })
    .sort((entryA, entryB) => entryB.pace.levelsPerEvaluation - entryA.pace.levelsPerEvaluation);
}

const UNIT_LABEL: Record<MeasurementUnit, string> = {
  seconds: "s",
  feet: "ft",
  stroke_count: "strokes per length",
  stroke_cycles_per_minute: "cycles per minute",
  kicks_per_minute: "kicks per minute",
};

export function formatMeasurement(measurement: { value: number; unit: MeasurementUnit }): string {
  return `${measurement.value} ${UNIT_LABEL[measurement.unit]}`;
}

export function measurementUnitLabel(unit: MeasurementUnit): string {
  return UNIT_LABEL[unit];
}

// What fits in a heatmap square.
export function shortGrade(grade: SkillGrade): string {
  if (grade === "not_legal") return "NL";
  if (grade === "no_concept") return "NC";
  return grade === null ? "" : String(grade);
}
