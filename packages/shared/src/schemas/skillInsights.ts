import { z } from "zod";

import { SkillGradeSchema } from "../lib/dependencyMap";
import { SkillSessionSchema, SkillStatusSchema } from "../lib/skillStatus";
import { StartGradeResultSchema } from "../lib/startGrade";
import {
  CapacityUnitSchema,
  EvaluationContextSchema,
  MeasurementUnitSchema,
  SeasonSummarySchema,
} from "./evaluations";

// GET /coach/swimmers/:id/skill-insights. Coach-only: it carries fault tags and
// rating notes, so no parent route may ever return any part of it.

export const SkillInsightLevelSchema = z.object({
  level: z.number().int().min(1).max(5),
  label: z.string(),
  meaning: z.string(),
});
export type SkillInsightLevel = z.infer<typeof SkillInsightLevelSchema>;

export const SkillInsightEvaluationSchema = z.object({
  sessionId: z.string().uuid(),
  sessionDate: z.string().date(),
  context: EvaluationContextSchema,
  groupSlug: z.string(),
  groupName: z.string(),
  coachingPriority: z.string().nullable(),
});
export type SkillInsightEvaluation = z.infer<typeof SkillInsightEvaluationSchema>;

export const SkillInsightSessionSchema = SkillSessionSchema.extend({
  // What was tapped for each side. Null for a side that wasn't rated, and for
  // every skill that isn't rated per side.
  leftGrade: SkillGradeSchema,
  rightGrade: SkillGradeSchema,
  measurement: z.object({ value: z.number(), unit: MeasurementUnitSchema }).nullable(),
  capacity: z.object({ value: z.number(), unit: CapacityUnitSchema }).nullable(),
  faultTags: z.array(z.string()),
  notes: z.array(z.string()),
  // Set when a rating in this session was corrected afterwards (ADR 032).
  correction: z
    .object({ correctedOn: z.string().date(), previousGrade: SkillGradeSchema })
    .nullable(),
});
export type SkillInsightSession = z.infer<typeof SkillInsightSessionSchema>;

export const SkillInsightSkillSchema = z.object({
  skillId: z.string().uuid(),
  slug: z.string(),
  name: z.string(),
  // The start this skill is a part of, if any.
  parentSlug: z.string().nullable(),
  parentName: z.string().nullable(),
  // A start graded from its parts. It has no status of its own: its parts do.
  isComposite: z.boolean(),
  ratedPerSide: z.boolean(),
  groupSlugs: z.array(z.string()),
  currentGrade: SkillGradeSchema,
  // Oldest first, every rated session, no cap.
  sessions: z.array(SkillInsightSessionSchema),
  status: SkillStatusSchema.nullable(),
  // Name of the skill a "waiting" status points at.
  waitingOnName: z.string().nullable(),
  builtOn: z.array(z.object({ slug: z.string(), name: z.string(), grade: SkillGradeSchema })),
  nextLevel: z.object({ level: z.number().int(), text: z.string() }).nullable(),
  measurementDirection: z.enum(["higher_better", "lower_better"]).nullable(),
});
export type SkillInsightSkill = z.infer<typeof SkillInsightSkillSchema>;

export const SkillInsightGroupSchema = z.object({
  slug: z.string(),
  name: z.string(),
  // In the order the evaluate screen lists them.
  skillSlugs: z.array(z.string()),
  ratedCount: z.number().int().nonnegative(),
  totalCount: z.number().int().nonnegative(),
  average: z.number().nullable(),
  // The average right after the group's first rated evaluation.
  firstAverage: z.number().nullable(),
  // The skills rated in both the group's first and latest evaluations: their
  // average in each. Null when there are none.
  ratedInBoth: z.object({ firstAverage: z.number(), latestAverage: z.number() }).nullable(),
  evaluationCount: z.number().int().nonnegative(),
});
export type SkillInsightGroup = z.infer<typeof SkillInsightGroupSchema>;

export const SkillInsightStartSchema = z.object({
  slug: z.string(),
  name: z.string(),
  grade: StartGradeResultSchema,
  // Before rounding down. Null unless the start is graded.
  average: z.number().nullable(),
  componentSlugs: z.array(z.string()),
  lastRatedOn: z.string().date().nullable(),
});
export type SkillInsightStart = z.infer<typeof SkillInsightStartSchema>;

export const SkillInsightsResponseSchema = z.object({
  levels: z.array(SkillInsightLevelSchema),
  // Every evaluation that still counts, oldest first.
  evaluations: z.array(SkillInsightEvaluationSchema),
  groups: z.array(SkillInsightGroupSchema),
  skills: z.array(SkillInsightSkillSchema),
  starts: z.array(SkillInsightStartSchema),
  // What to work on next, most urgent first. Ranked by the same rule the
  // family's page uses.
  nextSkillSlugs: z.array(z.string()),
  season: SeasonSummarySchema.nullable(),
  // The one count of rated skills: each skill once, even when it sits in several
  // groups, and a start as one skill instead of its parts. The season counts and
  // levelCounts cover the same skills.
  ratedSkillCount: z.number().int().nonnegative(),
  totalSkillCount: z.number().int().nonnegative(),
  // How many of the rated skills are at each grade, lowest first. Adds up to
  // ratedSkillCount.
  levelCounts: z.array(
    z.object({ grade: SkillGradeSchema, count: z.number().int().positive() }),
  ),
});
export type SkillInsightsResponse = z.infer<typeof SkillInsightsResponseSchema>;
