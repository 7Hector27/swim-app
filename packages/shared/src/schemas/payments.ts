import { z } from "zod";

import { LessonDurationMinutesSchema } from "./booking";

// Swimmer count used by the pricing module and all payment flows. The value
// never comes from the browser directly on checkout bodies — the server reads
// it from the household row for lesson charges — but it does appear in topup
// and package bodies to pick which price tier applies.
export const SwimmerCountSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);
export type SwimmerCount = z.infer<typeof SwimmerCountSchema>;

export const PackageTierSchema = z.enum(["cannonball", "deep_end"]);
export type PackageTier = z.infer<typeof PackageTierSchema>;

// Mirrors the Postgres enum of the same name. The server writes the enum
// value; the client only reads it (via the ledger history endpoint).
export const BalanceEntryTypeSchema = z.enum([
  "card_topup",
  "package_purchase",
  "package_bonus",
  "lesson_charge",
  "refund_to_balance",
  "coach_adjustment",
  "free_lesson",
  // ADR 036 Phase 8 Part B — cash-out refund engine. `cash_refund` rows
  // record a Stripe refund issued back to the original card; `balance_
  // writeoff` rows absorb unused bonus / coach gifts that can't be
  // refunded off-platform. Both are negative amounts in the ledger.
  "cash_refund",
  "balance_writeoff",
  // ADR 043: coach-initiated credit for a legacy out-of-band package.
  // Positive amount = hours × 12000 cents (1-kid rate). Written together
  // with an householdAuditLog row in the same transaction.
  "legacy_hours_import",
]);
export type BalanceEntryType = z.infer<typeof BalanceEntryTypeSchema>;

// Shape of one household_balance_ledger row as returned to the balance history
// view. `householdId` is nullable to carry rows whose household has been
// anonymized by the account-deletion flow — the ledger row survives for tax
// retention, stripped of identifying columns.
export const LedgerEntrySchema = z.object({
  id: z.string().uuid(),
  householdId: z.string().uuid().nullable(),
  entryType: BalanceEntryTypeSchema,
  amountCents: z.number().int(),
  lessonId: z.string().uuid().nullable(),
  stripeCheckoutSessionId: z.string().nullable(),
  stripePaymentIntentId: z.string().nullable(),
  actorId: z.string().uuid().nullable(),
  reason: z.string().nullable(),
  createdAt: z.string().datetime({ offset: true }),
});
export type LedgerEntry = z.infer<typeof LedgerEntrySchema>;

// Response shape for GET /me/balance. Balance is the authoritative integer
// cents figure; approximatePrivateHours is a derived convenience computed by
// the server from the pricing module so the client never does the math.
// effectiveUsualGroupSize (ADR 043) is what the parent balance card labels
// off (private / 2-kid / 3-kid / 4-kid), and what the "See what this
// covers" grid defaults to.
//
// alwaysChargeOneKidRate and allowFourKidLessons are this family's own
// per-household flags, returned so the balance card can (a) explain in a
// tooltip when every lesson is charged at the 1-swimmer rate and (b)
// offer the 4-kid column in the coverage grid when the family is allowed
// to self-book 4-kid lessons. They are not coach-only internals — they
// describe the terms this family is billed under, and the parent sees
// their effect on every lesson price regardless.
export const BalanceResponseSchema = z.object({
  balanceCents: z.number().int(),
  approximatePrivateHours: z.number().nonnegative(),
  effectiveUsualGroupSize: SwimmerCountSchema,
  alwaysChargeOneKidRate: z.boolean(),
  allowFourKidLessons: z.boolean(),
});
export type BalanceResponse = z.infer<typeof BalanceResponseSchema>;

// Request body for POST /payments/checkout-session. The server computes every
// amount from the pricing module from these pricing inputs alone — the body
// carries no amount, no price, and no household id (that comes from the auth
// session). Both variants use .strict() so a body with an extra `amountCents`
// key (or any other unexpected field) is rejected rather than quietly ignored.
//
// `successReturnTo` is an optional relative path the server uses to build
// the Stripe success_url. Server validates it starts with "/" and contains
// no scheme/host — all browsers and Stripe land the parent back on our
// own domain. Defaults to "/account/balance" when omitted.
const SuccessReturnToSchema = z
  .string()
  .regex(/^\/[^/\\]/, "successReturnTo must be a relative path starting with '/'")
  .refine(
    (value) => !/^(https?:)?\/\//i.test(value) && !value.includes("\\"),
    { message: "successReturnTo must not include a scheme or host" },
  )
  .optional();

