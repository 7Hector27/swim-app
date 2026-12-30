import { z } from "zod";

import { CourseSchema, SwimStrokeSchema } from "./meets";
import { StandardSetKindSchema } from "./standards";

// GET /coach/swimmers/:id/achievements. Coach-only. Everything here is worked
// out from swims, evaluations and lessons; nothing is stored.

export const AchievementEventSchema = z.object({
  eventDistance: z.number().int().positive(),
  eventStroke: SwimStrokeSchema,
  course: CourseSchema,
});
export type AchievementEvent = z.infer<typeof AchievementEventSchema>;

const EarnedBaseSchema = z.object({
  // Los Angeles date.
  earnedOn: z.string().date(),
});

export const EarnedAchievementSchema = z.discriminatedUnion("type", [
  EarnedBaseSchema.extend({
    type: z.literal("personal_bests"),
    meetName: z.string(),
    events: z.array(AchievementEventSchema).min(2),
  }),
  EarnedBaseSchema.extend({
    // The first time any event reached this level.
    type: z.literal("first_cut"),
    levelName: z.string(),
    event: AchievementEventSchema,
    timeHundredths: z.number().int(),
    meetName: z.string().nullable(),
  }),
  EarnedBaseSchema.extend({
    type: z.literal("qualifying_time"),
    // The meet it qualifies for, like "ISL Champs".
    levelName: z.string(),
    // Events that qualified for the first time at this meet.
    events: z.array(AchievementEventSchema).min(1),
    meetName: z.string().nullable(),
  }),
  EarnedBaseSchema.extend({
    type: z.literal("legal_start"),
    startName: z.string(),
    partCount: z.number().int().positive(),
  }),
  EarnedBaseSchema.extend({
    type: z.literal("skill_level"),
    skillName: z.string(),
    parentName: z.string().nullable(),
    level: z.number().int(),
    levelLabel: z.string(),
    fromLabel: z.string(),
    groupName: z.string(),
  }),
  EarnedBaseSchema.extend({
    type: z.literal("group_level"),
    groupName: z.string(),
    levelLabel: z.string(),
    skillCount: z.number().int().positive(),
  }),
  EarnedBaseSchema.extend({
    type: z.literal("first_evaluation"),
    groupName: z.string(),
  }),
  EarnedBaseSchema.extend({
    type: z.literal("lessons"),
    count: z.number().int().positive(),
  }),
]);
export type EarnedAchievement = z.infer<typeof EarnedAchievementSchema>;

const GoalBaseSchema = z.object({
  // How far along, for the bar. 0 to 1, never quite there.
  progress: z.number().min(0).max(1),
});

export const CutGoalSchema = GoalBaseSchema.extend({
  type: z.literal("cut"),
  setKind: StandardSetKindSchema,
  setName: z.string(),
  levelName: z.string(),
  // No event has reached this level yet.
  isFirst: z.boolean(),
  event: AchievementEventSchema,
  bestHundredths: z.number().int(),
  cutHundredths: z.number().int(),
  secondsToGo: z.number(),
  // The cut already made in this event.
  previous: z.object({ levelName: z.string(), cutHundredths: z.number().int() }).nullable(),
});
export type CutGoal = z.infer<typeof CutGoalSchema>;

export const AchievementGoalSchema = z.discriminatedUnion("type", [
  CutGoalSchema,
  GoalBaseSchema.extend({
    type: z.literal("legal_start"),
    startName: z.string(),
    legalCount: z.number().int(),
    partCount: z.number().int().positive(),
    remaining: z.array(z.string()),
  }),
  GoalBaseSchema.extend({
    type: z.literal("group_level"),
    groupName: z.string(),
    levelLabel: z.string(),
    reachedCount: z.number().int(),
    skillCount: z.number().int().positive(),
    remaining: z.array(z.string()),
  }),
  GoalBaseSchema.extend({
    type: z.literal("lessons"),
    count: z.number().int(),
    target: z.number().int().positive(),
  }),
]);
export type AchievementGoal = z.infer<typeof AchievementGoalSchema>;

export const AchievementsResponseSchema = z.object({
  // The one goal closest to earning. Null when nothing is under way.
  closest: AchievementGoalSchema.nullable(),
  // Closest first, without the one above.
  upNext: z.array(AchievementGoalSchema),
  // Newest first.
  earned: z.array(EarnedAchievementSchema),
});
export type AchievementsResponse = z.infer<typeof AchievementsResponseSchema>;
