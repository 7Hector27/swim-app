import { z } from "zod";

import { isParentBookableLength } from "../lib/pricing";
import { isQuarterHour } from "../lib/quarterHour";

// ── Lesson location ───────────────────────────────────────────────────────────

// ADR 044. 'approved' is the default for coach-created rows and for
// parent-added rows that auto-qualify (minimum google drive to a shared
// pool within the coach's max_family_pool_drive_minutes setting).
// 'pending' is parent-added rows beyond that limit — coach approves on
// the family page. 'rejected' is visible to the family with the reason
// but filtered out of the booking resolver. Shared pools are always
// 'approved' (DB CHECK).
export const PoolApprovalStatusSchema = z.enum(["approved", "pending", "rejected"]);
export type PoolApprovalStatus = z.infer<typeof PoolApprovalStatusSchema>;

export const LessonLocationSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  address: z.string(),
  city: z.string(),
  state: z.string(),
  zip: z.string(),
  isHomePool: z.boolean(),
  isActive: z.boolean(),
  // Named-pool display + resolver order (migration 0109). Home pools
  // carry a value but it's unused — the shared-pool resolver fallback
  // only ever looks at household_id IS NULL rows.
  priority: z.number().int(),
  // ADR 040. True only on a family's default home pool — picked by the
  // resolver over the shared top-priority pool on that family's booking
  // flows. At most one active per household (partial unique index).
  isDefaultHomePool: z.boolean(),
  // ADR 044.
  approvalStatus: PoolApprovalStatusSchema,
  approvalReason: z.string().nullable(),
  // Last drive-time compute failure for this pool (if any). The UI shows
  // a "Drive times unavailable — retry" chip when set. Cleared on a
  // successful recompute.
  driveTimeFailedAt: z.string().datetime({ offset: true }).nullable(),
});
export type LessonLocation = z.infer<typeof LessonLocationSchema>;

// ADR 040 — coach-facing (parents are read-only). Create a home pool for
// a specific household. `isDefault` flips any other default home pool
// in the household off inside the same transaction.
export const CreateHomePoolBodySchema = z.object({
  name: z.string().min(1),
  address: z.string().min(1),
  city: z.string().min(1),
  state: z.string().min(1).max(2).default("CA"),
  zip: z.string().min(1),
  isDefault: z.boolean().default(false),
});
export type CreateHomePoolBody = z.infer<typeof CreateHomePoolBodySchema>;

// Hide and unhide go through dedicated routes (DELETE for hide, so the
// blocking-lesson check lives in one place; POST /unhide for unhide), so
// isActive is intentionally absent here. `.strict()` makes a stray
// `isActive` (or any typo) fail validation with 422 rather than being
// silently ignored — the hide-bypass can't come back through a drift.
export const PatchHomePoolBodySchema = z
  .object({
    name: z.string().min(1).optional(),
    address: z.string().min(1).optional(),
    city: z.string().min(1).optional(),
    state: z.string().min(1).max(2).optional(),
    zip: z.string().min(1).optional(),
    isDefault: z.boolean().optional(),
  })
  .strict();
export type PatchHomePoolBody = z.infer<typeof PatchHomePoolBodySchema>;

// 409 body returned when a coach tries to hide a home pool that still
// has upcoming lessons. The coach reschedules each one manually before
// retrying (no auto-move for home pools — ADR 040).
export const HomePoolHideBlockedLessonSchema = z.object({
  lessonId: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
  swimmerFirstNames: z.array(z.string()),
});
export type HomePoolHideBlockedLesson = z.infer<typeof HomePoolHideBlockedLessonSchema>;

export const HomePoolHideBlockedBodySchema = z.object({
  error: z.literal("home_pool_hide_blocked"),
  lessons: z.array(HomePoolHideBlockedLessonSchema),
});
export type HomePoolHideBlockedBody = z.infer<typeof HomePoolHideBlockedBodySchema>;

// ADR 044 — parent-added home pool routes. The parent POSTs name + address;
// the server calls Google Routes BEFORE opening the transaction and rejects the
// create with 422 if Google can't route to the address at all.
const ParentPoolNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a pool name.")
  .max(80, "Use 80 characters or fewer.");
const ParentPoolAddressSchema = z
  .string()
  .trim()
  .min(1, "Enter a street address.")
  .max(120, "Use 120 characters or fewer.");
const ParentPoolCitySchema = z
  .string()
  .trim()
  .min(1, "Enter a city.")
  .max(80, "Use 80 characters or fewer.");
const ParentPoolStateSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, "Use the two-letter state, like CA.");
const ParentPoolZipSchema = z
  .string()
  .trim()
  .regex(/^\d{5}(-\d{4})?$/, "Enter a 5-digit zip code.");

export const CreateParentHomePoolBodySchema = z.object({
  name: ParentPoolNameSchema,
  address: ParentPoolAddressSchema,
  city: ParentPoolCitySchema,
  state: ParentPoolStateSchema.default("CA"),
  zip: ParentPoolZipSchema,
  isDefault: z.boolean().default(false),
});
export type CreateParentHomePoolBody = z.infer<typeof CreateParentHomePoolBodySchema>;

export const ParentHomePoolCreateResponseSchema = z.object({
  pool: LessonLocationSchema,
  // Null when no active shared pool exists to measure against (rare — a
  // fresh install) or when Google skipped the pair. The slot engine
  // falls back to the 30-min default in that case and the pool stays
  // pending.
  driveMinutesToNearestSharedPool: z.number().int().min(0).nullable(),
});
export type ParentHomePoolCreateResponse = z.infer<typeof ParentHomePoolCreateResponseSchema>;

// Parents can rename, flip the default flag, and edit the address.
// An address edit re-runs the Google drive-time check and goes back to the
// coach for approval, just like adding a new pool. Name-only edits always go through; an
// address change is rejected with 409 when upcoming lessons still
// reference the pool.
export const PatchParentHomePoolBodySchema = z
  .object({
    name: ParentPoolNameSchema.optional(),
    address: ParentPoolAddressSchema.optional(),
    city: ParentPoolCitySchema.optional(),
    state: ParentPoolStateSchema.optional(),
    zip: ParentPoolZipSchema.optional(),
    isDefault: z.boolean().optional(),
  })
  .strict();
export type PatchParentHomePoolBody = z.infer<typeof PatchParentHomePoolBodySchema>;

// Coach approve/reject body (ADR 044). Both carry an optional note. The
// approve note is private to the coach: audit log only, never sent to the
// family. The reject note is included in
// the rejection email verbatim when supplied; the email reads fine
// without one.
export const ApproveParentHomePoolBodySchema = z
  .object({ reason: z.string().max(500).optional() })
  .strict();
export type ApproveParentHomePoolBody = z.infer<typeof ApproveParentHomePoolBodySchema>;

export const RejectParentHomePoolBodySchema = z
  .object({ reason: z.string().max(500).optional() })
  .strict();
export type RejectParentHomePoolBody = z.infer<typeof RejectParentHomePoolBodySchema>;

// Dashboard-level list of pending home pools across all families. Each
// item carries the household name, the pool's display address, and a
// pre-resolved drive time from the coach's default shared pool for
// today. `driveMinutes` is null when the drive-time matrix row is
// missing OR the pool's own `driveTimeFailedAt` is set; the UI renders
// "Drive time unavailable" in both cases. `defaultSharedPoolName` is
// null when no shared pool is open today (one-off + yearly closures
// knock them all out), which is also treated as "unavailable" by the
// dashboard.
export const CoachPendingHomePoolSchema = z.object({
  poolId: z.string().uuid(),
  poolName: z.string(),
  address: z.string(),
  city: z.string(),
  householdId: z.string().uuid(),
  householdName: z.string(),
  createdAt: z.string().datetime({ offset: true }),
  driveMinutes: z.number().int().nonnegative().nullable(),
  defaultSharedPoolName: z.string().nullable(),
});
export type CoachPendingHomePool = z.infer<typeof CoachPendingHomePoolSchema>;

export const CoachPendingHomePoolsResponseSchema = z.object({
  items: z.array(CoachPendingHomePoolSchema),
});
export type CoachPendingHomePoolsResponse = z.infer<typeof CoachPendingHomePoolsResponseSchema>;

// Family-page home pool row — the same fields as LessonLocation, plus
// the resolved drive time from Jason's default shared pool today. Shared
// pool is picked by the same resolver that powers the dashboard pool-
// requests card, so the two surfaces always agree. `driveMinutes` is
// null when the matrix row is missing, when the pool's
// `driveTimeFailedAt` is set, or when no shared pool is open today; the
// UI renders "Drive time unavailable" in each of those cases.
export const CoachFamilyHomePoolSchema = LessonLocationSchema.extend({
  driveMinutes: z.number().int().nonnegative().nullable(),
  defaultSharedPoolName: z.string().nullable(),
});
export type CoachFamilyHomePool = z.infer<typeof CoachFamilyHomePoolSchema>;

export const CreateLocationBodySchema = z.object({
  name: z.string().min(1),
  address: z.string().min(1),
  city: z.string().min(1),
  state: z.string().min(1).max(2).default("CA"),
  zip: z.string().min(1),
});
export type CreateLocationBody = z.infer<typeof CreateLocationBodySchema>;

export const PatchLocationBodySchema = z.object({
  name: z.string().min(1).optional(),
  address: z.string().min(1).optional(),
  city: z.string().min(1).optional(),
  state: z.string().min(1).max(2).optional(),
  zip: z.string().min(1).optional(),
  isActive: z.boolean().optional(),
});
export type PatchLocationBody = z.infer<typeof PatchLocationBodySchema>;

// Bulk reorder — the Pools page sends the entire ordered list of
// shared-pool ids. The server rewrites priority = index + 1 inside a
// transaction so there are never gaps or ties.
export const PatchLocationsOrderBodySchema = z.object({
  orderedIds: z.array(z.string().uuid()).min(1),
});
export type PatchLocationsOrderBody = z.infer<typeof PatchLocationsOrderBodySchema>;

// ── Availability config ───────────────────────────────────────────────────────

const QuarterHourTimeStringSchema = z
  .string()
  .refine(isQuarterHour, { message: "Time must be on a 15-minute step." });

export const AvailabilityConfigSchema = z.object({
  id: z.string().uuid(),
  maxDailyLessonMinutes: z.number().int(),
  bookingMinAdvanceHours: z.number().int(),
  bookingMaxAdvanceWeeks: z.number().int(),
  // Default teaching hours used when no season covers the date and no override applies.
  defaultTeachesDays: z.array(z.number().int().min(1).max(7)),
  defaultStartTime: z.string().regex(/^\d{2}:\d{2}$/),
  defaultEndTime: z.string().regex(/^\d{2}:\d{2}$/),
  // ADR 044: coach knobs that gate parent-added home pools and shape slot
  // generation. maxFamilyPoolDriveMinutes compares against the pool's
  // minimum google-sourced drive time to any active shared pool at create
  // time. driveTimeBufferMinutes is added to google rows at slot-engine
  // read time (manual rows are used as entered).
  maxFamilyPoolDriveMinutes: z.number().int().min(0),
  driveTimeBufferMinutes: z.number().int().min(0),
});
export type AvailabilityConfig = z.infer<typeof AvailabilityConfigSchema>;