// ADR 036 Phase 8 Part B Stop 3 piece 8: single-lesson top-up now
// accepts a quantity (1..20). The API computes the total server-side
// as priceForLesson(duration, swimmerCount) * quantity; the webhook
// recomputes the same product from metadata before crediting the
// balance. 20 is a soft operational ceiling — a parent prepaying a
// season's worth of lessons without a package — and also the point
// where the Deep End package is obviously cheaper, so the UI nudges
// to a package well before this limit.
export const LESSON_TOPUP_MIN_QUANTITY = 1;
export const LESSON_TOPUP_MAX_QUANTITY = 20;

const CheckoutSessionTopupBodySchema = z.object({
  kind: z.literal("topup"),
  lessonTopup: z.object({
    durationMinutes: LessonDurationMinutesSchema,
    swimmerCount: SwimmerCountSchema,
    quantity: z
      .number()
      .int()
      .min(LESSON_TOPUP_MIN_QUANTITY)
      .max(LESSON_TOPUP_MAX_QUANTITY),
  }).strict(),
  successReturnTo: SuccessReturnToSchema,
}).strict();

const CheckoutSessionPackageBodySchema = z.object({
  kind: z.literal("package"),
  packageTier: PackageTierSchema,
  swimmerCount: SwimmerCountSchema,
  successReturnTo: SuccessReturnToSchema,
}).strict();

// "Add credit" for several lessons at once. The browser says which lessons it
// wants to book; the server prices them and charges only what the balance is
// missing. One group per length and swimmer count, so 12 is the most there are.
export const CheckoutLessonGroupSchema = z.object({
  durationMinutes: LessonDurationMinutesSchema,
  swimmerCount: SwimmerCountSchema,
  quantity: z
    .number()
    .int()
    .min(LESSON_TOPUP_MIN_QUANTITY)
    .max(LESSON_TOPUP_MAX_QUANTITY),
}).strict();
export type CheckoutLessonGroup = z.infer<typeof CheckoutLessonGroupSchema>;
export const CHECKOUT_LESSON_GROUPS_MAX = 12;

const CheckoutSessionShortfallBodySchema = z.object({
  kind: z.literal("shortfall"),
  lessons: z.array(CheckoutLessonGroupSchema).min(1).max(CHECKOUT_LESSON_GROUPS_MAX),
  successReturnTo: SuccessReturnToSchema,
}).strict();

export const CheckoutSessionBodySchema = z.discriminatedUnion("kind", [
  CheckoutSessionTopupBodySchema,
  CheckoutSessionShortfallBodySchema,
  CheckoutSessionPackageBodySchema,
]);
export type CheckoutSessionBody = z.infer<typeof CheckoutSessionBodySchema>;

// Response body — the API returns the hosted Stripe URL; the web app redirects
// to it. The session id is returned purely so the client can log it alongside
// an abandonment event if the parent bails out mid-redirect.
export const CheckoutSessionResponseSchema = z.object({
  url: z.string().url(),
  sessionId: z.string(),
});
export type CheckoutSessionResponse = z.infer<typeof CheckoutSessionResponseSchema>;

