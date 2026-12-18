import { z } from "zod";

import { CourseSchema, PersonalBestSchema, SwimStrokeSchema } from "./meets";
import { SexSchema } from "./swimmer";

export const StandardSetKindSchema = z.enum(["levels", "qualifying"]);
export type StandardSetKind = z.infer<typeof StandardSetKindSchema>;

// Age group inside a set, as returned by the standards-sets listing. The
// new-meet form uses `label` on the who's-swimming checklist chips and
// `minAge`/`maxAge` to place a swimmer in the right bracket on the meet's
// first day without a second roundtrip.
export const StandardSetAgeGroupSummarySchema = z.object({
  id: z.string().uuid(),
  key: z.string().min(1),
  label: z.string().min(1),
  minAge: z.number().int().nullable(),
  maxAge: z.number().int().nullable(),
  displayOrder: z.number().int(),
});
export type StandardSetAgeGroupSummary = z.infer<typeof StandardSetAgeGroupSummarySchema>;

// Public-facing summary of a standard set for pickers and chip rendering.
// `validFrom` / `validTo` are ISO dates; the server filters the picker list
// to sets whose validity window contains the meet's first day.
export const StandardSetSummarySchema = z.object({
  id: z.string().uuid(),
  key: z.string().min(1),
  name: z.string().min(1),
  kind: StandardSetKindSchema,
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  ageGroups: z.array(StandardSetAgeGroupSummarySchema),
});
export type StandardSetSummary = z.infer<typeof StandardSetSummarySchema>;

export const StandardSetListResponseSchema = z.object({
  sets: z.array(StandardSetSummarySchema),
});
export type StandardSetListResponse = z.infer<typeof StandardSetListResponseSchema>;

// ── Meet entries ──────────────────────────────────────────────────────────────

export const MeetEntryResponseSchema = z.object({
  id: z.string().uuid(),
  meetId: z.string().uuid(),
  swimmerId: z.string().uuid(),
  createdAt: z.string(),
});
export type MeetEntryResponse = z.infer<typeof MeetEntryResponseSchema>;

export const MeetEntriesResponseSchema = z.object({
  entries: z.array(MeetEntryResponseSchema),
});
export type MeetEntriesResponse = z.infer<typeof MeetEntriesResponseSchema>;

// Full replacement: the server deletes any current entries for the meet and
// inserts the given swimmerIds (deduped). Empty array clears the list.
export const ReplaceMeetEntriesBodySchema = z.object({
  swimmerIds: z.array(z.string().uuid()),
});
export type ReplaceMeetEntriesBody = z.infer<typeof ReplaceMeetEntriesBodySchema>;

// ── Standard set detail (levels + age groups + cuts) ─────────────────────────

export const StandardSetLevelDetailSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  displayOrder: z.number().int(),
});
export type StandardSetLevelDetail = z.infer<typeof StandardSetLevelDetailSchema>;

export const StandardCutRowSchema = z.object({
  id: z.string().uuid(),
  levelId: z.string().uuid(),
  ageGroupId: z.string().uuid(),
  eventDistance: z.number().int().positive(),
  eventStroke: SwimStrokeSchema,
  course: CourseSchema,
  sex: SexSchema,
  cutTimeHundredths: z.number().int().positive(),
});
export type StandardCutRow = z.infer<typeof StandardCutRowSchema>;

// Full set with levels, age groups, and every cut row. Used by the
// enter-times screen to compute level + next-cut chips entirely on the
// client as the coach types.
export const StandardSetDetailSchema = z.object({
  id: z.string().uuid(),
  key: z.string().min(1),
  name: z.string().min(1),
  kind: StandardSetKindSchema,
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  levels: z.array(StandardSetLevelDetailSchema),
  ageGroups: z.array(StandardSetAgeGroupSummarySchema),
  cuts: z.array(StandardCutRowSchema),
});
export type StandardSetDetail = z.infer<typeof StandardSetDetailSchema>;

// ── PBs before a meet ────────────────────────────────────────────────────────

// Per-swimmer PBs excluding swims at a given meet. Powers the "PB going in"
// label and the live level/gap chips on the enter-times screen.
export const PbsBeforeMeetRowSchema = z.object({
  swimmerId: z.string().uuid(),
  personalBests: z.array(PersonalBestSchema),
});
export type PbsBeforeMeetRow = z.infer<typeof PbsBeforeMeetRowSchema>;

export const PbsBeforeMeetResponseSchema = z.object({
  rows: z.array(PbsBeforeMeetRowSchema),
});
export type PbsBeforeMeetResponse = z.infer<typeof PbsBeforeMeetResponseSchema>;
