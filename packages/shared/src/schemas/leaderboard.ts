import { z } from "zod";
import { SexSchema } from "./swimmer";
import { SwimStrokeSchema, CourseSchema } from "./meets";
import { AgeGroupSchema } from "../lib/ageGroup";

export type { AgeGroup } from "../lib/ageGroup";
export { AgeGroupSchema };

export const MotivationalStandardNameSchema = z.enum(["B", "BB", "A", "AA", "AAA", "AAAA"]);
export type MotivationalStandardName = z.infer<typeof MotivationalStandardNameSchema>;

// Minimum swimmers in one event list before the list qualifies for a public leaderboard. Enforced on
// the API side so small groups never travel to the browser. Coach endpoints
// ignore this threshold.
export const MIN_SWIMMERS_PER_EVENT_LIST = 3;

// Identifiers for the three public boards.
export const LeaderboardBoardIdSchema = z.enum(["club", "isl", "master"]);
export type LeaderboardBoardId = z.infer<typeof LeaderboardBoardIdSchema>;

// GET /leaderboard/summary — tells the homepage, landing page, and nav which
// boards currently have at least one qualifying event list.
export const LeaderboardSummarySchema = z.object({
  qualifying: z.array(LeaderboardBoardIdSchema),
});
export type LeaderboardSummary = z.infer<typeof LeaderboardSummarySchema>;

export const LeaderboardQuerySchema = z.object({
  eventDistance: z.coerce.number().int().positive().optional(),
  eventStroke: SwimStrokeSchema.optional(),
  course: CourseSchema.optional(),
  ageGroup: AgeGroupSchema.optional(),
  sex: SexSchema.optional(),
});
export type LeaderboardQuery = z.infer<typeof LeaderboardQuerySchema>;

export const PublicBoardRowSchema = z.object({
  firstName: z.string(),
  lastInitial: z.string(),
  ageGroup: AgeGroupSchema,
  sex: SexSchema,
  time: z.string(),
  eventDistance: z.number().int(),
  eventStroke: SwimStrokeSchema,
  course: CourseSchema,
  rank: z.number().int(),
});
export type PublicBoardRow = z.infer<typeof PublicBoardRowSchema>;

// ADR 023 (decided): standards are optional. A master-board row carries a
// standard when one is defined and the PB meets its cut, null otherwise.
export const PublicMasterRowSchema = PublicBoardRowSchema.extend({
  standard: MotivationalStandardNameSchema.nullable(),
});
export type PublicMasterRow = z.infer<typeof PublicMasterRowSchema>;

export const PublicBoardResponseSchema = z.object({
  rows: z.array(PublicBoardRowSchema),
});
export type PublicBoardResponse = z.infer<typeof PublicBoardResponseSchema>;

export const PublicMasterResponseSchema = z.object({
  rows: z.array(PublicMasterRowSchema),
});
export type PublicMasterResponse = z.infer<typeof PublicMasterResponseSchema>;

export const CoachBoardRowSchema = z.object({
  firstName: z.string(),
  lastName: z.string(),
  ageGroup: AgeGroupSchema,
  sex: SexSchema,
  time: z.string(),
  eventDistance: z.number().int(),
  eventStroke: SwimStrokeSchema,
  course: CourseSchema,
  rank: z.number().int(),
});
export type CoachBoardRow = z.infer<typeof CoachBoardRowSchema>;

export const CoachMasterRowSchema = CoachBoardRowSchema.extend({
  standard: MotivationalStandardNameSchema,
});
export type CoachMasterRow = z.infer<typeof CoachMasterRowSchema>;

export const CoachBoardResponseSchema = z.object({
  rows: z.array(CoachBoardRowSchema),
});
export type CoachBoardResponse = z.infer<typeof CoachBoardResponseSchema>;