// GET /me/balance/history — reverse-chronological ledger entries for the
// caller's household, with plain-language `displayType` and the running
// balance after each entry so the client renders a one-row-one-number
// table without re-summing. Paginated via `nextCursor`, the id of the last
// row on the page; the client just hands it back.
export const BalanceHistoryEntrySchema = z.object({
  id: z.string().uuid(),
  entryType: BalanceEntryTypeSchema,
  amountCents: z.number().int(),
  runningBalanceCents: z.number().int(),
  createdAt: z.string().datetime({ offset: true }),
  // Plain-language short label — server-rendered so the client doesn't
  // have to reproduce the "Package: Cannonball (2 swimmers)" / "Jason
  // adjusted" phrasing from ledger fields. For lesson-tied rows this
  // already includes the swimmer names and the LA-formatted lesson
  // date/time, so one row renders as "Lesson · Lily, Aldito · Dec 16,
  // 4:30 PM" without the client doing any composition.
  displayType: z.string(),
  // Raw lesson metadata for the UI to use if it wants its own layout
  // (e.g. a two-line row with swimmers and time stacked, or linking the
  // row to the lesson detail page). Non-null only for lesson-tied
  // entries (lesson_charge, refund_to_balance, free_lesson) whose
  // lesson is still joinable (not deleted, not anonymized). Everything
  // else is null.
  //
  // lessonId: linkable identifier so the coach surface can route to
  //   /coach/lessons/{lessonId}. Null if the lesson was deleted.
  // lessonType: "private" or "family" so the coach row can show
  //   "45 min family" alongside the time.
  // lessonLocationName: pool name. Null if the pool was deleted (the
  //   lesson row survives with a nulled location_id).
  lessonId: z.string().uuid().nullable(),
  lessonStartsAt: z.string().datetime({ offset: true }).nullable(),
  lessonDurationMinutes: z.number().int().positive().nullable(),
  lessonType: z.enum(["private", "family"]).nullable(),
  // Number of swimmers on the lesson. Needed so the UI can pick the right
  // size-aware label ("2-kid" / "3-kid" / "4-kid") instead of folding
  // every family lesson into one "family" copy.
  lessonSwimmerCount: z.number().int().positive().nullable(),
  lessonSwimmerNames: z.string().nullable(),
  lessonLocationName: z.string().nullable(),
  // Package + card snapshot for card_topup / package_purchase /
  // package_bonus rows. Null elsewhere, and null on rows written
  // before migration 0108 (historic topups and packages). packageTier
  // is only set for package rows; cardLast4 is a 4-digit string for
  // any Stripe-paid row whose payment method resolved as a card.
  packageTier: z.enum(["cannonball", "deep_end"]).nullable(),
  cardLast4: z.string().regex(/^\d{4}$/).nullable(),
  // True when the family paid through Link, which doesn't pass card digits on.
  // Absent on every other row, and on Link payments made before this was
  // recorded.
  paidWithLink: z.boolean().optional(),
  // Required on coach_adjustment rows (the DB check constraint enforces
  // that), null everywhere else. Surfaced so the UI can show the reason
  // as a row detail instead of baking it into displayType.
  reason: z.string().nullable(),
});
export type BalanceHistoryEntry = z.infer<typeof BalanceHistoryEntrySchema>;

export const BalanceHistoryResponseSchema = z.object({
  entries: z.array(BalanceHistoryEntrySchema),
  nextCursor: z.string().nullable(),
});
export type BalanceHistoryResponse = z.infer<typeof BalanceHistoryResponseSchema>;

export const BalanceHistoryFilterSchema = z.enum([
  "all",
  "lessons",
  "refunds",
  "adjustments",
]);
export type BalanceHistoryFilter = z.infer<typeof BalanceHistoryFilterSchema>;

// Which ledger rows sit under each filter chip. Money added sits under
// Adjustments with the coach's own changes.
export const BALANCE_HISTORY_FILTER_ENTRY_TYPES: Record<
  Exclude<BalanceHistoryFilter, "all">,
  readonly BalanceEntryType[]
> = {
  lessons: ["lesson_charge", "free_lesson"],
  refunds: ["refund_to_balance", "cash_refund"],
  adjustments: [
    "card_topup",
    "package_purchase",
    "package_bonus",
    "coach_adjustment",
    "balance_writeoff",
    "legacy_hours_import",
  ],
};

export const BalanceHistoryQuerySchema = z.object({
  cursor: z.string().uuid().optional(),
  filter: BalanceHistoryFilterSchema.optional(),
});
export type BalanceHistoryQuery = z.infer<typeof BalanceHistoryQuerySchema>;

// ── Coach-side household-balance views (ADR 036 Phase 6) ─────────────────
//
// GET /coach/households/balances — one row per household with the fields
// Jason needs to glance at the full roster: name, who's in it, how many
// active swimmers, current balance, and when the last ledger move
// happened (so a long-silent family is visibly different from an
// active one). Server filters + sorts + paginates so the UI can
// reflect the roster scale without pulling thousands of rows up front.
// Minimal swimmer tag shown as a chip on the coach families list. First
// name + id only, capped to the first few on the server so one 20-row
// page doesn't balloon when a household has 6 kids. The list card hides
// nothing — any household with >4 swimmers renders a "+N" overflow chip.
export const CoachHouseholdListSwimmerSchema = z.object({
  id: z.string().uuid(),
  firstName: z.string(),
});
export type CoachHouseholdListSwimmer = z.infer<
  typeof CoachHouseholdListSwimmerSchema
>;

