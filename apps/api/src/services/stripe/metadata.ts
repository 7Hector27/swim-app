// Stripe Checkout session metadata (ADR 036 Phase 3).
//
// Every amount this app credits comes from a webhook, and every webhook is
// re-validated against the pricing module before we move a cent. Stripe's
// session.metadata is a flat string→string map (SDK-enforced limit of 50
// keys, 500 chars per value), so pricing inputs go in as plain strings and
// this schema both parses them back into typed values and refuses anything
// shaped wrong.
//
// The metadata is set by the API at Checkout session creation time, so by
// construction it's always well-formed when we see it on the webhook — any
// failure here signals tampering, a bad test fixture, or a bug.

import { z } from "zod";

import {
  CHECKOUT_LESSON_GROUPS_MAX,
  CheckoutLessonGroupSchema,
  type CheckoutLessonGroup,
  LESSON_DURATION_MINUTES,
  LESSON_TOPUP_MAX_QUANTITY,
  LESSON_TOPUP_MIN_QUANTITY,
  PackageTierSchema,
  SwimmerCountSchema,
} from "@swim-app/shared";

// Stripe stores metadata values as strings; coerce back to numbers.
const SwimmerCountStringSchema = z.preprocess(
  (value) => (typeof value === "string" ? Number.parseInt(value, 10) : value),
  SwimmerCountSchema,
);

const LessonDurationStringSchema = z.preprocess(
  (value) => (typeof value === "string" ? Number.parseInt(value, 10) : value),
  z.union(
    LESSON_DURATION_MINUTES.map((minutes) => z.literal(minutes)) as unknown as [
      z.ZodLiteral<30>,
      z.ZodLiteral<45>,
      z.ZodLiteral<60>,
    ],
  ),
);

// ADR 036 Phase 8 Part B Stop 3 piece 8: topup carries a `quantity`
// alongside duration + swimmer count. The webhook multiplies the
// per-lesson price by this quantity when it recomputes the expected
// total; a tampered metadata quantity (or a tampered Stripe
// amount_total) therefore shows up as an amount-mismatch and no
// credit is written.
const QuantityStringSchema = z.preprocess(
  (value) => (typeof value === "string" ? Number.parseInt(value, 10) : value),
  z.number().int().min(LESSON_TOPUP_MIN_QUANTITY).max(LESSON_TOPUP_MAX_QUANTITY),
);

const TopupMetadataSchema = z.object({
  kind: z.literal("topup"),
  householdId: z.string().uuid(),
  actorId: z.string().uuid(),
  durationMinutes: LessonDurationStringSchema,
  swimmerCount: SwimmerCountStringSchema,
  quantity: QuantityStringSchema,
});

// Lesson groups travel as one string, "60x2x3,30x1x1": length, swimmers, how
// many. Twelve groups stay far under Stripe's 500 characters per value.
export function formatLessonGroups(groups: readonly CheckoutLessonGroup[]): string {
  return groups
    .map((group) => `${group.durationMinutes}x${group.swimmerCount}x${group.quantity}`)
    .join(",");
}

function parseLessonGroups(value: string): unknown[] {
  return value.split(",").map((group) => {
    const [durationMinutes, swimmerCount, quantity] = group.split("x").map(Number);
    return { durationMinutes, swimmerCount, quantity };
  });
}

const ShortfallMetadataSchema = z.object({
  kind: z.literal("shortfall"),
  householdId: z.string().uuid(),
  actorId: z.string().uuid(),
  lessons: z.preprocess(
    (value) => (typeof value === "string" ? parseLessonGroups(value) : value),
    z.array(CheckoutLessonGroupSchema).min(1).max(CHECKOUT_LESSON_GROUPS_MAX),
  ),
  // The balance when the payment page was opened. Can be negative.
  balanceCents: z.preprocess(
    (value) => (typeof value === "string" ? Number(value) : value),
    z.number().int(),
  ),
});

const PackageMetadataSchema = z.object({
  kind: z.literal("package"),
  householdId: z.string().uuid(),
  actorId: z.string().uuid(),
  packageTier: PackageTierSchema,
  swimmerCount: SwimmerCountStringSchema,
});

export const CheckoutMetadataSchema = z.discriminatedUnion("kind", [
  TopupMetadataSchema,
  ShortfallMetadataSchema,
  PackageMetadataSchema,
]);

export type CheckoutMetadata = z.infer<typeof CheckoutMetadataSchema>;
