import { z } from "zod";

import { LeagueSchema } from "./registration";

export const SwimStrokeSchema = z.enum(["free", "back", "breast", "fly", "im"]);
export type SwimStroke = z.infer<typeof SwimStrokeSchema>;

export const CourseSchema = z.enum(["scy", "scm", "lcm"]);
export type Course = z.infer<typeof CourseSchema>;

// Historical values persisted in the DB. New rows are always `"meet"`; the
// `"practice"` value is retained in the enum only so existing rows parse. See
// docs/decisions/0045-drop-practice-swim-type.md.
export const SwimTypeSchema = z.enum(["meet", "practice"]);
export type SwimType = z.infer<typeof SwimTypeSchema>;

// Reasonable cap: 99:59.99 — longer than any swim event in existence. Keeps
// typos and negative overflow out of the ledger.
export const MAX_SWIM_HUNDREDTHS = 99 * 6000 + 59 * 100 + 99;

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// ── Meets ─────────────────────────────────────────────────────────────────────

export const MeetResponseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  startDate: z.string(),
  endDate: z.string(),
  course: CourseSchema,
  standardSetId: z.string().uuid(),
  swimCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MeetResponse = z.infer<typeof MeetResponseSchema>;

// GET /coach/meets rows. Counts follow the same rules as the results page.
// `swimmerCount` is everyone on the meet's list plus anyone with a swim;
// `enteredCount` is how many of them have at least one swim.
export const MeetListItemSchema = MeetResponseSchema.extend({
  standardSetName: z.string(),
  pbCount: z.number().int().nonnegative(),
  newCutCount: z.number().int().nonnegative(),
  // First time in that event and course. Not counted as PBs.
  firstSwimCount: z.number().int().nonnegative(),
  dqCount: z.number().int().nonnegative(),
  swimmerCount: z.number().int().nonnegative(),
  enteredCount: z.number().int().nonnegative(),
});
export type MeetListItem = z.infer<typeof MeetListItemSchema>;

// GET /coach/meet-groups. The "Add a group" buttons on the new-meet form:
// who is registered in each league right now.
export const MeetGroupSchema = z.object({
  league: LeagueSchema,
  swimmerIds: z.array(z.string().uuid()),
});
export type MeetGroup = z.infer<typeof MeetGroupSchema>;

export const MeetGroupsResponseSchema = z.object({ groups: z.array(MeetGroupSchema) });
export type MeetGroupsResponse = z.infer<typeof MeetGroupsResponseSchema>;

// `endDate` is optional on create; server defaults to `startDate` so a
// single-day meet needs only one date from the client. `entries` is the
// initial who's-swimming list (deduped server-side); empty or omitted leaves
// the meet with no entries. `standardSetId` picks which standards set the
// meet renders chips against; omitted → server defaults to the active
// 'usa-swimming' set on `startDate`, so inline-create flows keep working.
export const CreateMeetBodySchema = z
  .object({
    name: z.string().min(1),
    startDate: IsoDate,
    endDate: IsoDate.optional(),
    course: CourseSchema,
    standardSetId: z.string().uuid().optional(),
    entries: z.array(z.string().uuid()).optional(),
  })
  .refine(
    (body) => body.endDate === undefined || body.endDate >= body.startDate,
    { message: "end_date_before_start", path: ["endDate"] },
  );
export type CreateMeetBody = z.infer<typeof CreateMeetBodySchema>;

// ── Meet swims ────────────────────────────────────────────────────────────────

export const MeetSwimResponseSchema = z.object({
  id: z.string().uuid(),
  swimmerId: z.string().uuid(),
  swimType: SwimTypeSchema,
  meetId: z.string().uuid().nullable().optional(),
  meetName: z.string().nullable().optional(),
  meetStartDate: z.string().nullable().optional(),
  eventDistance: z.number().int().positive(),
  eventStroke: SwimStrokeSchema,
  course: CourseSchema,
  // Null when the swim is a DQ (coach may record no measured time).
  timeHundredths: z.number().int().nullable(),
  // "DQ" when disqualified without a time, otherwise "M:SS.HH" or "SS.HH".
  timeString: z.string(),
  isDq: z.boolean(),
  swumOn: z.string(),
  createdAt: z.string(),
});
export type MeetSwimResponse = z.infer<typeof MeetSwimResponseSchema>;

