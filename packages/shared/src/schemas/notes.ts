import { z } from "zod";

export const CoachNoteTypeSchema = z.enum([
  "observation",
  "correction",
  "drill",
  "recommendation",
]);
export type CoachNoteType = z.infer<typeof CoachNoteTypeSchema>;

// GET /coach/swimmers/:id/timeline. Coach-only: private notes, plus the focus
// each evaluation set. Rating notes are not here, they stay with the skill.
export const TimelineNoteSchema = z.object({
  type: z.literal("note"),
  id: z.string().uuid(),
  body: z.string(),
  createdAt: z.string().datetime({ offset: true }),
  noteType: CoachNoteTypeSchema,
  skillId: z.string().uuid().nullable(),
  lesson: z
    .object({ id: z.string().uuid(), startsAt: z.string().datetime({ offset: true }) })
    .nullable(),
  evaluation: z.object({ id: z.string().uuid(), sessionDate: z.string().date() }).nullable(),
});
export type TimelineNote = z.infer<typeof TimelineNoteSchema>;

// The one part of the timeline the family sees too.
export const TimelineFocusSchema = z.object({
  type: z.literal("focus"),
  // The evaluation that set it.
  id: z.string().uuid(),
  body: z.string(),
  createdAt: z.string().datetime({ offset: true }),
  sessionDate: z.string().date(),
  groupName: z.string(),
  coachFirstName: z.string().nullable(),
});
export type TimelineFocus = z.infer<typeof TimelineFocusSchema>;

export const TimelineItemSchema = z.discriminatedUnion("type", [
  TimelineNoteSchema,
  TimelineFocusSchema,
]);
export type TimelineItem = z.infer<typeof TimelineItemSchema>;

export const TimelineResponseSchema = z.array(TimelineItemSchema);
export type TimelineResponse = z.infer<typeof TimelineResponseSchema>;

export const CreateCoachNoteBodySchema = z.object({
  body: z.string().min(1),
  noteType: CoachNoteTypeSchema,
  sessionId: z.string().uuid().optional(),
  lessonId: z.string().uuid().optional(),
  skillId: z.string().uuid().optional(),
});
export type CreateCoachNoteBody = z.infer<typeof CreateCoachNoteBodySchema>;

export const UpdateCoachNoteBodySchema = z.object({
  body: z.string().min(1),
  noteType: CoachNoteTypeSchema,
  skillId: z.string().uuid().nullable().optional(),
});
export type UpdateCoachNoteBody = z.infer<typeof UpdateCoachNoteBodySchema>;

export const CoachNoteResponseSchema = z.object({
  id: z.string().uuid(),
  swimmerId: z.string().uuid(),
  sessionId: z.string().uuid().nullable(),
  lessonId: z.string().uuid().nullable(),
  body: z.string(),
  createdBy: z.string().uuid(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type CoachNoteResponse = z.infer<typeof CoachNoteResponseSchema>;