export const PatchAvailabilityConfigBodySchema = z
  .object({
    maxDailyLessonMinutes: z.number().int().min(1).optional(),
    bookingMinAdvanceHours: z.number().int().min(0).max(168).optional(),
    bookingMaxAdvanceWeeks: z.number().int().min(1).optional(),
    defaultTeachesDays: z.array(z.number().int().min(1).max(7)).min(1).optional(),
    defaultStartTime: QuarterHourTimeStringSchema.optional(),
    defaultEndTime: QuarterHourTimeStringSchema.optional(),
    maxFamilyPoolDriveMinutes: z.number().int().min(0).max(240).optional(),
    driveTimeBufferMinutes: z.number().int().min(0).max(60).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.defaultStartTime !== undefined && data.defaultEndTime !== undefined) {
      if (data.defaultStartTime >= data.defaultEndTime) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["defaultEndTime"],
          message: "End time must be after start time.",
        });
      }
    }
  });
export type PatchAvailabilityConfigBody = z.infer<typeof PatchAvailabilityConfigBodySchema>;

// ── Blocked times ─────────────────────────────────────────────────────────────

export const BlockedTimeSchema = z.object({
  id: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  // Null means the block covers every pool. See ADR 033.
  locationId: z.string().uuid().nullable(),
  note: z.string().nullable(),
  createdAt: z.string().datetime({ offset: true }),
});
export type BlockedTime = z.infer<typeof BlockedTimeSchema>;

export const CreateBlockedTimeBodySchema = z.object({
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  locationId: z.string().uuid().optional(),
  note: z.string().optional(),
});
export type CreateBlockedTimeBody = z.infer<typeof CreateBlockedTimeBodySchema>;

// ── Pool closures ─────────────────────────────────────────────────────────────

const PoolClosureDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// A date-range closure of a named pool. Inclusive start/end in LA calendar
// dates. `note` is optional, max 500 chars (matched to the DB check).
export const PoolClosureSchema = z.object({
  id: z.string().uuid(),
  locationId: z.string().uuid(),
  startDate: PoolClosureDateSchema,
  endDate: PoolClosureDateSchema,
  note: z.string().nullable(),
  createdAt: z.string().datetime({ offset: true }),
});
export type PoolClosure = z.infer<typeof PoolClosureSchema>;

export const CreatePoolClosureBodySchema = z
  .object({
    locationId: z.string().uuid(),
    startDate: PoolClosureDateSchema,
    endDate: PoolClosureDateSchema,
    note: z.string().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.endDate < data.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endDate"],
        message: "End date must be on or after start date.",
      });
    }
  });
export type CreatePoolClosureBody = z.infer<typeof CreatePoolClosureBodySchema>;

export const PatchPoolClosureBodySchema = z
  .object({
    startDate: PoolClosureDateSchema.optional(),
    endDate: PoolClosureDateSchema.optional(),
    note: z.string().max(500).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.startDate !== undefined &&
      data.endDate !== undefined &&
      data.endDate < data.startDate
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endDate"],
        message: "End date must be on or after start date.",
      });
    }
  });
export type PatchPoolClosureBody = z.infer<typeof PatchPoolClosureBodySchema>;

// COACH-ONLY payload: carries other households' swimmer first names and a
// pool name. Used by the closure-impact modal when a new or edited closure
// overlaps existing bookings so the coach can reschedule them by hand.
export const PoolClosureImpactLessonSchema = z.object({
  lessonId: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
  durationMinutes: z.union([z.literal(30), z.literal(45), z.literal(60)]),
  swimmerFirstNames: z.array(z.string()),
  poolName: z.string(),
  // "approved" or "pending" — the UI labels the two states separately.
  status: z.enum(["pending", "approved"]),
});
export type PoolClosureImpactLesson = z.infer<typeof PoolClosureImpactLessonSchema>;

export const PoolClosureMutationResponseSchema = z.object({
  closure: PoolClosureSchema,
  impactedLessons: z.array(PoolClosureImpactLessonSchema),
});
export type PoolClosureMutationResponse = z.infer<
  typeof PoolClosureMutationResponseSchema
>;

export const PoolClosureDeleteResponseSchema = z.object({
  id: z.string().uuid(),
});
export type PoolClosureDeleteResponse = z.infer<
  typeof PoolClosureDeleteResponseSchema
>;

// Dry-run response used to preview impacted lessons before the coach confirms.
export const PoolClosureImpactResponseSchema = z.object({
  impactedLessons: z.array(PoolClosureImpactLessonSchema),
});
export type PoolClosureImpactResponse = z.infer<
  typeof PoolClosureImpactResponseSchema
>;

// ── Yearly pool closures ─────────────────────────────────────────────────────

const MonthSchema = z.number().int().min(1).max(12);
const DaySchema = z.number().int().min(1).max(31);

// Keyed on (month, day) pairs so Jason enters the rule once and the
// shared yearlyClosureCoversDate helper rolls it forward every year.
// Allows (start_month, start_day) > (end_month, end_day) to express a
// wrap closure like Nov 1 → Feb 28.
export const PoolClosureYearlySchema = z.object({
  id: z.string().uuid(),
  locationId: z.string().uuid(),
  startMonth: MonthSchema,
  startDay: DaySchema,
  endMonth: MonthSchema,
  endDay: DaySchema,
  note: z.string().nullable(),
  createdAt: z.string().datetime({ offset: true }),
});
export type PoolClosureYearly = z.infer<typeof PoolClosureYearlySchema>;

export const CreatePoolClosureYearlyBodySchema = z.object({
  locationId: z.string().uuid(),
  startMonth: MonthSchema,
  startDay: DaySchema,
  endMonth: MonthSchema,
  endDay: DaySchema,
  note: z.string().max(500).optional(),
});
export type CreatePoolClosureYearlyBody = z.infer<typeof CreatePoolClosureYearlyBodySchema>;

export const PatchPoolClosureYearlyBodySchema = z.object({
  startMonth: MonthSchema.optional(),
  startDay: DaySchema.optional(),
  endMonth: MonthSchema.optional(),
  endDay: DaySchema.optional(),
  note: z.string().max(500).nullable().optional(),
});
export type PatchPoolClosureYearlyBody = z.infer<typeof PatchPoolClosureYearlyBodySchema>;

export const PoolClosureYearlyMutationResponseSchema = z.object({
  closure: PoolClosureYearlySchema,
  impactedLessons: z.array(PoolClosureImpactLessonSchema),
});
export type PoolClosureYearlyMutationResponse = z.infer<
  typeof PoolClosureYearlyMutationResponseSchema
>;

export const PoolClosureYearlyDeleteResponseSchema = z.object({});
export type PoolClosureYearlyDeleteResponse = z.infer<
  typeof PoolClosureYearlyDeleteResponseSchema
>;

// ── Pool auto-move result (closure POST/PATCH + hide pool) ──────────────────

// Summary of what the auto-move engine did inside a closure create /
// yearly create / pool hide transaction. The coach surfaces render a
// "5 lessons moved to Swallows Park. 0 need attention." toast from
// this, and the hide-pool 409 response ships the same list so the
// dialog can list lessons that couldn't move.
export const PoolAutoMoveMovedLessonSchema = z.object({
  lessonId: z.string().uuid(),
  swimmerFirstNames: z.array(z.string()),
  startsAt: z.string().datetime({ offset: true }),
  fromLocationId: z.string().uuid(),
  fromLocationName: z.string(),
  toLocationId: z.string().uuid(),
  toLocationName: z.string(),
});
export type PoolAutoMoveMovedLesson = z.infer<typeof PoolAutoMoveMovedLessonSchema>;

export const PoolAutoMoveNeedsAttentionLessonSchema = z.object({
  lessonId: z.string().uuid(),
  swimmerFirstNames: z.array(z.string()),
  startsAt: z.string().datetime({ offset: true }),
  locationId: z.string().uuid(),
  locationName: z.string(),
});
export type PoolAutoMoveNeedsAttentionLesson = z.infer<
  typeof PoolAutoMoveNeedsAttentionLessonSchema
>;

export const PoolAutoMoveResultSchema = z.object({
  moved: z.array(PoolAutoMoveMovedLessonSchema),
  needsAttention: z.array(PoolAutoMoveNeedsAttentionLessonSchema),
});
export type PoolAutoMoveResult = z.infer<typeof PoolAutoMoveResultSchema>;

export const PoolHideBlockedResponseSchema = z.object({
  error: z.literal("pool_hide_blocked"),
  needsAttention: z.array(PoolAutoMoveNeedsAttentionLessonSchema),
});
export type PoolHideBlockedResponse = z.infer<typeof PoolHideBlockedResponseSchema>;

// Dry-run body: ask which pending/approved lessons would overlap this closure
// if it were created or edited to these dates. Used by the form's "save
// closure" button to show the confirm modal before actually mutating.
export const PoolClosureImpactPreviewBodySchema = z
  .object({
    locationId: z.string().uuid(),
    startDate: PoolClosureDateSchema,
    endDate: PoolClosureDateSchema,
  })
  .superRefine((data, ctx) => {
    if (data.endDate < data.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endDate"],
        message: "End date must be on or after start date.",
      });
    }
  });
export type PoolClosureImpactPreviewBody = z.infer<
  typeof PoolClosureImpactPreviewBodySchema
>;

// Pure helper shared between the API routes and the slot engine: does a
// closure (date-range) cover a given LA calendar date? Inclusive on both ends.
export function closureCoversDate(
  closure: { startDate: string; endDate: string },
  dateStr: string,
): boolean {
  return closure.startDate <= dateStr && dateStr <= closure.endDate;
}

// ── Pool drive times (ADR 044) ────────────────────────────────────────────────

// Replaces the pre-ADR-044 travel-buffer schemas. One row per directional pool
// pair in `pool_drive_times`. 'minutes' is stored verbatim. 'google' rows get
// the coach's drive_time_buffer_minutes added at slot-engine read time;
// 'manual' rows are used as entered; missing pair → 30-min default. The API
// reports effective source as 'google' | 'manual' | 'default' at read time
// — only 'google' | 'manual' are ever stored.
export const DriveTimeSourceSchema = z.enum(["google", "manual", "default"]);
export type DriveTimeSource = z.infer<typeof DriveTimeSourceSchema>;

export const DriveTimeSchema = z.object({
  fromLocationId: z.string().uuid(),
  toLocationId: z.string().uuid(),
  // Raw minutes as stored for google/manual; synthetic 30 for default rows.
  minutes: z.number().int().min(0),
  source: DriveTimeSourceSchema,
  // Null only for synthetic 'default' read-time rows that have never been
  // computed; otherwise the row's stored computed_at.
  computedAt: z.string().datetime({ offset: true }).nullable(),
});
export type DriveTime = z.infer<typeof DriveTimeSchema>;