export const CoachHouseholdBalanceSummarySchema = z.object({
  householdId: z.string().uuid(),
  householdName: z.string(),
  memberFullNames: z.array(z.string()),
  // Owner (role = owner) profile name, surfaced so the list can show
  // "<parent> · Owner" without the client joining on member order.
  // Null for households where no owner row exists (scrubbed profile).
  ownerFullName: z.string().nullable(),
  activeSwimmerCount: z.number().int().nonnegative(),
  // Active-swimmer first names + ids for the chip row. Capped at 4; the
  // client renders a "+N" overflow if `activeSwimmerCount` exceeds
  // `activeSwimmers.length`.
  activeSwimmers: z.array(CoachHouseholdListSwimmerSchema),
  balanceCents: z.number().int(),
  // Null when the household has no ledger rows at all — the client renders
  // "—" rather than guessing an epoch date.
  lastActivityAt: z.string().datetime({ offset: true }).nullable(),
  // Entry type of the newest ledger row, so the list can render a short
  // human label ("Lesson booked" / "Funds added" / …) without a second
  // fetch per row. Null when `lastActivityAt` is null.
  lastActivityType: BalanceEntryTypeSchema.nullable(),
});
export type CoachHouseholdBalanceSummary = z.infer<
  typeof CoachHouseholdBalanceSummarySchema
>;

export const COACH_FAMILIES_SORT_KEYS = [
  "balance_asc",
  "name_asc",
  "activity_desc",
] as const;
export type CoachFamiliesSortKey = (typeof COACH_FAMILIES_SORT_KEYS)[number];

// Query for the paged roster endpoint. `page` is 1-based; `search` is an
// optional lowercase-insensitive substring match against household name
// OR any member's full name. Empty / whitespace search is treated as no
// search (the server strips it). Page size is fixed at 20 server-side.
export const CoachFamiliesPageQuerySchema = z.object({
  page: z
    .string()
    .optional()
    .transform((value) => (value === undefined ? 1 : parseInt(value, 10)))
    .pipe(z.number().int().min(1).max(10_000)),
  sort: z.enum(COACH_FAMILIES_SORT_KEYS).optional().default("activity_desc"),
  search: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((value) => (value === undefined || value === "" ? undefined : value)),
});
export type CoachFamiliesPageQuery = z.infer<typeof CoachFamiliesPageQuerySchema>;

export const CoachHouseholdBalanceListResponseSchema = z.object({
  items: z.array(CoachHouseholdBalanceSummarySchema),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().nonnegative(),
  // Count of filtered households whose balance is under one 30-min lesson
  // ($60). Scoped to the same search as `items` so the UI's low-balance
  // callout stays consistent with what's on screen.
  lowBalanceCount: z.number().int().nonnegative(),
});
export type CoachHouseholdBalanceListResponse = z.infer<
  typeof CoachHouseholdBalanceListResponseSchema
>;

export const COACH_FAMILIES_PAGE_SIZE = 20;

// Single-household summary used by the family detail page — a superset
// of the list row with the owner's contact fields (email, phone)
// surfaced so the coach's family-detail header can show them without
// a second fetch. Coach-only: these come from an owner profile row the
// parent view never exposes directly.
export const CoachHouseholdBalanceSummaryResponseSchema =
  CoachHouseholdBalanceSummarySchema.extend({
    ownerEmail: z.string().email().nullable(),
    ownerPhone: z.string().nullable(),
    // Coach's booking page prices lessons with this (ADR 043 §3).
    alwaysChargeOneKidRate: z.boolean(),
  });
export type CoachHouseholdBalanceSummaryResponse = z.infer<
  typeof CoachHouseholdBalanceSummaryResponseSchema
>;

// POST /coach/households/:householdId/balance/adjust — manual coach
// adjustment. amountCents may be positive or negative but must not be
// zero (a no-op has no ledger row). Reason is required on every call
// so the "Jason adjusted · <reason>" display line in parent history
// is never blank. A negative adjustment that would drop the balance
// below zero is rejected server-side with 422 insufficient_balance.
export const CoachAdjustBalanceBodySchema = z
  .object({
    amountCents: z
      .number()
      .int()
      .refine((value) => value !== 0, "amountCents must be non-zero"),
    reason: z
      .string()
      .trim()
      .min(1, "reason is required")
      .max(500, "reason must be 500 characters or fewer"),
  })
  .strict();
export type CoachAdjustBalanceBody = z.infer<typeof CoachAdjustBalanceBodySchema>;

