import { z } from "zod";

export const HouseholdRoleSchema = z.enum(["owner", "manager", "viewer"]);
export type HouseholdRole = z.infer<typeof HouseholdRoleSchema>;

/** Rank map for comparing household roles. Higher number = more permissions. */
export const HOUSEHOLD_ROLE_RANK: Record<HouseholdRole, number> = {
  viewer: 0,
  manager: 1,
  owner: 2,
};

export const HouseholdMemberSchema = z.object({
  // Owners see profileId for all members; other roles see only role, fullName, joinedAt.
  profileId: z.string().uuid().optional(),
  // True for the caller's own row, so every role can see which one is theirs.
  isYou: z.boolean(),
  role: HouseholdRoleSchema,
  fullName: z.string().nullable(),
  joinedAt: z.string().datetime({ offset: true }),
});

export type HouseholdMember = z.infer<typeof HouseholdMemberSchema>;

export const HouseholdResponseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  myRole: HouseholdRoleSchema,
  members: z.array(HouseholdMemberSchema),
  swimmerIds: z.array(z.string().uuid()),
});

export type HouseholdResponse = z.infer<typeof HouseholdResponseSchema>;

export const RenameHouseholdBodySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a household name.")
    .max(50, "Use 50 characters or fewer."),
});
export type RenameHouseholdBody = z.infer<typeof RenameHouseholdBodySchema>;

// Only manager/viewer settable via role-change; owner is only reachable via transfer-ownership.
export const ChangeRoleBodySchema = z.object({ role: z.enum(["manager", "viewer"]) });
export type ChangeRoleBody = z.infer<typeof ChangeRoleBodySchema>;

export const TransferOwnershipBodySchema = z.object({ newOwnerProfileId: z.string().uuid() });
export type TransferOwnershipBody = z.infer<typeof TransferOwnershipBodySchema>;

export const PendingInviteSchema = z
  .object({
    id: z.string().uuid(),
    expiresAt: z.string().datetime({ offset: true }),
    createdAt: z.string().datetime({ offset: true }),
  })
  .nullable();
export type PendingInvite = z.infer<typeof PendingInviteSchema>;

export const ListInviteResponseSchema = z.object({ invite: PendingInviteSchema });
export type ListInviteResponse = z.infer<typeof ListInviteResponseSchema>;

// ── Billing (ADR 043) ───────────────────────────────────────────────────────

// Coach-only PATCH body for the per-family billing toggles. All three
// fields are optional so a single toggle flip only sends its own field.
// `usualGroupSize: null` clears the coach override and lets the server
// derive the effective value from active-swimmer count at read time.
export const CoachUpdateHouseholdBillingBodySchema = z
  .object({
    usualGroupSize: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.null()]).optional(),
    allowFourKidLessons: z.boolean().optional(),
    alwaysChargeOneKidRate: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.usualGroupSize !== undefined ||
      value.allowFourKidLessons !== undefined ||
      value.alwaysChargeOneKidRate !== undefined,
    { message: "At least one field must be provided." },
  );
export type CoachUpdateHouseholdBillingBody = z.infer<
  typeof CoachUpdateHouseholdBillingBodySchema
>;

// Read-model surfaced on the coach family detail page. The derived
// `effectiveUsualGroupSize` is computed server-side via the shared
// pricing module so parent and coach surfaces stay in lockstep.
export const HouseholdBillingSummarySchema = z.object({
  usualGroupSize: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).nullable(),
  effectiveUsualGroupSize: z.union([
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
  ]),
  allowFourKidLessons: z.boolean(),
  alwaysChargeOneKidRate: z.boolean(),
  activeSwimmerCount: z.number().int().nonnegative(),
});
export type HouseholdBillingSummary = z.infer<typeof HouseholdBillingSummarySchema>;

// Coach-only POST body for crediting legacy out-of-band package hours
// to a household. amountCents = round(hours * 12000); the server
// clamps to a 1-kid rate regardless of the household's flags (ADR 043).
// 0.25-hour precision matches Jason's input habits.
export const CoachLegacyHoursImportBodySchema = z
  .object({
    hours: z.number().min(0.25).max(200).multipleOf(0.25),
    note: z.string().max(500).optional(),
  })
  .strict();
export type CoachLegacyHoursImportBody = z.infer<
  typeof CoachLegacyHoursImportBodySchema
>;

export const CoachLegacyHoursImportResponseSchema = z.object({
  ledgerId: z.string().uuid(),
  amountCents: z.number().int().positive(),
  newBalanceCents: z.number().int(),
});
export type CoachLegacyHoursImportResponse = z.infer<
  typeof CoachLegacyHoursImportResponseSchema
>;