// Request body for PUT /coach/drive-times/:fromId/:toId — a manual override.
// Max 60 matches the old travel buffer limit.
export const UpsertManualDriveTimeBodySchema = z.object({
  minutes: z.number().int().min(0).max(60),
});
export type UpsertManualDriveTimeBody = z.infer<typeof UpsertManualDriveTimeBodySchema>;

// ── Lessons ───────────────────────────────────────────────────────────────────

export const LessonStatusSchema = z.enum([
  "pending",
  "approved",
  "declined",
  "expired",
  "canceled",
  "no_show",
  "completed",
]);
export type LessonStatus = z.infer<typeof LessonStatusSchema>;

export const LessonTypeSchema = z.enum(["private", "family"]);
export type LessonType = z.infer<typeof LessonTypeSchema>;

// Shared lesson duration schema. Every lesson body/response/query that
// carries a duration imports this instead of inlining the union — keeps the
// three valid values in one place.
export const LESSON_DURATION_MINUTES = [30, 45, 60] as const;
export const LessonDurationMinutesSchema = z.union([
  z.literal(30),
  z.literal(45),
  z.literal(60),
]);
export type LessonDurationMinutes = z.infer<typeof LessonDurationMinutesSchema>;

export const CreateLessonBodySchema = z
  .object({
    startsAt: z.string().datetime({ offset: true }),
    durationMinutes: LessonDurationMinutesSchema,
    locationId: z.string().uuid(),
    swimmerIds: z.array(z.string().uuid()).min(1).max(4),
  })
  .superRefine((value, ctx) => {
    // ADR 043 length-for-group rule — parent-only. The handler re-checks
    // the household's allow_four_kid_lessons flag before pricing. Guard
    // against counts the base .min(1).max(4) will reject so this
    // refinement doesn't blow up on out-of-range input.
    const count = value.swimmerIds.length;
    if (count < 1 || count > 4) return;
    if (!isParentBookableLength(value.durationMinutes, count as 1 | 2 | 3 | 4)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["durationMinutes"],
        params: { tag: "invalid_length_for_group_size" },
        message: `A ${count}-swimmer lesson can't be ${value.durationMinutes} minutes.`,
      });
    }
  });
export type CreateLessonBody = z.infer<typeof CreateLessonBodySchema>;

// Coach-only query flag that disables the min-advance notice filter on
// availability lookups. Server honors it only when the caller is a coach —
// parents passing it still see the normal rule applied. The notice window
// is configurable via availability_config.bookingMinAdvanceHours.
// Shape is a plain string so URLSearchParams round-trips cleanly.
export const CoachBypassNoticeFlagSchema = z.literal("true").optional();

export const AvailableSlotsQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  durationMinutes: z
    .string()
    .transform((value) => parseInt(value, 10))
    .pipe(LessonDurationMinutesSchema),
  locationId: z.string().uuid(),
  coachBypassNotice: CoachBypassNoticeFlagSchema,
});
export type AvailableSlotsQuery = z.infer<typeof AvailableSlotsQuerySchema>;

export const LessonSwimmerSchema = z.object({
  swimmerId: z.string().uuid(),
  firstName: z.string(),
  lastName: z.string(),
});
export type LessonSwimmer = z.infer<typeof LessonSwimmerSchema>;

export const LessonResponseSchema = z.object({
  id: z.string().uuid(),
  // Nullable on anonymized rows per ADR 034: when the household that owned
  // this lesson was deleted, the identity columns are nulled but the row
  // survives on the coach side. Parent-facing routes filter by household_id,
  // so parent responses never carry a null here at runtime — the null is a
  // coach-side surface.
  householdId: z.string().uuid().nullable(),
  locationId: z.string().uuid().nullable(),
  startsAt: z.string().datetime({ offset: true }),
  durationMinutes: LessonDurationMinutesSchema,
  type: LessonTypeSchema,
  status: LessonStatusSchema,
  swimmers: z.array(LessonSwimmerSchema),
  expiresAt: z.string().datetime({ offset: true }).nullable(),
  approvedAt: z.string().datetime({ offset: true }).nullable(),
  declinedAt: z.string().datetime({ offset: true }).nullable(),
  declineReason: z.string().nullable(),
  movedAt: z.string().datetime({ offset: true }).nullable(),
  previousStartsAt: z.string().datetime({ offset: true }).nullable(),
  createdAt: z.string().datetime({ offset: true }),
  // Set when the lesson was booked as part of a batch submission (ADR 030).
  // Nullable + optional so existing construction sites that don't need the
  // batch metadata can omit the fields entirely. Pending-list grouping on
  // the coach side consumes them from the /coach/lessons endpoint.
  batchId: z.string().uuid().nullable().optional(),
  batchMode: z.enum(["manual", "weekly"]).nullable().optional(),
  // Anonymization markers (ADR 034). Non-null on rows whose household was
  // deleted; null on live rows. The coach UI reads these to show
  // "Deleted family" and the location snapshot in place of the real
  // household/location.
  anonymizedAt: z.string().datetime({ offset: true }).nullable().optional(),
  locationSnapshot: z.string().nullable().optional(),
  swimmerCount: z.number().int().nullable().optional(),
  // ADR 036 Phase 8 Part B: current outstanding charge for this lesson, in
  // cents. Populated only on lesson-detail endpoints (parent GET /lessons/:id
  // and coach GET /coach/lessons/:id); omitted by list/schedule endpoints.
  // null = free lesson or already-refunded charge (no refund if cancelled);
  // positive integer = the dollar amount that would land back on the
  // household's balance if the lesson is cancelled now.
  chargeAmountCents: z.number().int().nonnegative().nullable().optional(),
});
export type LessonResponse = z.infer<typeof LessonResponseSchema>;

// ADR 036 Phase 8 Part B: parent/coach cancel response body. DELETE
// /lessons/:id used to return 204 No Content; now returns 200 with the
// refund amount and the household's post-refund balance so the UI can
// render a post-cancel confirmation without a second /me/balance round
// trip. refundAmountCents is null when the lesson was free or
// already-refunded.
export const CancelLessonResponseSchema = z.object({
  refundAmountCents: z.number().int().nonnegative().nullable(),
  newBalanceCents: z.number().int(),
});
export type CancelLessonResponse = z.infer<typeof CancelLessonResponseSchema>;

export const ApproveLessonBodySchema = z.object({});
export type ApproveLessonBody = z.infer<typeof ApproveLessonBodySchema>;

// Coach-only no-show mark + undo. Both bodies are empty; the route alone
// carries the intent. See apps/api/src/routes/coachLessons.ts.
export const MarkNoShowBodySchema = z.object({});
export type MarkNoShowBody = z.infer<typeof MarkNoShowBodySchema>;
// ADR 036 Phase 4: undoing a no-show re-charges the lesson's balance by
// default. `chargeType: 'free'` lets the coach keep the lesson as a comp
// (useful when balance can't cover the re-charge and the coach already
// knows they want the undo to land anyway). Defaults to 'balance' so the
// common undo path flows money back out automatically.
export const UndoNoShowBodySchema = z.object({
  chargeType: z.enum(["balance", "free"]).default("balance"),
});
export type UndoNoShowBody = z.infer<typeof UndoNoShowBodySchema>;

// Max length for a coach-entered decline reason. Enforced at the API
// boundary (request validation) AND at the outbox-write layer, so a
// future caller that bypasses the schema can't park an unbounded blob of
// text in lesson_email_outbox.payload.declineReason. 500 characters is
// generous for a short note while bounding incidental PII (names,
// contact info a coach might type) that would otherwise persist for the
// 30-day retention window.
export const DECLINE_REASON_MAX_LENGTH = 500;

export const DeclineLessonBodySchema = z.object({
  reason: z.string().max(DECLINE_REASON_MAX_LENGTH).optional(),
});
export type DeclineLessonBody = z.infer<typeof DeclineLessonBodySchema>;

export const CalendarSyncStatusSchema = z.enum(["not_synced", "synced", "sync_failed"]);
export type CalendarSyncStatus = z.infer<typeof CalendarSyncStatusSchema>;

export const CoachListLessonsQuerySchema = z.object({
  status: LessonStatusSchema.optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  householdId: z.string().uuid().optional(),
  // Filter by Google Calendar sync state. Added for the "N lessons failed to
  // sync" chip on the coach account card (ADR 027). Does not change the
  // existing shape of a lesson response.
  calendarSyncStatus: CalendarSyncStatusSchema.optional(),
});
export type CoachListLessonsQuery = z.infer<typeof CoachListLessonsQuerySchema>;

export const AvailableSlotSchema = z.object({
  startsAt: z.string().datetime({ offset: true }),
});
export type AvailableSlot = z.infer<typeof AvailableSlotSchema>;

// ── Upcoming lessons (parent-facing) ─────────────────────────────────────────

export const UpcomingLessonsQuerySchema = z.object({
  after: z.string().datetime({ offset: true }).optional(),
  limit: z
    .string()
    .transform((value) => parseInt(value, 10))
    .pipe(z.number().int().min(1).max(50))
    .optional(),
  offset: z
    .string()
    .transform((value) => parseInt(value, 10))
    .pipe(z.number().int().min(0).max(10000))
    .optional(),
  // Opaque cursor returned by the previous page response as `nextCursor`.
  // Used by the parent past-lessons list for "Load more".
  cursor: z.string().min(1).optional(),
  filter: z.enum(["upcoming", "past"]).optional(),
});
export type UpcomingLessonsQuery = z.infer<typeof UpcomingLessonsQuerySchema>;

export const UpcomingLessonSchema = LessonResponseSchema
  .omit({ householdId: true, locationId: true, anonymizedAt: true, locationSnapshot: true, swimmerCount: true, chargeAmountCents: true })
  .extend({
    // Non-null on the parent side — parent routes filter by household_id,
    // so an anonymized row (whose household_id is null) never appears here.
    // ADR 034.
    locationId: z.string().uuid(),
    locationName: z.string(),
    // True when the lesson's pool is a household home pool (lesson_locations
    // with a non-null household_id). Parent /lessons lets the dashboard
    // flag home pools and surface the street address + Directions link.
    // Optional on the wire so older cached responses still parse.
    isHomePool: z.boolean().optional(),
    locationAddress: z.string().nullable().optional(),
    locationCity: z.string().nullable().optional(),
    locationState: z.string().nullable().optional(),
    locationZip: z.string().nullable().optional(),
    // Set when the lesson was booked as part of a multi-lesson or weekly batch.
    // Dashboard uses `batchMode` to render a small "Weekly" / "Multi-booking"
    // label next to the lesson.
    batchId: z.string().uuid().nullable(),
    batchMode: z.enum(["manual", "weekly"]).nullable(),
    // ADR 036 Phase 8 Part B: current outstanding charge for this lesson,
    // in cents. Populated by parent GET /lessons/:id (lesson detail);
    // list endpoints omit it to avoid the per-row ledger join.
    chargeAmountCents: z.number().int().nonnegative().nullable().optional(),
  });