// All new swims belong to a meet. `swimType` is implicit (`"meet"`) and no
// longer part of the request body — see ADR 0045. `timeString` is required
// unless `isDq` is true.
export const CreateMeetSwimBodySchema = z
  .object({
    meetId: z.string().uuid(),
    eventDistance: z.number().int().positive(),
    eventStroke: SwimStrokeSchema,
    course: CourseSchema,
    timeString: z.string().min(1).optional(),
    isDq: z.boolean().optional(),
    swumOn: IsoDate,
  })
  .refine(
    (body) => body.isDq === true || (body.timeString !== undefined && body.timeString.length > 0),
    { message: "time_required_unless_dq", path: ["timeString"] },
  );
export type CreateMeetSwimBody = z.infer<typeof CreateMeetSwimBodySchema>;

// Batch create — POST /coach/meets/:id/swims. Every row is validated and
// inserted in one transaction; a single failing row rolls the whole batch
// back.
export const CreateMeetSwimsBatchRowSchema = z
  .object({
    swimmerId: z.string().uuid(),
    eventDistance: z.number().int().positive(),
    eventStroke: SwimStrokeSchema,
    course: CourseSchema,
    timeString: z.string().min(1).optional(),
    isDq: z.boolean().optional(),
    swumOn: IsoDate,
  })
  .refine(
    (row) => row.isDq === true || (row.timeString !== undefined && row.timeString.length > 0),
    { message: "time_required_unless_dq", path: ["timeString"] },
  );
export type CreateMeetSwimsBatchRow = z.infer<typeof CreateMeetSwimsBatchRowSchema>;

export const CreateMeetSwimsBatchBodySchema = z.object({
  rows: z.array(CreateMeetSwimsBatchRowSchema).min(1),
});
export type CreateMeetSwimsBatchBody = z.infer<typeof CreateMeetSwimsBatchBodySchema>;

// When the batch fails validation, the response lists one error per failing
// row (keyed by its index in the submitted array). No rows are persisted.
export const BatchRowErrorSchema = z.object({
  index: z.number().int().nonnegative(),
  error: z.string(),
});
export type BatchRowError = z.infer<typeof BatchRowErrorSchema>;

export const CreateMeetSwimsBatchErrorSchema = z.object({
  error: z.literal("batch_validation_failed"),
  rowErrors: z.array(BatchRowErrorSchema),
});
export type CreateMeetSwimsBatchError = z.infer<typeof CreateMeetSwimsBatchErrorSchema>;

export const PatchMeetSwimBodySchema = z
  .object({
    timeString: z.string().min(1).optional(),
    swumOn: IsoDate.optional(),
    eventDistance: z.number().int().positive().optional(),
    eventStroke: SwimStrokeSchema.optional(),
    isDq: z.boolean().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "at least one field required",
  });
export type PatchMeetSwimBody = z.infer<typeof PatchMeetSwimBodySchema>;

// ── Meet with swims (GET /coach/meets/:id) ────────────────────────────────────

// Swim shape for the meet-detail endpoint. Includes swimmer identity so the
// coach UI can group results by event + show who swam what.
export const MeetDetailSwimResponseSchema = z.object({
  id: z.string().uuid(),
  swimmerId: z.string().uuid(),
  swimmerFirstName: z.string(),
  swimmerLastName: z.string(),
  swimType: SwimTypeSchema,
  meetId: z.string().uuid().nullable().optional(),
  meetName: z.string().nullable().optional(),
  meetStartDate: z.string().nullable().optional(),
  eventDistance: z.number().int().positive(),
  eventStroke: SwimStrokeSchema,
  course: CourseSchema,
  timeHundredths: z.number().int().nullable(),
  timeString: z.string(),
  isDq: z.boolean(),
  swumOn: z.string(),
  createdAt: z.string(),
});
export type MeetDetailSwimResponse = z.infer<typeof MeetDetailSwimResponseSchema>;

