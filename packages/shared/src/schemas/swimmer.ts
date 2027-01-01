import { z } from "zod";
import { todayLA } from "../lib/todayLA";
import { LeagueSchema } from "./registration";
import { BreathingPatternSchema } from "./evaluations";

// ── Enums ─────────────────────────────────────────────────────────────────────

export const SexSchema = z.enum(["female", "male"]);
export type Sex = z.infer<typeof SexSchema>;

// ── Swimmer ───────────────────────────────────────────────────────────────────

/** Internal only — never use as a response schema. Contains sensitive fields (publicConsentBy, archivedAt) that must not be sent to clients. */
export const SwimmerBaseSchema = z.object({
  id: z.string().uuid(),
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
  birthDate: z.string().date(),
  sex: SexSchema,
  isPublic: z.boolean(),
  publicConsentAt: z.string().datetime({ offset: true }).nullable(),
  publicConsentBy: z.string().uuid().nullable(),
  archivedAt: z.string().datetime({ offset: true }).nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});

/** Internal only — never use as a response schema. See SwimmerBaseSchema. */
export const SwimmerSchema = SwimmerBaseSchema.refine(
  (data) =>
    !data.isPublic ||
    (data.publicConsentAt !== null && data.publicConsentBy !== null),
  {
    message:
      "publicConsentAt and publicConsentBy are required when isPublic is true",
    path: ["publicConsentAt"],
  },
);

export type Swimmer = z.infer<typeof SwimmerSchema>;

// ── Club ──────────────────────────────────────────────────────────────────────

export const ClubSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  isActive: z.boolean(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});

export type Club = z.infer<typeof ClubSchema>;

// ── SwimmerClub ───────────────────────────────────────────────────────────────

export const SwimmerClubBaseSchema = z.object({
  id: z.string().uuid(),
  swimmerId: z.string().uuid(),
  clubId: z.string().uuid().nullable(),
  otherClubName: z.string().trim().min(1).nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});

function isXorClub(data: { clubId: string | null; otherClubName: string | null }): boolean {
  return (
    (data.clubId !== null && data.otherClubName === null) ||
    (data.clubId === null && data.otherClubName !== null)
  );
}

const xorClubOptions = {
  message: "exactly one of clubId or otherClubName must be set",
  path: ["clubId"],
};

// Mirrors the DB CHECK: exactly one of clubId or otherClubName must be set.
export const SwimmerClubSchema = SwimmerClubBaseSchema.refine(isXorClub, xorClubOptions);

export type SwimmerClub = z.infer<typeof SwimmerClubSchema>;

// ── API input schemas (client-facing) ────────────────────────────────────────

export const SWIMMER_NAME_MAX_LENGTH = 50;
export const CLUB_NAME_MAX_LENGTH = 100;
const SWIMMER_MAX_AGE_YEARS = 100;

const nameTooLong = `Use ${SWIMMER_NAME_MAX_LENGTH} characters or fewer.`;
const FirstNameInputSchema = z
  .string()
  .trim()
  .min(1, "Enter a first name.")
  .max(SWIMMER_NAME_MAX_LENGTH, nameTooLong);
const LastNameInputSchema = z
  .string()
  .trim()
  .min(1, "Enter a last name.")
  .max(SWIMMER_NAME_MAX_LENGTH, nameTooLong);

// ISO dates compare correctly as strings, so only the year has to move.
function oldestSwimmerBirthDate(): string {
  const today = todayLA();
  return `${Number(today.slice(0, 4)) - SWIMMER_MAX_AGE_YEARS}${today.slice(4)}`;
}

const SwimmerBirthDateInputSchema = z
  .string()
  .date("Enter a birth date.")
  .refine((birthDate) => birthDate < todayLA(), "Birth date must be in the past")
  .refine(
    (birthDate) => birthDate >= oldestSwimmerBirthDate(),
    `Enter a birth date within the last ${SWIMMER_MAX_AGE_YEARS} years.`,
  );

export const SwimmerClubInputSchema = z.union([
  z.object({ clubId: z.string().uuid() }),
  z.object({
    otherClubName: z
      .string()
      .trim()
      .min(1, "Enter a club name.")
      .max(CLUB_NAME_MAX_LENGTH, `Use ${CLUB_NAME_MAX_LENGTH} characters or fewer.`),
  }),
]);

export type SwimmerClubInput = z.infer<typeof SwimmerClubInputSchema>;