export type UpcomingLesson = z.infer<typeof UpcomingLessonSchema>;

export const UpcomingLessonsResponseSchema = z.object({
  items: UpcomingLessonSchema.array(),
  total: z.number().int().min(0),
  // Only emitted by past-filter requests; null when there are no more pages.
  nextCursor: z.string().nullable().optional(),
});
export type UpcomingLessonsResponse = z.infer<typeof UpcomingLessonsResponseSchema>;

// ── Coach schedule ────────────────────────────────────────────────────────────

export const CoachScheduleQuerySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((s) => !isNaN(new Date(s).getTime()), { message: "Invalid date" })
    .refine(
      (s) => {
        const d = new Date(s);
        const limit = new Date();
        limit.setFullYear(limit.getFullYear() + 1);
        return d <= limit;
      },
      { message: "Date too far in the future" },
    ),
});
export type CoachScheduleQuery = z.infer<typeof CoachScheduleQuerySchema>;

export const ScheduleLessonItemSchema = z.object({
  type: z.literal("lesson"),
  lesson: LessonResponseSchema,
  locationName: z.string(),
});
export type ScheduleLessonItem = z.infer<typeof ScheduleLessonItemSchema>;

export const ScheduleTravelBufferItemSchema = z.object({
  type: z.literal("travel_buffer"),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  fromLocationName: z.string(),
  toLocationName: z.string(),
});
export type ScheduleTravelBufferItem = z.infer<typeof ScheduleTravelBufferItemSchema>;

export const ScheduleOpenSlotItemSchema = z.object({
  type: z.literal("open_slot"),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
});
export type ScheduleOpenSlotItem = z.infer<typeof ScheduleOpenSlotItemSchema>;

export const ScheduleItemSchema = z.discriminatedUnion("type", [
  ScheduleLessonItemSchema,
  ScheduleTravelBufferItemSchema,
  ScheduleOpenSlotItemSchema,
]);
export type ScheduleItem = z.infer<typeof ScheduleItemSchema>;

// ── Coach stats ───────────────────────────────────────────────────────────────

export const CoachStatsSchema = z.object({
  lessonsToday: z.number().int(),
  lessonsThisWeek: z.number().int(),
  pendingRequests: z.number().int(),
  activeSwimmers: z.number().int(),
});
export type CoachStats = z.infer<typeof CoachStatsSchema>;

// ── Availability seasons ──────────────────────────────────────────────────────