export const CoachMasterResponseSchema = z.object({
  standardsAvailable: z.boolean(),
  rows: z.array(CoachMasterRowSchema),
});
export type CoachMasterResponse = z.infer<typeof CoachMasterResponseSchema>;

// ── Leaderboard lists ─────────────────────────────────────────────────────────

// Percentages are rounded to one decimal on the server.
export const PublicLeaderboardRowSchema = z
  .object({
    rank: z.number().int().positive(),
    firstName: z.string(),
    lastInitial: z.string().max(1),
    ageGroup: AgeGroupSchema,
    sex: SexSchema,
    time: z.string(),
    cut: MotivationalStandardNameSchema.nullable(),
    percentPastCut: z.number().nullable(),
    percentToFirstCut: z.number().nullable(),
    lanePosition: z.number().min(0).max(1),
  })
  .strict();
export type PublicLeaderboardRow = z.infer<typeof PublicLeaderboardRowSchema>;

// Exact age and meet name are coach-only. The public consent text promises
// families an age group and meet times, nothing more.
export const CoachLeaderboardRowSchema = PublicLeaderboardRowSchema.extend({
  age: z.number().int().nonnegative(),
  meetName: z.string().nullable(),
}).strict();
export type CoachLeaderboardRow = z.infer<typeof CoachLeaderboardRowSchema>;

export const LeaderboardGroupSchema = z
  .object({ sex: SexSchema, ageGroup: AgeGroupSchema })
  .strict();
export type LeaderboardGroup = z.infer<typeof LeaderboardGroupSchema>;

const LeaderboardListKeySchema = z
  .object({
    course: CourseSchema,
    eventDistance: z.number().int().positive(),
    eventStroke: SwimStrokeSchema,
    // Null on boards that mix every age.
    group: LeaderboardGroupSchema.nullable(),
  })
  .strict();

export const PublicLeaderboardListSchema = LeaderboardListKeySchema.extend({
  hasFlags: z.boolean(),
  rows: z.array(PublicLeaderboardRowSchema).min(MIN_SWIMMERS_PER_EVENT_LIST),
}).strict();
export type PublicLeaderboardList = z.infer<typeof PublicLeaderboardListSchema>;

export const CoachLeaderboardListSchema = LeaderboardListKeySchema.extend({
  hasFlags: z.boolean(),
  rows: z.array(CoachLeaderboardRowSchema).min(MIN_SWIMMERS_PER_EVENT_LIST),
}).strict();
export type CoachLeaderboardList = z.infer<typeof CoachLeaderboardListSchema>;

// GET /leaderboard/boards. Only boards with at least one public list appear.
export const PublicLeaderboardBoardsResponseSchema = z
  .object({
    boards: z.array(
      z
        .object({ id: LeaderboardBoardIdSchema, lists: z.array(PublicLeaderboardListSchema) })
        .strict(),
    ),
  })
  .strict();
export type PublicLeaderboardBoardsResponse = z.infer<
  typeof PublicLeaderboardBoardsResponseSchema
>;

// A list still short of the minimum. Carries a count, never names.
export const NotPublicListSchema = LeaderboardListKeySchema.extend({
  boardId: LeaderboardBoardIdSchema,
  swimmerCount: z
    .number()
    .int()
    .positive()
    .max(MIN_SWIMMERS_PER_EVENT_LIST - 1),
}).strict();
export type NotPublicList = z.infer<typeof NotPublicListSchema>;

// GET /coach/leaderboard/boards. The same public lists, plus the ones the
// public never sees.
export const CoachLeaderboardBoardsResponseSchema = z
  .object({
    boards: z.array(
      z
        .object({ id: LeaderboardBoardIdSchema, lists: z.array(CoachLeaderboardListSchema) })
        .strict(),
    ),
    notPublic: z.array(NotPublicListSchema),
  })
  .strict();
export type CoachLeaderboardBoardsResponse = z.infer<typeof CoachLeaderboardBoardsResponseSchema>;