export const MeetWithSwimsResponseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  startDate: z.string(),
  endDate: z.string(),
  course: CourseSchema,
  standardSetId: z.string().uuid(),
  createdAt: z.string(),
  updatedAt: z.string(),
  swims: z.array(MeetDetailSwimResponseSchema),
});
export type MeetWithSwimsResponse = z.infer<typeof MeetWithSwimsResponseSchema>;

// PATCH /coach/meets/:id — edit header fields. The end-after-start check
// lives on the server, which can compare against the stored dates when only
// one bound is in the patch. A client-side refinement here would miss the
// single-field case and give a false sense of coverage.
export const PatchMeetBodySchema = z
  .object({
    name: z.string().min(1).optional(),
    startDate: IsoDate.optional(),
    endDate: IsoDate.optional(),
    course: CourseSchema.optional(),
    standardSetId: z.string().uuid().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "at least one field required",
  });
export type PatchMeetBody = z.infer<typeof PatchMeetBodySchema>;

// ── Personal best ─────────────────────────────────────────────────────────────

// PBs are always non-DQ by construction (DQs can't set a best time), so the
// time is never null.
export const PersonalBestSchema = z.object({
  eventDistance: z.number().int().positive(),
  eventStroke: SwimStrokeSchema,
  course: CourseSchema,
  timeHundredths: z.number().int(),
  timeString: z.string(),
  swimId: z.string().uuid(),
});
export type PersonalBest = z.infer<typeof PersonalBestSchema>;

export const MeetSwimsResponseSchema = z.object({
  swims: z.array(MeetSwimResponseSchema),
  personalBests: z.array(PersonalBestSchema),
});
export type MeetSwimsResponse = z.infer<typeof MeetSwimsResponseSchema>;

// Per-swimmer PBs, returned in one shot by GET /coach/swimmer-bests. Powers
// the meet-detail entry form: for each pending row, the UI needs the
// swimmer's current best in that (event, stroke, course) to decide whether
// to show "new best — X.XX faster", "first time", or the 20% warning.
export const SwimmerBestsRowSchema = z.object({
  swimmerId: z.string().uuid(),
  personalBests: z.array(PersonalBestSchema),
});
export type SwimmerBestsRow = z.infer<typeof SwimmerBestsRowSchema>;

export const SwimmerBestsResponseSchema = z.object({
  rows: z.array(SwimmerBestsRowSchema),
});
export type SwimmerBestsResponse = z.infer<typeof SwimmerBestsResponseSchema>;

// ── Parent personal best ──────────────────────────────────────────────────────

// Parent-facing personal best: same best-time logic as the coach side, with
// the meet date and name joined on so parents can see where a PB was swum.
// Practice swims and DQs are excluded, so time is always non-null.
export const ParentPersonalBestSchema = z.object({
  eventDistance: z.number().int().positive(),
  eventStroke: SwimStrokeSchema,
  course: CourseSchema,
  timeHundredths: z.number().int(),
  timeString: z.string(),
  meetStartDate: IsoDate.nullable(),
  meetName: z.string().nullable(),
});
export type ParentPersonalBest = z.infer<typeof ParentPersonalBestSchema>;

export const ParentPersonalBestsResponseSchema = z
  .object({
    personalBests: z.array(ParentPersonalBestSchema),
  })
  .strict();
export type ParentPersonalBestsResponse = z.infer<typeof ParentPersonalBestsResponseSchema>;

// ── Parent swimmer summary (dashboard) ────────────────────────────────────────

// One row per swimmer in the parent's household. Powers the swimmer cards on
// the parent dashboard. See GET /swimmers/me/summary. The response is
// `.strict()` so any coach-only field slipping into the server response fails
// the parse boundary instead of silently reaching a parent client.
export const ParentSwimmerSummaryNextLessonSchema = z
  .object({
    startsAt: z.string().datetime({ offset: true }),
    durationMinutes: z.number().int().positive(),
    locationName: z.string(),
  })
  .strict();
export type ParentSwimmerSummaryNextLesson = z.infer<
  typeof ParentSwimmerSummaryNextLessonSchema
>;