const TimeStringSchema = z.string().regex(/^\d{2}:\d{2}$/);
const DateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const AvailabilitySeasonSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  startDate: DateStringSchema,
  endDate: DateStringSchema,
  teachesDays: z.array(z.number().int().min(1).max(7)),
  weekdayStartTime: TimeStringSchema.nullable(),
  weekdayEndTime: TimeStringSchema.nullable(),
  weekendStartTime: TimeStringSchema.nullable(),
  weekendEndTime: TimeStringSchema.nullable(),
  startsAtDst: z.boolean(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type AvailabilitySeason = z.infer<typeof AvailabilitySeasonSchema>;

// ── Availability overrides ────────────────────────────────────────────────────

export const AvailabilityOverrideKindSchema = z.enum(["day_off", "custom_hours"]);
export type AvailabilityOverrideKind = z.infer<typeof AvailabilityOverrideKindSchema>;

export const AvailabilityOverrideSchema = z.object({
  id: z.string().uuid(),
  kind: AvailabilityOverrideKindSchema,
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: TimeStringSchema.nullable(),
  endTime: TimeStringSchema.nullable(),
  note: z.string().nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type AvailabilityOverride = z.infer<typeof AvailabilityOverrideSchema>;


// Server-computed warnings for a coach custom-time submission. See ADR 029
// "custom-time override rules" for the semantics of each flag. The client
// mirrors this shape for its acknowledgements field; the server never trusts
// the client to self-report which warnings fired.
//
// Note: the 16-hour notice window is a parent-only rule — coaches book
// without any min-advance restriction, so there is no insideNoticeWindow
// warning. Start-in-past is a hard reject in POST /coach/lessons.
export const CoachBookingWarningsSchema = z.object({
  outsideHours: z.boolean().default(false),
  maxAdvanceExceeded: z.boolean().default(false),
  travelBufferViolated: z.boolean().default(false),
  dailyCapExceeded: z.boolean().default(false),
  blockedTimeOverlap: z.boolean().default(false),
});
export type CoachBookingWarnings = z.infer<typeof CoachBookingWarningsSchema>;

// ── Update lesson (cancel / reschedule) ──────────────────────────────────────

export const UpdateLessonBodySchema = z.object({
  startsAt: z.string().datetime({ offset: true }).optional(),
  durationMinutes: LessonDurationMinutesSchema.optional(),
  locationId: z.string().uuid().optional(),
  // Coach only, ignored for parents. Moves the lesson to `startsAt` even if
  // it isn't an open slot, under ADR 029's custom-time rules: every warning
  // that fires must be true in acknowledgedWarnings, or the server returns
  // 409 warnings_not_acknowledged with the full set.
  overrideWindow: z.boolean().optional(),
  acknowledgedWarnings: CoachBookingWarningsSchema.optional(),
});
export type UpdateLessonBody = z.infer<typeof UpdateLessonBodySchema>;

// ── Booking calendar availability ─────────────────────────────────────────────

export const SlotStateSchema = z.enum([
  "available",
  "unavailable",
  "too_soon",
  "past",
  "not_open_yet",
]);
export type SlotState = z.infer<typeof SlotStateSchema>;

export const DayStateSchema = z.enum([
  "open",
  "closed",
  "past",
  "not_open_yet",
]);
export type DayState = z.infer<typeof DayStateSchema>;

export const SlotWithStateSchema = z.object({
  startsAt: z.string().datetime({ offset: true }),
  state: SlotStateSchema,
});
export type SlotWithState = z.infer<typeof SlotWithStateSchema>;

export const TeachingWindowSchema = z.object({
  start: z.string().regex(/^\d{2}:\d{2}$/),
  end:   z.string().regex(/^\d{2}:\d{2}$/),
});
export type TeachingWindow = z.infer<typeof TeachingWindowSchema>;

export const DayAvailabilitySchema = z.object({
  date:            z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dayState:        DayStateSchema,
  openCount:       z.number().int(),
  totalCount:      z.number().int(),
  teachingWindows: z.array(TeachingWindowSchema),
  // Populated when the queried pool has a closure covering this date. The
  // client renders "Pool closed" (plus the optional note) in place of the
  // normal open/full treatment. `note` is null when the coach didn't set one.
  poolClosure:     z.object({ note: z.string().nullable() }).optional(),
});
export type DayAvailability = z.infer<typeof DayAvailabilitySchema>;

export const WeekDayAvailabilitySchema = DayAvailabilitySchema.extend({
  slots: z.array(SlotWithStateSchema),
});
export type WeekDayAvailability = z.infer<typeof WeekDayAvailabilitySchema>;

export const RangeAvailabilityQuerySchema = z.object({
  view:              z.enum(["week", "month"]),
  date:              z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  durationMinutes:   z
    .string()
    .transform((value) => parseInt(value, 10))
    .pipe(LessonDurationMinutesSchema),
  locationId:        z.string().uuid(),
  excludeLessonId:   z.string().uuid().optional(),
  coachBypassNotice: CoachBypassNoticeFlagSchema,
});
export type RangeAvailabilityQuery = z.infer<typeof RangeAvailabilityQuerySchema>;

export const MonthAvailabilityResponseSchema = z.object({
  needsApproval: z.boolean(),
  days:          z.array(DayAvailabilitySchema),
  // Daily lesson-minutes cap echoed from availability_config. Clients use it
  // to grey out unpicked slots that would push a day past the cap once
  // all current picks are counted.
  maxDailyLessonMinutes: z.number().int().positive(),
  // Rolling booking-window length echoed from availability_config. Clients
  // use it to measure the window the same way the server does, so the
  // calendar's "not open yet" boundary matches the server's filter.
  bookingMaxAdvanceWeeks: z.number().int().positive(),
  // Parent min-advance notice window (whole hours) echoed from
  // availability_config so client copy ("Less than N hours away") stays in
  // sync with the server rule.
  bookingMinAdvanceHours: z.number().int().min(0),
});
export type MonthAvailabilityResponse = z.infer<typeof MonthAvailabilityResponseSchema>;

export const WeekAvailabilityResponseSchema = z.object({
  needsApproval: z.boolean(),
  days:          z.array(WeekDayAvailabilitySchema),
  maxDailyLessonMinutes: z.number().int().positive(),
  bookingMaxAdvanceWeeks: z.number().int().positive(),
  bookingMinAdvanceHours: z.number().int().min(0),
});
export type WeekAvailabilityResponse = z.infer<typeof WeekAvailabilityResponseSchema>;

// ── Coach availability-editor request + response shapes ──────────────────────

export const SeasonWithIsCurrentSchema = AvailabilitySeasonSchema.extend({
  isCurrent: z.boolean(),
});
export type SeasonWithIsCurrent = z.infer<typeof SeasonWithIsCurrentSchema>;

export const CreateSeasonBodySchema = z.object({
  name: z.string().min(1),
  startDate: DateStringSchema,
  endDate: DateStringSchema,
  teachesDays: z.array(z.number().int().min(1).max(7)).min(1),
  weekdayStartTime: QuarterHourTimeStringSchema.nullable(),
  weekdayEndTime: QuarterHourTimeStringSchema.nullable(),
  weekendStartTime: QuarterHourTimeStringSchema.nullable(),
  weekendEndTime: QuarterHourTimeStringSchema.nullable(),
  startsAtDst: z.boolean().optional(),
});
export type CreateSeasonBody = z.infer<typeof CreateSeasonBodySchema>;

export const PatchSeasonBodySchema = z.object({
  name: z.string().min(1).optional(),
  startDate: DateStringSchema.optional(),
  endDate: DateStringSchema.optional(),
  teachesDays: z.array(z.number().int().min(1).max(7)).min(1).optional(),
  weekdayStartTime: QuarterHourTimeStringSchema.nullable().optional(),
  weekdayEndTime: QuarterHourTimeStringSchema.nullable().optional(),
  weekendStartTime: QuarterHourTimeStringSchema.nullable().optional(),
  weekendEndTime: QuarterHourTimeStringSchema.nullable().optional(),
  startsAtDst: z.boolean().optional(),
});
export type PatchSeasonBody = z.infer<typeof PatchSeasonBodySchema>;

export const CreateOverrideBodySchema = z.object({
  kind: AvailabilityOverrideKindSchema,
  startDate: DateStringSchema,
  endDate: DateStringSchema,
  startTime: QuarterHourTimeStringSchema.optional(),
  endTime: QuarterHourTimeStringSchema.optional(),
  note: z.string().max(500).optional(),
});
export type CreateOverrideBody = z.infer<typeof CreateOverrideBodySchema>;

export const PatchOverrideBodySchema = z.object({
  kind: AvailabilityOverrideKindSchema.optional(),
  startDate: DateStringSchema.optional(),
  endDate: DateStringSchema.optional(),
  startTime: QuarterHourTimeStringSchema.nullable().optional(),
  endTime: QuarterHourTimeStringSchema.nullable().optional(),
  note: z.string().max(500).nullable().optional(),
});
export type PatchOverrideBody = z.infer<typeof PatchOverrideBodySchema>;

export const ImpactWarningSchema = z.object({
  lessonId: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
  reason: z.enum(["outside_hours", "day_closed"]),
  swimmerFirstNames: z.array(z.string()),
  poolName: z.string(),
});
export type ImpactWarning = z.infer<typeof ImpactWarningSchema>;

export const SeasonMutationResponseSchema = z.object({
  season: SeasonWithIsCurrentSchema,
  warnings: z.array(ImpactWarningSchema),
});
export type SeasonMutationResponse = z.infer<typeof SeasonMutationResponseSchema>;

export const SeasonDeleteResponseSchema = z.object({
  warnings: z.array(ImpactWarningSchema),
});
export type SeasonDeleteResponse = z.infer<typeof SeasonDeleteResponseSchema>;

export const OverrideMutationResponseSchema = z.object({
  override: AvailabilityOverrideSchema,
  warnings: z.array(ImpactWarningSchema),
});
export type OverrideMutationResponse = z.infer<typeof OverrideMutationResponseSchema>;

export const OverrideDeleteResponseSchema = z.object({
  warnings: z.array(ImpactWarningSchema),
});
export type OverrideDeleteResponse = z.infer<typeof OverrideDeleteResponseSchema>;

export const CopyNextYearResponseSchema = z.object({
  inserted: z.array(AvailabilitySeasonSchema),
});
export type CopyNextYearResponse = z.infer<typeof CopyNextYearResponseSchema>;

// ── Coach schedule types ──────────────────────────────────────────────────────

// Latest coaching focus for a swimmer — the most recent non-null
// `coaching_priority` from evaluation_sessions plus that session's LA date.
// Populated only on the coach schedule payload (coach-only data). `null` when
// the swimmer has no evaluation session with a priority yet.
export const LastFocusSchema = z.object({
  coachingPriority: z.string(),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type LastFocus = z.infer<typeof LastFocusSchema>;

export const CoachLessonSwimmerSchema = LessonSwimmerSchema.extend({
  clubName: z.string().nullable(),
  // Coach schedule only. Omitted elsewhere (CoachLessonDetail reuses this
  // schema and simply leaves the field absent — the day/week /coach/schedule
  // handlers are the only writers).
  lastFocus: LastFocusSchema.nullable().optional(),
});
export type CoachLessonSwimmer = z.infer<typeof CoachLessonSwimmerSchema>;

// ── Coach lesson detail per-swimmer stats (schedule → detail page) ────────────

// Per-swimmer "last lesson" summary rendered in the lesson-detail Swimmer card.
// "Last" = the most recent approved/completed lesson that happened strictly
// BEFORE the lesson being viewed. Returns the pool name used for that lesson
// so the detail can show "Wed, Dec 23 · Swallows Park".
export const CoachLessonDetailSwimmerLastLessonSchema = z.object({
  startsAt: z.string().datetime({ offset: true }),
  poolName: z.string().nullable(),
});
export type CoachLessonDetailSwimmerLastLesson = z.infer<
  typeof CoachLessonDetailSwimmerLastLessonSchema
>;

// Per-swimmer "last eval" summary. `sessionDate` is the LA calendar date of
// the most recent evaluation session; `overallLevel` is the rounded average
// of the non-void skill-rating grades on that session, clamped to 1..5. Null
// `overallLevel` only when the session has no graded ratings (very rare); the
// UI falls back to the date alone in that case.
export const CoachLessonDetailSwimmerLastEvalSchema = z.object({
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  overallLevel: z.number().int().min(1).max(5).nullable(),
});
export type CoachLessonDetailSwimmerLastEval = z.infer<
  typeof CoachLessonDetailSwimmerLastEvalSchema
>;

// Per-swimmer lifetime-with-Jason totals surfaced on the lesson-detail Swimmer
// card. `totalCount` counts every approved/completed lesson for the swimmer
// (regardless of whether it's before/after this one) so Jason sees the full
// history tally. `firstLessonAt` is the LA calendar date of that earliest
// lesson, and null when the swimmer has none yet.
export const CoachLessonDetailSwimmerStatsSchema = z.object({
  lastLesson: CoachLessonDetailSwimmerLastLessonSchema.nullable(),
  lastEval: CoachLessonDetailSwimmerLastEvalSchema.nullable(),
  totalCount: z.number().int().nonnegative(),
  firstLessonAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
});
export type CoachLessonDetailSwimmerStats = z.infer<
  typeof CoachLessonDetailSwimmerStatsSchema
>;

// CoachLessonSwimmer + the per-swimmer stats + lastFocus. The detail route
// hydrates each swimmer with these; the schedule routes stay on the lean
// CoachLessonSwimmerSchema (no stats, lastFocus on the schedule flavor).
export const CoachLessonDetailSwimmerSchema = CoachLessonSwimmerSchema.extend({
  // Age in LA today. Computed in SQL from birth_date so a raw birthdate
  // never crosses the wire (matches the coach swimmer list convention).
  age: z.number().int().nonnegative(),
  lastLesson: CoachLessonDetailSwimmerLastLessonSchema.nullable(),
  lastEval: CoachLessonDetailSwimmerLastEvalSchema.nullable(),
  totalCount: z.number().int().nonnegative(),
  firstLessonAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  lastFocus: LastFocusSchema.nullable(),
});
export type CoachLessonDetailSwimmer = z.infer<
  typeof CoachLessonDetailSwimmerSchema
>;

// ── Coach lesson detail family + booking panels ──────────────────────────────

// Owner contact snapshot rendered in the Family card on the lesson-detail
// page. Phone and email come from the owner's profile row; null when the
// owner hasn't set them or on anonymized rows.
export const CoachLessonDetailFamilySchema = z.object({
  householdId: z.string().uuid(),
  householdName: z.string(),
  ownerFullName: z.string().nullable(),
  ownerEmail: z.string().email().nullable(),
  ownerPhone: z.string().nullable(),
  balanceCents: z.number().int(),
  approximatePrivateHours: z.number().nonnegative(),
});
export type CoachLessonDetailFamily = z.infer<
  typeof CoachLessonDetailFamilySchema
>;

// "Booked by" panel on the lesson-detail page: who requested the lesson, when
// they submitted it (LA calendar date of createdAt), and the current
// outstanding charge from the household balance ledger. `chargedCents` is
// null for free lessons (Jason-granted coach bookings); the UI drops the
// "Charged" row entirely in that case. `bookedByName` is null on anonymized
// rows or when the requester's profile has since been scrubbed.
export const CoachLessonDetailBookingSchema = z.object({
  bookedByName: z.string().nullable(),
  bookedOnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  chargedCents: z.number().int().nonnegative().nullable(),
});
export type CoachLessonDetailBooking = z.infer<
  typeof CoachLessonDetailBookingSchema
>;

export const CoachLessonResponseSchema = LessonResponseSchema.extend({
  swimmers: z.array(CoachLessonSwimmerSchema),
});
export type CoachLessonResponse = z.infer<typeof CoachLessonResponseSchema>;

export const CoachScheduleLessonItemSchema = z.object({
  type: z.literal("lesson"),
  lesson: CoachLessonResponseSchema,
  locationName: z.string(),
  // True when the lesson's pool is a household home pool (lesson_locations
  // with a non-null household_id). The coach schedule flags these so the
  // coach can see at a glance which stops are family driveways and tap a
  // Directions link for the street address.
  isHomePool: z.boolean(),
  // Street address + city/state/zip for the lesson's pool. Non-null for
  // live rows; null on anonymized rows per ADR 034, where locationId is
  // NULL and only the snapshot name survives.
  locationAddress: z.string().nullable(),
  locationCity: z.string().nullable(),
  locationState: z.string().nullable(),
  locationZip: z.string().nullable(),
  // Nullable on anonymized rows per ADR 034. The lesson itself carries
  // `anonymizedAt` so the client can distinguish; this field stays here
  // for existing consumers that need the household context.
  householdId: z.string().uuid().nullable(),
  // "Deleted family" when the row is anonymized; otherwise the actual
  // household name. Added so the coach schedule can label anonymized
  // history without a second lookup. ADR 034.
  householdName: z.string().optional(),
  // True when the lesson's LA calendar date falls inside a pool closure at
  // its own pool. The coach schedule renders a small "Pool closed" badge
  // next to the row so he remembers to reach out and reschedule.
  poolClosed: z.boolean().optional(),
});
export type CoachScheduleLessonItem = z.infer<typeof CoachScheduleLessonItemSchema>;

export const CoachScheduleItemSchema = z.discriminatedUnion("type", [
  CoachScheduleLessonItemSchema,
  ScheduleTravelBufferItemSchema,
  ScheduleOpenSlotItemSchema,
]);
export type CoachScheduleItem = z.infer<typeof CoachScheduleItemSchema>;

export const CoachLessonDetailSchema = z.object({
  id: z.string().uuid(),
  // Identity fields are nullable on anonymized rows per ADR 034.
  householdId: z.string().uuid().nullable(),
  householdName: z.string().nullable(),
  locationId: z.string().uuid().nullable(),
  locationName: z.string(),
  locationAddress: z.string().nullable(),
  locationCity: z.string().nullable(),
  locationState: z.string().nullable(),
  locationZip: z.string().nullable(),
  isHomePool: z.boolean(),
  startsAt: z.string().datetime({ offset: true }),
  durationMinutes: LessonDurationMinutesSchema,
  type: LessonTypeSchema,
  status: LessonStatusSchema,
  swimmers: z.array(CoachLessonDetailSwimmerSchema),
  expiresAt: z.string().datetime({ offset: true }).nullable(),
  approvedAt: z.string().datetime({ offset: true }).nullable(),
  declinedAt: z.string().datetime({ offset: true }).nullable(),
  declineReason: z.string().nullable(),
  movedAt: z.string().datetime({ offset: true }).nullable(),
  previousStartsAt: z.string().datetime({ offset: true }).nullable(),
  createdAt: z.string().datetime({ offset: true }),
  // Family + booking panels for the lesson-detail page. Both are null on
  // anonymized rows (ADR 034) — the Family/Booking cards on the client
  // hide when they're missing. `family` also carries the derived
  // approximatePrivateHours so the client does zero pricing math.
  family: CoachLessonDetailFamilySchema.nullable(),
  booking: CoachLessonDetailBookingSchema.nullable(),
  // Anonymization markers (ADR 034). Non-null on rows whose household was
  // deleted. When set, householdName is "Deleted family", locationName is
  // the coarse snapshot ("Home pool" or named-pool name), swimmers is [],
  // and the address columns are null.
  anonymizedAt: z.string().datetime({ offset: true }).nullable().optional(),
  locationSnapshot: z.string().nullable().optional(),
  swimmerCount: z.number().int().nullable().optional(),
  // ADR 036 Phase 8 Part B Stop 3 piece 4: current outstanding charge
  // for this lesson, in positive cents. Populated on live rows; null
  // on anonymized rows (no household balance to refund to) and on
  // free / already-refunded lessons. The coach cancel/decline/no-show
  // confirmation dialogs read this to show the refund amount that
  // goes back to the family.
  chargeAmountCents: z.number().int().nonnegative().nullable().optional(),
});
export type CoachLessonDetail = z.infer<typeof CoachLessonDetailSchema>;

// ── Coach batch detail ─────────────────────────────────────────────────────────

// One lesson row in the batch detail view. Lean on purpose — the row renders
// an at-a-glance list and taps through to /coach/lessons/[id] for full detail.
export const CoachBatchLessonSchema = z.object({
  id: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
  durationMinutes: LessonDurationMinutesSchema,
  type: LessonTypeSchema,
  status: LessonStatusSchema,
  locationId: z.string().uuid(),
  locationName: z.string(),
  swimmers: z.array(LessonSwimmerSchema),
  // Outstanding charge in positive cents. Null when the lesson is free or
  // its charge was already refunded.
  chargeAmountCents: z.number().int().nonnegative().nullable(),
});
export type CoachBatchLesson = z.infer<typeof CoachBatchLessonSchema>;

export const CoachBatchDetailSchema = z.object({
  id: z.string().uuid(),
  mode: z.enum(["manual", "weekly"]),
  householdId: z.string().uuid(),
  householdName: z.string().nullable(),
  // Longest-standing owner whose profile is still active.
  ownerFullName: z.string().nullable(),
  balanceCents: z.number().int(),
  // Full name of the household member who submitted the batch, snapshotted
  // from profiles.full_name at read time (not frozen — a later rename
  // propagates).
  createdByName: z.string().nullable(),
  createdAt: z.string().datetime({ offset: true }),
  // Ordered by startsAt ascending. Cancelled/no-show lessons are included
  // (the UI shows them with their status).
  lessons: z.array(CoachBatchLessonSchema),
  // What DELETE /coach/batches/:id/remaining would cancel right now, judged
  // by the server clock: upcoming lessons that are pending or approved.
  cancelRemaining: z.object({
    lessonCount: z.number().int().nonnegative(),
    refundCents: z.number().int().nonnegative(),
  }),
});
export type CoachBatchDetail = z.infer<typeof CoachBatchDetailSchema>;

export const AvailabilityPreviewQuerySchema = z.object({
  from: DateStringSchema,
  days: z
    .string()
    .transform((value) => parseInt(value, 10))
    .pipe(z.number().int().min(1).max(31)),
});
export type AvailabilityPreviewQuery = z.infer<typeof AvailabilityPreviewQuerySchema>;

export const AvailabilityPreviewDaySchema = z.object({
  date: DateStringSchema,
  state: z.enum(["open", "closed"]),
  windows: z.array(TeachingWindowSchema),
});
export type AvailabilityPreviewDay = z.infer<typeof AvailabilityPreviewDaySchema>;

export const AvailabilityPreviewResponseSchema = z.object({
  days: z.array(AvailabilityPreviewDaySchema),
});
export type AvailabilityPreviewResponse = z.infer<typeof AvailabilityPreviewResponseSchema>;

// ── Coach week schedule ────────────────────────────────────────────────────────

export const CoachWeekScheduleQuerySchema = z.object({
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((s) => !isNaN(new Date(s).getTime()), { message: "Invalid date" }),
});
export type CoachWeekScheduleQuery = z.infer<typeof CoachWeekScheduleQuerySchema>;

export const CoachWeekScheduleDaySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  items: CoachScheduleLessonItemSchema.array(),
  // Coach's teaching hours for this LA calendar day (post-overrides).
  // Empty = day off. The week grid reads this for "Not available" shading
  // and for computing open blocks (teaching windows minus lessons, ≥60 min).
  teachingWindows: z.array(TeachingWindowSchema),
});
export type CoachWeekScheduleDay = z.infer<typeof CoachWeekScheduleDaySchema>;

export const CoachWeekScheduleResponseSchema = z.object({
  days: CoachWeekScheduleDaySchema.array(),
});
export type CoachWeekScheduleResponse = z.infer<typeof CoachWeekScheduleResponseSchema>;

// ── Coach booking (ADR 029) ──────────────────────────────────────────────────

// How the coach-booked lesson is paid (ADR 036 §4). `balance` charges the
// family's balance like a parent booking — the server refuses with
// insufficient_balance if the household can't cover it. `free` marks the
// lesson as a comp (no charge, no refund on cancel) and writes a
// `free_lesson` ledger marker for audit completeness.
export const CoachChargeTypeSchema = z.enum(["balance", "free"]);
export type CoachChargeType = z.infer<typeof CoachChargeTypeSchema>;

export const CoachCreateLessonBodySchema = z.object({
  householdId: z.string().uuid(),
  swimmerIds: z.array(z.string().uuid()).min(1).max(4),
  locationId: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
  durationMinutes: LessonDurationMinutesSchema,
  // overrideWindow = "may I proceed if there are warnings?". Zero warnings
  // → the flag is a no-op. One or more warnings → every one must appear
  // true in acknowledgedWarnings OR the server returns 409.
  overrideWindow: z.boolean().default(false),
  acknowledgedWarnings: CoachBookingWarningsSchema.default({}),
  // ADR 036 Phase 4. Defaults to 'balance' so a coach that forgets to
  // pass the field doesn't accidentally give a free lesson.
  chargeType: CoachChargeTypeSchema.default("balance"),
});
export type CoachCreateLessonBody = z.infer<typeof CoachCreateLessonBodySchema>;

// 409 body shape: the server-computed warnings the coach has not yet
// acknowledged. The UI re-renders its warnings card from this payload.
export const CoachCreateLessonWarningsResponseSchema = z.object({
  error: z.literal("warnings_not_acknowledged"),
  warnings: CoachBookingWarningsSchema,
});
export type CoachCreateLessonWarningsResponse = z.infer<
  typeof CoachCreateLessonWarningsResponseSchema
>;

// ── Coach household search ──────────────────────────────────────────────────

export const COACH_HOUSEHOLD_SEARCH_MIN_LENGTH = 2;

// Either `q` (contains search across swimmer/member/household name) or
// `householdId` (direct lookup for the /coach/book pre-fill path from
// /coach/swimmers/[id]). Both set: householdId wins. Neither set: empty.
export const CoachHouseholdSearchQuerySchema = z.object({
  q: z.string().trim().optional(),
  householdId: z.string().uuid().optional(),
  limit: z
    .string()
    .transform((value) => parseInt(value, 10))
    .pipe(z.number().int().min(1).max(50))
    .optional(),
});
export type CoachHouseholdSearchQuery = z.infer<typeof CoachHouseholdSearchQuerySchema>;

// Archived swimmers appear in the household search so the picker can grey
// them out, but we only expose the fact that they're archived — never the
// archivedAt timestamp. The parent can't see when their own swimmer was
// archived, and the coach has no need to either.
export const CoachHouseholdSearchSwimmerSchema = z.object({
  id: z.string().uuid(),
  firstName: z.string(),
  lastName: z.string(),
  isArchived: z.boolean(),
});
export type CoachHouseholdSearchSwimmer = z.infer<typeof CoachHouseholdSearchSwimmerSchema>;

export const CoachHouseholdSearchResultSchema = z.object({
  householdId: z.string().uuid(),
  householdName: z.string(),
  memberFullNames: z.array(z.string()),
  swimmers: z.array(CoachHouseholdSearchSwimmerSchema),
  homePoolLocationId: z.string().uuid().nullable(),
});
export type CoachHouseholdSearchResult = z.infer<typeof CoachHouseholdSearchResultSchema>;

export const CoachHouseholdSearchResponseSchema = z.array(CoachHouseholdSearchResultSchema);

// ── Batch booking (ADR 030) ──────────────────────────────────────────────────

// A batch is 1 to 20 lessons submitted together through POST /lessons/batch
// (parents only). Manual mode supplies the explicit start times; weekly mode
// supplies a weekday set, a time of day, a start date, and a week count.
export const BATCH_LESSON_MIN = 1;
export const BATCH_LESSON_MAX = 20;

export const BatchModeSchema = z.enum(["manual", "weekly"]);
export type BatchMode = z.infer<typeof BatchModeSchema>;

const REPEATED_SWIMMER_MESSAGE = "A swimmer can only be on a lesson once.";

function hasDistinctSwimmers(swimmerIds: string[]): boolean {
  return new Set(swimmerIds).size === swimmerIds.length;
}

export const BatchPickSchema = z
  .object({
    startsAt: z.string().datetime({ offset: true }),
    durationMinutes: LessonDurationMinutesSchema,
    // Per-pick swimmers (ADR 030 phase 2 update). Each pick captures the
    // swimmer set the parent chose at tap time, so a Multiple batch can
    // interleave different kids and the server books each lesson against
    // the pick's own list rather than a batch-wide one.
    swimmerIds: z.array(z.string().uuid()).min(1).max(4),
  })
  .superRefine((value, ctx) => {
    if (!hasDistinctSwimmers(value.swimmerIds)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["swimmerIds"],
        message: REPEATED_SWIMMER_MESSAGE,
      });
    }
    // ADR 043 length-for-group rule — per-pick parent-only check. Guard
    // against counts the base .min(1).max(4) rejects.
    const count = value.swimmerIds.length;
    if (count < 1 || count > 4) return;
    if (!isParentBookableLength(value.durationMinutes, count as 1 | 2 | 3 | 4)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["durationMinutes"],
        params: { tag: "invalid_length_for_group_size" },
        message: `A ${count}-swimmer lesson can't be ${value.durationMinutes} minutes.`,
      });
    }
  });