export const CreateSwimmerBodySchema = z
  .object({
    firstName: FirstNameInputSchema,
    lastName: LastNameInputSchema,
    birthDate: SwimmerBirthDateInputSchema,
    sex: SexSchema,
    isPublic: z.boolean(),
    // Same shape as UpdateSwimmerBodySchema: optional on the wire, but
    // required to be literally `true` when the parent is flipping the
    // swimmer public. The refine below enforces the pairing so a public
    // create without an explicit acknowledgement fails at validation
    // (422) rather than silently landing a consent record with no UX
    // trail.
    consentAcknowledged: z.literal(true).optional(),
    clubs: z.array(SwimmerClubInputSchema),
  })
  .strict()
  .refine(
    (body) => body.isPublic !== true || body.consentAcknowledged === true,
    {
      message: "Consent acknowledgement is required to make a swimmer public",
      path: ["consentAcknowledged"],
    },
  );

export type CreateSwimmerBody = z.infer<typeof CreateSwimmerBodySchema>;

export const UpdateSwimmerBodySchema = z
  .object({
    firstName: FirstNameInputSchema.optional(),
    lastName: LastNameInputSchema.optional(),
    birthDate: SwimmerBirthDateInputSchema.optional(),
    sex: SexSchema.optional(),
    isPublic: z.boolean().optional(),
    consentAcknowledged: z.literal(true).optional(),
    clubs: z.array(SwimmerClubInputSchema).optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, {
    message: "At least one field is required",
  })
  .refine(
    (body) => body.isPublic !== true || body.consentAcknowledged === true,
    {
      message: "Consent acknowledgement is required to make a swimmer public",
      path: ["consentAcknowledged"],
    },
  );

export type UpdateSwimmerBody = z.infer<typeof UpdateSwimmerBodySchema>;

// 409 from DELETE /swimmers/:id: the swimmer still has lessons to cancel.
export const RemoveSwimmerBlockedSchema = z.object({
  error: z.string(),
  code: z.literal("has_upcoming_lessons"),
  upcomingLessonCount: z.number().int().positive(),
});

export type RemoveSwimmerBlocked = z.infer<typeof RemoveSwimmerBlockedSchema>;

// ── API response schemas ──────────────────────────────────────────────────────

export const ParentSwimmerSchema = z.object({
  id: z.string().uuid(),
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
  birthDate: z.string().date(),
  sex: SexSchema,
  isPublic: z.boolean(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  clubs: z.array(SwimmerClubSchema),
  currentLeagues: z.array(LeagueSchema),
});

export type ParentSwimmer = z.infer<typeof ParentSwimmerSchema>;

export const PublicSwimmerSchema = z.object({
  id: z.string().uuid(),
  firstName: z.string().trim().min(1),
  lastInitial: z.string().length(1),
  sex: SexSchema,
  isPublic: z.literal(true),
});

export type PublicSwimmer = z.infer<typeof PublicSwimmerSchema>;

// ── Coach response schemas ─────────────────────────────────────────────────────

export const CoachSwimmerClubSchema = SwimmerClubBaseSchema.extend({
  clubName: z.string().nullable(),
}).refine(isXorClub, xorClubOptions);
export type CoachSwimmerClub = z.infer<typeof CoachSwimmerClubSchema>;

// Most recent lesson that actually happened. "Happened" = starts_at
// in the past AND status IN ('approved','completed'); pending, declined,
// expired, canceled, and no_show are all excluded. Null when the swimmer
// has no such lesson yet. Powers the "Last lesson" column on
// /dashboard's swimmer search and the "Last seen" cell on the
// /coach/swimmers roster.
export const CoachSwimmerLastLessonSchema = z.object({
  id: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
});
export type CoachSwimmerLastLesson = z.infer<typeof CoachSwimmerLastLessonSchema>;

// Next upcoming lesson for a swimmer on the coach roster. "Upcoming" =
// starts_at in the future and status IN ('pending','approved'). Null when
// nothing is on the books. The roster "Next" cell reuses this shape.
export const CoachSwimmerNextLessonSchema = z.object({
  id: z.string().uuid(),
  startsAt: z.string().datetime({ offset: true }),
  status: z.enum(["pending", "approved"]),
  poolName: z.string().nullable(),
});
export type CoachSwimmerNextLesson = z.infer<typeof CoachSwimmerNextLessonSchema>;

export const CoachSwimmerSchema = z.object({
  id: z.string().uuid(),
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
  age: z.number().int(),
  sex: SexSchema,
  isPublic: z.boolean(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  clubs: z.array(CoachSwimmerClubSchema),
  currentLeagues: z.array(LeagueSchema),
  memberNames: z.array(z.string()),
  lastLesson: CoachSwimmerLastLessonSchema.nullable(),
  nextLesson: CoachSwimmerNextLessonSchema.nullable(),
  // Disambiguation inputs for the coach-only swimmer picker on the meet
  // detail page. `householdName` is the owning household's name, used when
  // two active swimmers share the same first + last name. `birthMonthYear`
  // is a "YYYY-MM" string — finer than `age` without exposing the raw
  // birthdate across the wire (ADR 016).
  //
  // `householdName` is null for coach-created (unlinked) swimmers that have
  // no household yet (ADR 038). The roster UI renders "Not linked yet" in
  // that case and derives the Unlinked badge from this field being null.
  // `memberNames` is an empty array for the same reason — no household
  // means no household members.
  householdName: z.string().nullable(),
  birthMonthYear: z.string().regex(/^\d{4}-\d{2}$/),
});

export type CoachSwimmer = z.infer<typeof CoachSwimmerSchema>;

// Lessons that have already started and weren't called off.
export const CoachSwimmerLessonStatsSchema = z.object({
  completedCount: z.number().int().nonnegative(),
  firstLessonAt: z.string().datetime({ offset: true }).nullable(),
});
export type CoachSwimmerLessonStats = z.infer<typeof CoachSwimmerLessonStatsSchema>;

// The newest meet that holds at least one current personal best, and how
// many it holds. A first swim in an event doesn't count. Feeds the gold card in the coach swimmer header.
export const CoachSwimmerRecentBestsSchema = z.object({
  count: z.number().int().positive(),
  meetId: z.string().uuid(),
  meetName: z.string(),
  swumOn: z.string().date(),
});
export type CoachSwimmerRecentBests = z.infer<typeof CoachSwimmerRecentBestsSchema>;

export const CoachSwimmerDetailSchema = CoachSwimmerSchema.extend({
  birthDate: z.string().date(),
  // Household the swimmer belongs to. Used by the coach "Book lesson"
  // entry on the swimmer detail page to pre-fill the booking flow (ADR 029).
  // Null for coach-created (unlinked) swimmers — the booking entry on the
  // swimmer page is hidden in that case because unlinked swimmers can't be
  // booked (ADR 038).
  householdId: z.string().uuid().nullable(),
  members: z.array(
    z.object({
      fullName: z.string().nullable(),
      phone: z.string().nullable(),
    }),
  ),
  homePool: z
    .object({
      address: z.string(),
      city: z.string(),
      state: z.string(),
      zip: z.string(),
    })
    .nullable(),
  // Most recent saved evaluation session date (YYYY-MM-DD). Drafts don't
  // count — they live in a separate table. Null when the swimmer has never
  // been evaluated.
  lastEvaluatedAt: z.string().date().nullable(),
  nextLesson: CoachSwimmerNextLessonSchema.nullable(),
  lessonStats: CoachSwimmerLessonStatsSchema,
  recentBests: CoachSwimmerRecentBestsSchema.nullable(),
});

export type CoachSwimmerDetail = z.infer<typeof CoachSwimmerDetailSchema>;

export const CoachVisibilityBodySchema = z.object({
  isPublic: z.literal(false),
});

export type CoachVisibilityBody = z.infer<typeof CoachVisibilityBodySchema>;

export const PatchCoachSwimmerBodySchema = z.object({
  recommendedBreathingPattern: BreathingPatternSchema.nullable().optional(),
});
export type PatchCoachSwimmerBody = z.infer<typeof PatchCoachSwimmerBodySchema>;

// ── Coach-created (unlinked) swimmer schemas — ADR 038 Phase 2 ───────────────

// Request body for POST /coach/swimmers. Mirrors CreateSwimmerBody but with
// no is_public (unlinked swimmers can never be made public; the DB enforces
// it via the public_consent_required check) and no clubs (clubs are
// optional and can be added after the link; keeping the create payload
// minimal so Jason can add a swimmer in one tap).
export const CreateCoachSwimmerBodySchema = z
  .object({
    firstName: FirstNameInputSchema,
    lastName: LastNameInputSchema,
    birthDate: SwimmerBirthDateInputSchema,
    sex: SexSchema,
  })
  .strict();

export type CreateCoachSwimmerBody = z.infer<typeof CreateCoachSwimmerBodySchema>;

// Response for POST /coach/swimmers — enough for the client to render the
// new row on the roster without a round-trip. householdId is always null
// (fresh unlinked swimmer); the field is kept for symmetry with
// CoachSwimmerDetail.
export const CreatedCoachSwimmerSchema = z.object({
  id: z.string().uuid(),
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
  birthDate: z.string().date(),
  sex: SexSchema,
  householdId: z.null(),
  createdAt: z.string().datetime({ offset: true }),
});

export type CreatedCoachSwimmer = z.infer<typeof CreatedCoachSwimmerSchema>;

// Request body for POST /coach/swimmers/:id/link.
export const LinkCoachSwimmerBodySchema = z
  .object({
    householdId: z.string().uuid(),
  })
  .strict();

export type LinkCoachSwimmerBody = z.infer<typeof LinkCoachSwimmerBodySchema>;

// Counts surfaced by the hard-delete confirmation modal AND returned by
// the DELETE endpoint so the UI can log what was actually removed.
export const CoachSwimmerDeleteCountsSchema = z.object({
  evaluationSessions: z.number().int().nonnegative(),
  skillRatings: z.number().int().nonnegative(),
  coachNotes: z.number().int().nonnegative(),
  meetSwims: z.number().int().nonnegative(),
  leagueRegistrations: z.number().int().nonnegative(),
  swimmerClubs: z.number().int().nonnegative(),
  evaluationDrafts: z.number().int().nonnegative(),
  swimmerClaimLinks: z.number().int().nonnegative(),
});

export type CoachSwimmerDeleteCounts = z.infer<typeof CoachSwimmerDeleteCountsSchema>;

// ── Claim links (ADR 038 Phase 3) ────────────────────────────────────────────

// Current live link info shown on the coach swimmer detail page. Only one
// live link per swimmer exists at a time (partial unique index on
// swimmer_claim_links). The raw token is never returned here — it's shown
// exactly once in GenerateClaimLinkResponse.
export const ClaimLinkInfoSchema = z.object({
  id: z.string().uuid(),
  expiresAt: z.string().datetime({ offset: true }),
  createdAt: z.string().datetime({ offset: true }),
});

export type ClaimLinkInfo = z.infer<typeof ClaimLinkInfoSchema>;

export const ListClaimLinkResponseSchema = z.object({
  link: ClaimLinkInfoSchema.nullable(),
});

export type ListClaimLinkResponse = z.infer<typeof ListClaimLinkResponseSchema>;

// Response from POST /coach/swimmers/:id/claim-link. The raw token is
// embedded in the URL and only returned once; the server stores only the
// SHA-256 hash. If Jason loses it, he has to regenerate.
export const GenerateClaimLinkResponseSchema = z.object({
  id: z.string().uuid(),
  url: z.string().url(),
  expiresAt: z.string().datetime({ offset: true }),
  createdAt: z.string().datetime({ offset: true }),
});

export type GenerateClaimLinkResponse = z.infer<typeof GenerateClaimLinkResponseSchema>;

// Parent-facing preview for GET /claim/:token. Lifecycle status gates what
// the UI shows: "pending" = still accept-able; the others each render a
// specific error state.
export const ClaimLinkStatusSchema = z.enum(["pending", "expired", "revoked", "accepted"]);
export type ClaimLinkStatus = z.infer<typeof ClaimLinkStatusSchema>;

// Swimmer preview details shown on the public claim page. Birth date is a
// coarse "YYYY-MM" (month + year only) — matches the coach meet-detail
// picker precision, never full birth date. Coach first name only (ADR 031
// first-name-only rule). Fields are only populated when status is
// "pending"; otherwise they're null and the UI renders an error state.
//
// Deliberately minimal — anyone with the token can hit this endpoint, so
// activity details (last-evaluated date, etc.) stay off this preview.
// Just enough for the parent to confirm the kid is theirs before
// authenticating.
export const ClaimPreviewResponseSchema = z.object({
  status: ClaimLinkStatusSchema,
  swimmerFirstName: z.string().nullable(),
  birthMonthYear: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .nullable(),
  coachFirstName: z.string().nullable(),
});

export type ClaimPreviewResponse = z.infer<typeof ClaimPreviewResponseSchema>;

// Request body for POST /claim/:token/accept. `guardianConfirmed: true` is
// the explicit guardian-consent checkbox from section 3.2. `makePublic` is
// owner-only — the handler ignores it for managers and rejects viewers up
// front (no makePublic choice reaches them). It needs the same
// acknowledgement as creating or editing a public swimmer.
export const AcceptClaimBodySchema = z
  .object({
    guardianConfirmed: z.literal(true),
    makePublic: z.boolean().default(false),
    consentAcknowledged: z.literal(true).optional(),
  })
  .strict()
  .refine(
    (body) => body.makePublic !== true || body.consentAcknowledged === true,
    {
      message: "Consent acknowledgement is required to make a swimmer public",
      path: ["consentAcknowledged"],
    },
  );

export type AcceptClaimBody = z.infer<typeof AcceptClaimBodySchema>;

export const AcceptClaimResponseSchema = z.object({
  swimmerId: z.string().uuid(),
  householdId: z.string().uuid(),
});

export type AcceptClaimResponse = z.infer<typeof AcceptClaimResponseSchema>;

// ── Merge (ADR 038 Phase 4) ──────────────────────────────────────────────────

// Per-table counts for the merge preview + response. Everything here
// moves from source -> destination; `conflicts` are rows the source has
// that the destination already has, which are dropped from the source
// side so the unique indexes don't fire.
export const MergeCoachSwimmerCountsSchema = z.object({
  evaluationSessions: z.number().int().nonnegative(),
  skillRatings: z.number().int().nonnegative(),
  coachNotes: z.number().int().nonnegative(),
  meetSwims: z.number().int().nonnegative(),
  leagueRegistrations: z.number().int().nonnegative(),
  swimmerClubs: z.number().int().nonnegative(),
  evaluationDrafts: z.number().int().nonnegative(),
});

export type MergeCoachSwimmerCounts = z.infer<typeof MergeCoachSwimmerCountsSchema>;

export const MergeCoachSwimmerConflictsSchema = z.object({
  skippedClubs: z.number().int().nonnegative(),
  skippedLeagueRegs: z.number().int().nonnegative(),
  skippedDrafts: z.number().int().nonnegative(),
});

export type MergeCoachSwimmerConflicts = z.infer<typeof MergeCoachSwimmerConflictsSchema>;

// A minimal swimmer summary used by both source and destination panels
// on the review screen. Birth date is the full YYYY-MM-DD here — this
// payload is coach-only (requireCoach), and surfacing the full date on
// the review is explicitly what lets Jason confirm the two profiles are
// the same kid (ADR 038 §4.1 step 2).
export const MergeSwimmerSummarySchema = z.object({
  id: z.string().uuid(),
  firstName: z.string(),
  lastName: z.string(),
  birthDate: z.string().date(),
  sex: SexSchema,
  clubNames: z.array(z.string()),
  currentLeagues: z.array(LeagueSchema),
});

export type MergeSwimmerSummary = z.infer<typeof MergeSwimmerSummarySchema>;

export const MergePreviewResponseSchema = z.object({
  source: MergeSwimmerSummarySchema,
  destination: MergeSwimmerSummarySchema.extend({
    householdName: z.string(),
    memberNames: z.array(z.string()),
  }),
  counts: MergeCoachSwimmerCountsSchema,
  conflicts: MergeCoachSwimmerConflictsSchema,
});

export type MergePreviewResponse = z.infer<typeof MergePreviewResponseSchema>;

export const MergePreviewQuerySchema = z.object({
  destinationId: z.string().uuid(),
});

export type MergePreviewQuery = z.infer<typeof MergePreviewQuerySchema>;

// Request body for POST /coach/swimmers/:sourceId/merge. The destination
// first-name typed-confirm happens client-side; the server only needs the
// destination id to run the merge.
export const MergeCoachSwimmerBodySchema = z
  .object({
    destinationId: z.string().uuid(),
  })
  .strict();

export type MergeCoachSwimmerBody = z.infer<typeof MergeCoachSwimmerBodySchema>;

// Response from a successful merge. Echoes the recomputed counts +
// conflicts so the UI can show "N evaluations moved, M clubs skipped"
// without re-hitting the preview.
export const MergeCoachSwimmerResponseSchema = z.object({
  destinationId: z.string().uuid(),
  householdId: z.string().uuid(),
  counts: MergeCoachSwimmerCountsSchema,
  conflicts: MergeCoachSwimmerConflictsSchema,
});

export type MergeCoachSwimmerResponse = z.infer<typeof MergeCoachSwimmerResponseSchema>;