export const CoachAdjustBalanceResponseSchema = z.object({
  balanceCents: z.number().int(),
  ledgerId: z.string().uuid(),
});
export type CoachAdjustBalanceResponse = z.infer<
  typeof CoachAdjustBalanceResponseSchema
>;

// ── Cash-out (ADR 036 Phase 8 Part B) ───────────────────────────────────

// Breakdown of a cash-out: paid, used, refunded, written off. Matches
// the plain-language policy surfaces. All fields non-negative integer
// cents; see docs/plans/payments.md §8 for the refund-rule derivation.
export const CashOutBreakdownSchema = z.object({
  totalCardPaidCents: z.number().int().nonnegative(),
  totalCashRefundedCents: z.number().int().nonnegative(),
  netLessonSpendingCents: z.number().int().nonnegative(),
  currentBalanceCents: z.number().int().nonnegative(),
  refundableCents: z.number().int().nonnegative(),
  writeOffCents: z.number().int().nonnegative(),
});
export type CashOutBreakdown = z.infer<typeof CashOutBreakdownSchema>;

// What the service returns after writing the ledger rows + jobs. The
// `needsManualHandlingCents` field is the residual that could not be
// allocated to any payment (e.g. all card payments are older than
// Stripe's 180-day window) — surfaced to the caller so Jason sees it.
export const CashOutResponseSchema = z.object({
  breakdown: CashOutBreakdownSchema,
  refundJobCount: z.number().int().nonnegative(),
  needsManualHandlingCents: z.number().int().nonnegative(),
});
export type CashOutResponse = z.infer<typeof CashOutResponseSchema>;

// Needs-manual-handling cash-refund job as surfaced to the coach banner
// on a family page (ADR 036 Phase 8 Part B Stop 2). The amount is
// positive cents; the family is owed this amount back and Jason must
// refund it off platform (e.g. via the Stripe dashboard for a payment
// older than 180 days, or Venmo for one that no longer exists).
export const NeedsManualRefundJobSchema = z.object({
  id: z.string().uuid(),
  amountCents: z.number().int().positive(),
  reason: z.string(),
  createdAt: z.string().datetime({ offset: true }),
});
export type NeedsManualRefundJob = z.infer<typeof NeedsManualRefundJobSchema>;

export const NeedsManualRefundListResponseSchema = z.object({
  jobs: z.array(NeedsManualRefundJobSchema),
});
export type NeedsManualRefundListResponse = z.infer<typeof NeedsManualRefundListResponseSchema>;

// Request body for the coach "Mark as refunded" action — Jason types a
// note describing how he settled the refund off-platform.
export const MarkCashRefundHandledBodySchema = z.object({
  note: z.string().trim().min(1, "note is required").max(500, "note must be 500 characters or fewer"),
}).strict();
export type MarkCashRefundHandledBody = z.infer<typeof MarkCashRefundHandledBodySchema>;

export const MarkCashRefundHandledResponseSchema = z.object({
  jobId: z.string().uuid(),
  status: z.literal("succeeded"),
});
export type MarkCashRefundHandledResponse = z.infer<typeof MarkCashRefundHandledResponseSchema>;

// Entry in the global "Refunds needing attention" list shown at the top
// of /coach/families (ADR 036 Phase 8 Part B). Lives across household
// deletion: a deleted family renders as "Deleted family" and is
// identified by the Stripe payment intent id (or lack thereof). The
// "Mark as refunded" button on each entry hits the same cash-refund-
// jobs/:id/mark-refunded endpoint as the per-family banner.
export const CashRefundNeedsAttentionEntrySchema = z.object({
  jobId: z.string().uuid(),
  amountCents: z.number().int().positive(),
  reason: z.string(),
  createdAt: z.string().datetime({ offset: true }),
  stripePaymentIntentId: z.string().nullable(),
  // Null when the household has been anonymized (account deletion ran).
  // The web renders this as "Deleted family" and omits the family-page
  // link — the entry is still actionable via Mark as refunded.
  household: z
    .object({ id: z.string().uuid(), name: z.string() })
    .nullable(),
});
export type CashRefundNeedsAttentionEntry = z.infer<
  typeof CashRefundNeedsAttentionEntrySchema
>;

export const CashRefundNeedsAttentionResponseSchema = z.object({
  jobs: z.array(CashRefundNeedsAttentionEntrySchema),
});
export type CashRefundNeedsAttentionResponse = z.infer<
  typeof CashRefundNeedsAttentionResponseSchema
>;