export type BatchPick = z.infer<typeof BatchPickSchema>;

// Shape of each returned pick in the preview response. `index` is the
// stable position inside the full candidate list (manual: picks array
// index; weekly: expanded index 0..weekdays.length*weeks-1).
export const BatchPickStateSchema = z.enum([
  "available",
  "unavailable",
  "too_soon",
  "past",
  "not_open_yet",
  "outside_hours",
  "blocked_time",
  "day_closed",
  "pool_closed",
  "conflicts_batch",
]);
export type BatchPickState = z.infer<typeof BatchPickStateSchema>;

export const BatchPickSuggestionSchema = z.object({
  startsAt: z.string().datetime({ offset: true }),
});

export const BatchPreviewPickSchema = z.object({
  index: z.number().int().nonnegative(),
  startsAt: z.string().datetime({ offset: true }),
  durationMinutes: LessonDurationMinutesSchema,
  // Echo back the pick's swimmers so the Review sheet can show each row's
  // first names without re-indexing against the request body.
  swimmerIds: z.array(z.string().uuid()).min(1).max(4),
  state: BatchPickStateSchema,
  reason: z.string().optional(),
  suggestions: z.array(BatchPickSuggestionSchema).max(3).optional(),
});
export type BatchPreviewPick = z.infer<typeof BatchPreviewPickSchema>;