export const ParentSwimmerSummaryBestEventSchema = z
  .object({
    label: z.string().min(1),
    timeString: z.string().min(1),
  })
  .strict();
export type ParentSwimmerSummaryBestEvent = z.infer<
  typeof ParentSwimmerSummaryBestEventSchema
>;

// Most recent past lesson the household actually had for this swimmer,
// matching the broader "past lesson" semantic the rest of the app uses
// (see /dashboard/lessons?filter=past): status IN ('approved', 'completed')
// AND end_time <= now. Excludes canceled / declined / expired (never
// happened) and no_show (didn't attend — "Keep it going" would be wrong).
// 'approved' is included because the /internal/cron-tick auto-complete pass
// may not have caught up yet — field would otherwise lag real lesson state.
// Null when the swimmer has no such lesson. Drives the returning-family
// hero on /dashboard (see docs/plans/dashboard-returning.md).
export const ParentSwimmerSummaryLastPastLessonSchema = z
  .object({
    startsAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type ParentSwimmerSummaryLastPastLesson = z.infer<
  typeof ParentSwimmerSummaryLastPastLessonSchema
>;

// First time a skill reached MASTERY_LEVEL, scoped to the last 30 days. The
// 30-day cutoff lives server-side (LA calendar) so the returning-family hero
// can treat `null` as "no recent mastery" without recomputing a window on the
// client. masteredOn is kept so the client can fall back to the mastery date
// if product copy ever needs it; current UI uses only skillName.
export const ParentSwimmerSummaryRecentMasterySchema = z
  .object({
    skillName: z.string().min(1),
    masteredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .strict();
export type ParentSwimmerSummaryRecentMastery = z.infer<
  typeof ParentSwimmerSummaryRecentMasterySchema
>;

// First skill in catalog display order (skill_categories.sort_order then
// skills.sort_order) whose current non-voided, non-superseded grade is below
// MASTERY_LEVEL or absent. Null when every active catalog skill is mastered.
export const ParentSwimmerSummaryNextSkillSchema = z
  .object({
    skillName: z.string().min(1),
  })
  .strict();
export type ParentSwimmerSummaryNextSkill = z.infer<
  typeof ParentSwimmerSummaryNextSkillSchema
>;

// The top skill the swimmer is working on: the first entry of the swimmer
// page's "Working on next" list. Null when nothing is due for work.
export const ParentSwimmerSummaryFocusSkillSchema = z
  .object({
    skillName: z.string().min(1),
  })
  .strict();

// Count of distinct active skills with any non-voided, non-superseded rating for the
// swimmer, over the total count of active catalog skills. Drives the
// "<rated> of <total> skills rated" chip on the returning-family hero. Null
// when the swimmer has never been evaluated so the hero can hide the line.
export const ParentSwimmerSummarySkillsRatedSchema = z
  .object({
    rated: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
  })
  .strict();
export type ParentSwimmerSummarySkillsRated = z.infer<
  typeof ParentSwimmerSummarySkillsRatedSchema
>;

export const ParentSwimmerSummarySchema = z
  .object({
    swimmerId: z.string().uuid(),
    nextLesson: ParentSwimmerSummaryNextLessonSchema.nullable(),
    lastEvaluatedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
    bestEvent: ParentSwimmerSummaryBestEventSchema.nullable(),
    onLeaderboards: z.boolean(),
    lastPastLesson: ParentSwimmerSummaryLastPastLessonSchema.nullable(),
    recentlyMasteredSkill: ParentSwimmerSummaryRecentMasterySchema.nullable(),
    nextSkill: ParentSwimmerSummaryNextSkillSchema.nullable(),
    focusSkill: ParentSwimmerSummaryFocusSkillSchema.nullable(),
    skillsRated: ParentSwimmerSummarySkillsRatedSchema.nullable(),
  })
  .strict();
export type ParentSwimmerSummary = z.infer<typeof ParentSwimmerSummarySchema>;

export const ParentSwimmerSummariesResponseSchema = z
  .object({
    summaries: z.array(ParentSwimmerSummarySchema),
  })
  .strict();
export type ParentSwimmerSummariesResponse = z.infer<
  typeof ParentSwimmerSummariesResponseSchema
>;
