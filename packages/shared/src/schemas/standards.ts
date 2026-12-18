import { z } from "zod";

export const StandardSetKindSchema = z.enum(["levels", "qualifying"]);
export type StandardSetKind = z.infer<typeof StandardSetKindSchema>;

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