// Each pick's startsAt in manual picks must be unique — duplicates are a
// client bug, not a silent dedupe.
function picksHaveDistinctStarts(
  picks: { startsAt: string }[],
): boolean {
  return new Set(picks.map((p) => p.startsAt)).size === picks.length;
}

// Discriminated-union members must be raw ZodObjects. The cross-field
// invariants (manual picks are distinct; weekly expands to [MIN, MAX]
// lessons; weekdays are unique) live in a shared `superRefine` applied to
// the union below.
const batchManualBase = z.object({
  mode: z.literal("manual"),
  householdId: z.string().uuid(),
  locationId: z.string().uuid(),
  // Each pick carries its own durationMinutes + swimmerIds. One batch can
  // mix 30, 45, and 60-minute lessons across different swimmers; the
  // household and pool stay batch-wide.
  picks: z.array(BatchPickSchema).min(BATCH_LESSON_MIN).max(BATCH_LESSON_MAX),
});

// A single (weekday, time, length) entry in a recurring batch's pattern. For
// example Tue 4:30 PM, 45 min. The pattern is an ordered list of these; the
// server expands each entry across N weeks starting from `startDate`. Each
// entry's lesson length is independent of the others.
export const BatchPatternPairSchema = z.object({
  // ISO weekday (1=Mon … 7=Sun).
  weekday: z.number().int().min(1).max(7),
  // Local America/Los_Angeles time, zero-padded. Example: "16:30".
  timeOfDay: z.string().regex(/^\d{2}:\d{2}$/, "timeOfDay must be HH:MM"),
  durationMinutes: LessonDurationMinutesSchema,
  // Per-entry swimmers. Each candidate expanded from this pair inherits
  // this list so a recurring series can run different kids on different
  // (weekday, time) slots. See ADR 030 phase 2.
  swimmerIds: z.array(z.string().uuid()).min(1).max(4),
});
export type BatchPatternPair = z.infer<typeof BatchPatternPairSchema>;

// Shape of the booking_batches.weekly_pattern jsonb column (ADR 030 phase 2).
//
// The stored pattern is HISTORY ONLY. Nothing re-expands it — concrete lessons
// (including per-lesson swimmer sets) are already materialized in `lessons`
// and `lesson_swimmers` at submit time. Cancel-remaining reads from `lessons`,
// not from the pattern, and the email outbox payload embeds the pattern as an
// archival snapshot that no renderer currently reads.
//
// Writes always carry swimmerIds (see BatchPatternPairSchema). Reads use the
// looser StoredWeeklyPatternReadSchema below so rows written before ADR 030
// phase 2 — which are missing swimmerIds — still parse.
export const StoredWeeklyPatternSchema = z.array(BatchPatternPairSchema).min(1);
export type StoredWeeklyPattern = z.infer<typeof StoredWeeklyPatternSchema>;

const StoredWeeklyPatternPairReadSchema = BatchPatternPairSchema.extend({
  swimmerIds: z.array(z.string().uuid()).min(1).max(4).optional(),
});
export const StoredWeeklyPatternReadSchema = z
  .array(StoredWeeklyPatternPairReadSchema)
  .min(1);
export type StoredWeeklyPatternRead = z.infer<typeof StoredWeeklyPatternReadSchema>;

const batchWeeklyBase = z.object({
  mode: z.literal("weekly"),
  householdId: z.string().uuid(),
  locationId: z.string().uuid(),
  // Ordered list of (weekday, time, duration, swimmerIds) entries. The
  // expanded candidate list is pattern.length * weeks lessons; order inside
  // the pattern determines the stable index assignment, and each candidate
  // inherits its swimmer set from the entry it was expanded from.
  pattern: z.array(BatchPatternPairSchema).min(1).max(BATCH_LESSON_MAX),
  // LA calendar date of the first candidate week. Example: "2026-11-02".
  startDate: z.string().date("startDate must be a real date, YYYY-MM-DD"),
  weeks: z.number().int().min(1).max(BATCH_LESSON_MAX),
});

type BatchInvariantBody =
  | z.infer<typeof batchManualBase>
  | (z.infer<typeof batchWeeklyBase> & { overrides?: unknown; skips?: unknown });

const CLOCK_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

// Parents only. BatchPickSchema already checks manual picks. The coach can
// repeat any length for any group, so this stays out of applyBatchInvariants.
function applyParentBatchInvariants(
  body: BatchInvariantBody,
  ctx: z.RefinementCtx,
): void {
  applyBatchInvariants(body, ctx);
  if (body.mode !== "weekly") return;
  body.pattern.forEach((pair, index) => {
    const count = pair.swimmerIds.length as 1 | 2 | 3 | 4;
    if (isParentBookableLength(pair.durationMinutes, count)) return;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["pattern", index, "durationMinutes"],
      params: { tag: "invalid_length_for_group_size" },
      message: `A ${count}-swimmer lesson can't be ${pair.durationMinutes} minutes.`,
    });
  });
}

function applyBatchInvariants(body: BatchInvariantBody, ctx: z.RefinementCtx): void {
  if (body.mode === "manual") {
    if (!picksHaveDistinctStarts(body.picks)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["picks"],
        message: "picks must have distinct startsAt values",
      });
    }
    return;
  }
  // weekly
  body.pattern.forEach((pair, index) => {
    if (!CLOCK_TIME_PATTERN.test(pair.timeOfDay)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pattern", index, "timeOfDay"],
        message: "timeOfDay must be a real time, HH:MM",
      });
    }
    if (!hasDistinctSwimmers(pair.swimmerIds)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pattern", index, "swimmerIds"],
        message: REPEATED_SWIMMER_MESSAGE,
      });
    }
  });
  const patternKeys = body.pattern.map((pair) => `${pair.weekday}@${pair.timeOfDay}`);
  if (new Set(patternKeys).size !== patternKeys.length) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["pattern"],
      message: "pattern pairs must be unique on (weekday, timeOfDay)",
    });
  }
  const expanded = body.pattern.length * body.weeks;
  if (expanded < BATCH_LESSON_MIN) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["weeks"],
      message: `A batch must have at least ${BATCH_LESSON_MIN} ${BATCH_LESSON_MIN === 1 ? "lesson" : "lessons"}.`,
    });
  }
  if (expanded > BATCH_LESSON_MAX) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["weeks"],
      message: `A batch cannot have more than ${BATCH_LESSON_MAX} lessons.`,
    });
  }
}

// Preview body. For weekly mode the server expands candidates from the four
// fields and runs the slot engine for each.
export const BatchPreviewBodySchema = z.discriminatedUnion("mode", [
  batchManualBase,
  batchWeeklyBase,
]).superRefine(applyParentBatchInvariants);
export type BatchPreviewBody = z.infer<typeof BatchPreviewBodySchema>;

export const BatchPreviewResponseSchema = z.object({
  needsApproval: z.boolean(),
  picks: z.array(BatchPreviewPickSchema),
});
export type BatchPreviewResponse = z.infer<typeof BatchPreviewResponseSchema>;

// Submit body. Manual mode submits the same shape as preview. Weekly mode
// adds `overrides` (per-expanded-index replacement startsAt) and `skips`
// (indexes to drop).
export const BatchWeeklyOverrideSchema = z.object({
  index: z.number().int().nonnegative(),
  startsAt: z.string().datetime({ offset: true }),
});
export type BatchWeeklyOverride = z.infer<typeof BatchWeeklyOverrideSchema>;

const batchWeeklySubmitBase = batchWeeklyBase.extend({
  overrides: z.array(BatchWeeklyOverrideSchema).max(BATCH_LESSON_MAX).default([]),
  skips: z.array(z.number().int().nonnegative()).max(BATCH_LESSON_MAX).default([]),
});

export const BatchSubmitBodySchema = z.discriminatedUnion("mode", [
  batchManualBase,
  batchWeeklySubmitBase,
]).superRefine(applyParentBatchInvariants);
export type BatchSubmitBody = z.infer<typeof BatchSubmitBodySchema>;

export const BatchSubmitSuccessResponseSchema = z.object({
  batchId: z.string().uuid(),
  mode: BatchModeSchema,
  lessonIds: z.array(z.string().uuid()),
  confirmedCount: z.number().int().nonnegative(),
  pendingCount: z.number().int().nonnegative(),
  // Signed token covering the confirmedCount approved lessons. The
  // post-booking "Add all to calendar" button links to
  // /calendar/<calendarToken>, which serves the .ics without a session.
  // Null when no lesson is confirmed (every lesson is still pending Jason).
  calendarToken: z.string().nullable(),
});
export type BatchSubmitSuccessResponse = z.infer<typeof BatchSubmitSuccessResponseSchema>;

export const BatchConflictPickSchema = z.object({
  index: z.number().int().nonnegative(),
  startsAt: z.string().datetime({ offset: true }),
  state: BatchPickStateSchema,
  reason: z.string().optional(),
});
export type BatchConflictPick = z.infer<typeof BatchConflictPickSchema>;

export const BatchSubmitConflictResponseSchema = z.object({
  error: z.literal("picks_conflict"),
  conflicts: z.array(BatchConflictPickSchema).min(1),
});
export type BatchSubmitConflictResponse = z.infer<typeof BatchSubmitConflictResponseSchema>;

// ── Coach batch booking (ADR TODO coach-batch) ────────────────────────────
//
// POST /coach/batches/preview and POST /coach/batches. Same pipeline as
// parent batch (one tx, one email, parent-style flagging for unavailable
// slots in Multiple + Weekly). Coach differences: bypass the 16-hour notice
// window, book straight to approved, per-batch chargeType (balance | free),
// and per-pick pool fallback when the chosen shared pool is closed on a
// given date. Home pool is never swapped (ADR 040).

const coachBatchManualPreviewBase = batchManualBase.extend({
  chargeType: CoachChargeTypeSchema.default("balance"),
});
const coachBatchWeeklyPreviewBase = batchWeeklyBase.extend({
  chargeType: CoachChargeTypeSchema.default("balance"),
});

export const CoachBatchPreviewBodySchema = z
  .discriminatedUnion("mode", [coachBatchManualPreviewBase, coachBatchWeeklyPreviewBase])
  .superRefine(applyBatchInvariants);
export type CoachBatchPreviewBody = z.infer<typeof CoachBatchPreviewBodySchema>;

// A single pick's pool-fallback decision from preview, echoed back on
// submit so the server can verify the closure state hasn't drifted since
// the coach saw the swap.
export const CoachBatchConfirmedPoolMoveSchema = z.object({
  pickIndex: z.number().int().nonnegative(),
  resolvedLocationId: z.string().uuid(),
});
export type CoachBatchConfirmedPoolMove = z.infer<
  typeof CoachBatchConfirmedPoolMoveSchema
