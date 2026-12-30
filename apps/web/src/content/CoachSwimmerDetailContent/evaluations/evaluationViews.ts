import {
  gradeRank,
  type EvaluationContext,
  type EvaluationDraft,
  type EvaluationToFinish,
  type SkillChange,
  type SkillInsightEvaluation,
  type SkillInsightSession,
  type SkillInsightSkill,
} from "@swim-app/shared";

export interface RatedSkill {
  skill: SkillInsightSkill;
  session: SkillInsightSession;
}

export interface EvaluationSummary {
  evaluation: SkillInsightEvaluation;
  ratings: RatedSkill[];
  counts: Record<SkillChange, number>;
  correctedCount: number;
  // "First evaluation", "First Fundamentals evaluation", or null.
  firstLabel: string | null;
  isLatest: boolean;
}

export interface MonthGroup {
  // "2026-12"
  month: string;
  summaries: EvaluationSummary[];
}

export interface DraftToFinish {
  draft: EvaluationDraft;
  ratedCount: number;
  totalCount: number;
}

export type ContextFilter = "all" | EvaluationContext;

// The list opens with whole months until it has at least this many.
export const MIN_VISIBLE_EVALUATIONS = 7;

const CHANGE_ORDER: SkillChange[] = ["up", "slipped", "same", "new"];

// Newest first. Starts are left out because their parts are already listed.
export function summarizeEvaluations(
  evaluations: SkillInsightEvaluation[],
  skills: SkillInsightSkill[],
): EvaluationSummary[] {
  const seenGroups = new Set<string>();
  const summaries = evaluations.map((evaluation, index) => {
    const ratings = skills
      .filter((skill) => !skill.isComposite)
      .flatMap((skill) => {
        const session = skill.sessions.find((entry) => entry.sessionId === evaluation.sessionId);
        return session ? [{ skill, session }] : [];
      })
      .sort(
        (ratedA, ratedB) =>
          CHANGE_ORDER.indexOf(ratedA.session.change) - CHANGE_ORDER.indexOf(ratedB.session.change),
      );
    const isFirstOfGroup = !seenGroups.has(evaluation.groupSlug);
    seenGroups.add(evaluation.groupSlug);
    const countChange = (change: SkillChange) =>
      ratings.filter(({ session }) => session.change === change).length;
    return {
      evaluation,
      ratings,
      counts: {
        up: countChange("up"),
        slipped: countChange("slipped"),
        same: countChange("same"),
        new: countChange("new"),
      },
      correctedCount: ratings.filter(({ session }) => session.correction !== null).length,
      firstLabel: firstEvaluationLabel(evaluation, index === 0, isFirstOfGroup),
      isLatest: index === evaluations.length - 1,
    };
  });
  return summaries.reverse();
}

function firstEvaluationLabel(
  evaluation: SkillInsightEvaluation,
  isFirst: boolean,
  isFirstOfGroup: boolean,
): string | null {
  if (isFirst) return "First evaluation";
  return isFirstOfGroup ? `First ${evaluation.groupName} evaluation` : null;
}

export function filterEvaluations(
  summaries: EvaluationSummary[],
  context: ContextFilter,
  groupSlug: string,
): EvaluationSummary[] {
  return summaries.filter(
    ({ evaluation }) =>
      (context === "all" || evaluation.context === context) &&
      (groupSlug === "all" || evaluation.groupSlug === groupSlug),
  );
}

// Expects newest first and keeps that order.
export function groupByMonth(summaries: EvaluationSummary[]): MonthGroup[] {
  const groups: MonthGroup[] = [];
  for (const summary of summaries) {
    const month = summary.evaluation.sessionDate.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last?.month === month) last.summaries.push(summary);
    else groups.push({ month, summaries: [summary] });
  }
  return groups;
}

// Whole months only, so a month's count always matches the rows under it.
export function visibleMonths(groups: MonthGroup[], minimum: number): MonthGroup[] {
  const visible: MonthGroup[] = [];
  let shown = 0;
  for (const group of groups) {
    if (shown >= minimum) break;
    visible.push(group);
    shown += group.summaries.length;
  }
  return visible;
}

// The one date every rating was compared with, or null when they differ.
export function comparedWithDate(ratings: RatedSkill[]): string | null {
  const dates = new Set(
    ratings.flatMap(({ session }) => session.previousSessionDate ?? []),
  );
  return dates.size === 1 ? [...dates][0]! : null;
}

// "Up 2", "Slipped", "Same", or "New" for a first rating in that context.
export function changeWord(session: SkillInsightSession): string {
  switch (session.change) {
    case "up": {
      const from = gradeRank(session.previousGrade) ?? 0;
      return `Up ${(gradeRank(session.grade) ?? 0) - from}`;
    }
    case "slipped":
      return "Slipped";
    case "same":
      return "Same";
    case "new":
      return "New";
  }
}

// Whole calendar days between two dates with no time.
export function daysBetween(fromDate: string, toDate: string): number {
  return Math.round((Date.parse(toDate) - Date.parse(fromDate)) / 86_400_000);
}

// Counts the way the evaluate screen does: a start counts once all of its parts
// are rated, unless one of them is not legal.
export function draftProgress(draft: EvaluationDraft, skills: SkillInsightSkill[]): DraftToFinish {
  const entriesFor = (skill: SkillInsightSkill) =>
    [skill.skillId, `${skill.skillId}:left`, `${skill.skillId}:right`]
      .flatMap((key) => draft.payload[key] ?? [])
      .filter(
        (entry) =>
          entry.grade !== null ||
          entry.noConcept ||
          entry.notLegal ||
          entry.measurementValue !== "",
      );
  const isRated = (skill: SkillInsightSkill): boolean => {
    if (!skill.isComposite) return entriesFor(skill).length > 0;
    const parts = skills.filter((part) => part.parentSlug === skill.slug).map(entriesFor);
    if (parts.some((entries) => entries.some((entry) => entry.notLegal))) return true;
    return (
      parts.length > 0 &&
      parts.every((entries) => entries.length > 0) &&
      parts.some((entries) => entries.some((entry) => !entry.noConcept))
    );
  };
  const groupSkills = skills.filter((skill) => skill.groupSlugs.includes(draft.screenSlug));
  return {
    draft,
    ratedCount: groupSkills.filter(isRated).length,
    totalCount: groupSkills.length,
  };
}

// A lesson whose evaluation is already started shows once, as the draft.
export function lessonsWithoutDraft(
  lessons: EvaluationToFinish[],
  drafts: EvaluationDraft[],
): EvaluationToFinish[] {
  const draftLessonIds = new Set(drafts.map((draft) => draft.lessonId));
  return lessons.filter((lesson) => !draftLessonIds.has(lesson.lessonId));
}