>;

const coachBatchManualSubmitBase = batchManualBase.extend({
  chargeType: CoachChargeTypeSchema.default("balance"),
  confirmedPoolMoves: z
    .array(CoachBatchConfirmedPoolMoveSchema)
    .max(BATCH_LESSON_MAX)
    .default([]),
});
const coachBatchWeeklySubmitBase = batchWeeklySubmitBase.extend({
  chargeType: CoachChargeTypeSchema.default("balance"),
  confirmedPoolMoves: z
    .array(CoachBatchConfirmedPoolMoveSchema)
    .max(BATCH_LESSON_MAX)
    .default([]),
});

export const CoachBatchSubmitBodySchema = z
  .discriminatedUnion("mode", [coachBatchManualSubmitBase, coachBatchWeeklySubmitBase])
  .superRefine(applyBatchInvariants);
export type CoachBatchSubmitBody = z.infer<typeof CoachBatchSubmitBodySchema>;

// Preview pick extension for coach: carries the resolved location for this
// specific pick (may differ from body.locationId when the server moves a
// closed-pool pick to the household's shared default), a flag the Review
// sheet uses to render the "Pool: X → Y" marker, and the per-pick price so
// the Review total matches the server's balance check.
export const CoachBatchPreviewPickSchema = BatchPreviewPickSchema.extend({
  resolvedLocationId: z.string().uuid(),
  poolMoved: z.boolean(),
  priceCents: z.number().int().nonnegative(),
});
export type CoachBatchPreviewPick = z.infer<typeof CoachBatchPreviewPickSchema>;

export const CoachBatchPreviewResponseSchema = z.object({
  picks: z.array(CoachBatchPreviewPickSchema),
  // Sum of per-pick prices. Clients display this on the Review sheet; the
  // server computes it again at submit time under the balance lock.
  totalCents: z.number().int().nonnegative(),
  balanceCents: z.number().int(),
  insufficientBalance: z.boolean(),
  // Set only when insufficientBalance === true and chargeType === "balance".
  shortfallCents: z.number().int().positive().optional(),
});
export type CoachBatchPreviewResponse = z.infer<typeof CoachBatchPreviewResponseSchema>;

// ── Coach approve-pending (ADR 030 phase 3) ───────────────────────────────
//
// PATCH /coach/lessons/batch/:batchId/approve-pending flips every pending
// lesson in a batch to approved in one transaction, snapshots+bumps each
// one's calendar_sequence, writes one audit row and one batch_approved
// outbox row covering only the newly approved lessons.

export const CoachBatchApproveResponseSchema = z.object({
  batchId: z.string().uuid(),
  approvedLessonIds: z.array(z.string().uuid()),
  approvedCount: z.number().int().nonnegative(),
});
export type CoachBatchApproveResponse = z.infer<typeof CoachBatchApproveResponseSchema>;

// PATCH /coach/batches/:id/decline-pending declines every pending lesson in
// the batch, refunds each charge, and sends the family one email.
export const CoachBatchDeclineResponseSchema = z.object({
  batchId: z.string().uuid(),
  declinedLessonIds: z.array(z.string().uuid()),
  declinedCount: z.number().int().nonnegative(),
  totalRefundAmountCents: z.number().int().nonnegative(),
  newBalanceCents: z.number().int(),
});
export type CoachBatchDeclineResponse = z.infer<typeof CoachBatchDeclineResponseSchema>;

// ── Parent cancel-remaining (ADR 030 phase 3) ─────────────────────────────
//
// DELETE /lessons/batch/:batchId/remaining cancels every future-dated
// pending or approved lesson in the batch in one transaction. CANCEL
// VEVENTs ship for the lessons that had invites; pending ones appear in
// the body text only.

export const BatchCancelRemainingResponseSchema = z.object({
  batchId: z.string().uuid(),
  canceledLessonIds: z.array(z.string().uuid()),
  canceledCount: z.number().int().nonnegative(),
  // Total positive cents refunded to the household's balance across every
  // cancelled lesson in this call. Zero when all cancelled lessons were
  // free (no matching lesson_charge rows). Clients summing the preview
  // against this should expect exact equality: both come from the
  // authoritative ledger charge amounts.
  totalRefundAmountCents: z.number().int().nonnegative(),
  // Household balance (cents) after the refund(s) land. Clients render
  // this on the post-cancel confirmation so the parent doesn't have to
  // round-trip to /me/balance to see the new total.
  newBalanceCents: z.number().int(),
});
export type BatchCancelRemainingResponse = z.infer<typeof BatchCancelRemainingResponseSchema>;

export type CoachHouseholdSearchResponse = z.infer<typeof CoachHouseholdSearchResponseSchema>;

// ── Coach bulk cancel (ADR 033) ───────────────────────────────────────────────

// Hard cap on the message length. Reused as the decline_reason for pending
// lessons declined by the operation, so it matches DECLINE_REASON_MAX_LENGTH.
export const BULK_CANCEL_MESSAGE_MAX_LENGTH = DECLINE_REASON_MAX_LENGTH;

// LA calendar date, YYYY-MM-DD.
const LaDateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => !Number.isNaN(new Date(value).getTime()), {
    message: "Invalid date",
  });

// LA wall-clock time, HH:MM on a 15-minute step. Matches
// QuarterHourTimeStringSchema's shape; declared locally so this file stays
// self-contained for the bulk-cancel exports.
const LaTimeStringSchema = z
  .string()
  .regex(/^\d{2}:\d{2}$/)
  .refine(
    (value) => {
      const parts = value.split(":");
      const hour = Number.parseInt(parts[0] ?? "", 10);
      const minute = Number.parseInt(parts[1] ?? "", 10);
      if (Number.isNaN(hour) || Number.isNaN(minute)) return false;
      if (hour < 0 || hour > 23) return false;
      if (minute !== 0 && minute !== 15 && minute !== 30 && minute !== 45) return false;
      return true;
    },
    { message: "Time must be HH:MM on a 15-minute step." },
  );

// Both-or-neither time window, with end strictly after start. The DB CHECKs
// mirror this (bulk_cancellations_time_window_pair, bulk_cancellations_
// end_after_start_time) so bypassing the schema still fails at the DB.
const BulkCancelRangeSchema = z
  .object({
    startDate: LaDateStringSchema,
    endDate: LaDateStringSchema,
    locationId: z.string().uuid().optional(),
    startTime: LaTimeStringSchema.optional(),
    endTime: LaTimeStringSchema.optional(),
  })
  .refine((data) => data.endDate >= data.startDate, {
    message: "endDate must be on or after startDate",
    path: ["endDate"],
  })
  .refine(
    (data) =>
      (data.startTime === undefined && data.endTime === undefined) ||
      (data.startTime !== undefined && data.endTime !== undefined),
    { message: "startTime and endTime must both be set or both omitted", path: ["endTime"] },
  )
  .refine(
    (data) =>
      data.startTime === undefined ||
      data.endTime === undefined ||
      data.endTime > data.startTime,
    { message: "endTime must be after startTime", path: ["endTime"] },
  );

export const BulkCancelPreviewBodySchema = BulkCancelRangeSchema;
export type BulkCancelPreviewBody = z.infer<typeof BulkCancelPreviewBodySchema>;

export const BulkCancelPreviewLessonSchema = z.object({
  lessonId: z.string().uuid(),
  householdId: z.string().uuid(),
  householdName: z.string(),
  status: z.enum(["approved", "pending"]),
  startsAt: z.string().datetime({ offset: true }),
  startsAtLocalDisplay: z.string(),
  durationMinutes: LessonDurationMinutesSchema,
  locationId: z.string().uuid(),
  locationName: z.string(),
  swimmerFirstNames: z.array(z.string()),
  // Outstanding lesson_charge for this lesson, the amount that goes back to
  // the family's balance. 0 for free or already-refunded lessons.
  refundCents: z.number().int().nonnegative(),
});
export type BulkCancelPreviewLesson = z.infer<typeof BulkCancelPreviewLessonSchema>;

// ADR 036 Phase 8 Part B: per-household refund rollup. One entry per
// household that has at least one in-scope lesson, totalRefundCents =
// sum of the outstanding lesson_charge ledger rows for that household's
// in-scope lessons. Free lessons contribute 0. Shown in the bulk-cancel
// preview as "Family → $X" so the coach sees per-family refund impact
// before confirming.
export const BulkCancelPerHouseholdRefundSchema = z.object({
  householdId: z.string().uuid(),
  householdName: z.string(),
  totalRefundCents: z.number().int().nonnegative(),
});
export type BulkCancelPerHouseholdRefund = z.infer<typeof BulkCancelPerHouseholdRefundSchema>;

export const BulkCancelPreviewResponseSchema = z.object({
  startDate: LaDateStringSchema,
  endDate: LaDateStringSchema,
  // Echoed back so the preview UI can render a confirmed window label
  // alongside the user's inputs (and so a stale UI state doesn't disagree
  // with the server's view of what was previewed).
  startTime: LaTimeStringSchema.nullable(),
  endTime: LaTimeStringSchema.nullable(),
  locationId: z.string().uuid().nullable(),
  locationName: z.string().nullable(),
  approvedCount: z.number().int().nonnegative(),
  pendingCount: z.number().int().nonnegative(),
  householdCount: z.number().int().nonnegative(),
  lessons: z.array(BulkCancelPreviewLessonSchema),
  // Per-family refund totals computed server-side from the ledger (ADR
  // 036 Phase 8 Part B). The browser never sums charges itself.
  perHouseholdRefunds: z.array(BulkCancelPerHouseholdRefundSchema),
});
export type BulkCancelPreviewResponse = z.infer<typeof BulkCancelPreviewResponseSchema>;

export const BulkCancelConfirmBodySchema = BulkCancelRangeSchema.and(
  z.object({
    message: z.string().max(BULK_CANCEL_MESSAGE_MAX_LENGTH).optional(),
    // Default UI selection is true: write a day-off override (null pool) or a
    // per-day blocked_times row per LA date (pool filtered) so the cleared
    // slots can't be rebooked in the same range.
    blockRange: z.boolean(),
    // Only matters when startTime/endTime are set. "whole_day" cancels lessons
    // in the window but blocks the full day; omitted or "window" blocks just
    // the window.
    blockScope: z.enum(["window", "whole_day"]).optional(),
  }),
);
export type BulkCancelConfirmBody = z.infer<typeof BulkCancelConfirmBodySchema>;

export const BulkCancelConfirmResponseSchema = z.object({
  bulkCancellationId: z.string().uuid(),
  canceledLessonCount: z.number().int().nonnegative(),
  declinedLessonCount: z.number().int().nonnegative(),
  affectedHouseholdCount: z.number().int().nonnegative(),
  blockApplied: z.boolean(),
});
export type BulkCancelConfirmResponse = z.infer<typeof BulkCancelConfirmResponseSchema>;
