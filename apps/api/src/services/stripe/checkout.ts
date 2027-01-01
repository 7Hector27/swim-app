// Stripe Checkout session creation (ADR 036 Phase 3).
//
// The browser never sends an amount — the server reads pricing inputs from
// the discriminated-union body, computes the authoritative amount from the
// shared pricing module, and hands Stripe both the amount and the pricing
// context (as metadata) in one call. The metadata is the webhook handler's
// re-validation input: on completion it reads the pricing context back,
// re-runs the pricing module, and refuses any mismatch.

import type Stripe from "stripe";

import {
  billableSwimmerCount,
  bookingShortfallCents,
  type CheckoutLessonGroup,
  type CheckoutSessionBody,
  packagePrice,
  priceForLesson,
  type SwimmerCount,
} from "@swim-app/shared";

import { loadHouseholdPricing } from "../../lib/householdPricing";
import { getHouseholdBalance } from "../balance";
import { getStripe } from "./client";
import { formatLessonGroups, type CheckoutMetadata } from "./metadata";

export interface CreateCheckoutSessionInput {
  householdId: string;
  actorId: string;
  // Public base URL of the web app — Checkout redirects back here on
  // completion / cancel. Read from env by the caller (`SITE_URL`) so the
  // stripe service stays testable without touching env itself.
  siteUrl: string;
  body: CheckoutSessionBody;
}

export interface CreateCheckoutSessionResult {
  sessionId: string;
  url: string;
}

// Rejected package checkout: the requested swimmerCount doesn't match the
// household's effective usual group size (coach override, always-1 flag,
// or active-swimmer-cap fallback). The route maps this to 422.
export class InvalidPackageGroupError extends Error {
  constructor(
    public readonly requestedSwimmerCount: SwimmerCount,
    public readonly expectedSwimmerCount: SwimmerCount,
  ) {
    super("invalid_package_group");
    this.name = "InvalidPackageGroupError";
  }
}

// ADR 043 §5: rejecting a 4-kid package or top-up for a household that
// hasn't opted in to 4-kid lessons. Separate from InvalidPackageGroupError
// so the UI can show a targeted "ask your coach" nudge.
export class FourKidLessonsNotAllowedError extends Error {
  constructor() {
    super("four_kid_lessons_not_allowed");
    this.name = "FourKidLessonsNotAllowedError";
  }
}

// The balance already covers the lessons, so there is nothing to charge. Usually
// an earlier payment landed while the page was open.
export class NoShortfallError extends Error {
  constructor() {
    super("no_shortfall");
    this.name = "NoShortfallError";
  }
}

export async function createCheckoutSession(
  input: CreateCheckoutSessionInput,
): Promise<CreateCheckoutSessionResult> {
  // ADR 043: both branches read the household's billing flags so the
  // amount Stripe sees is exactly what the parent sees on the balance
  // card. Package purchases are gated to the effective usual group size
  // (the one tile the parent sees). Top-ups collapse to the 1-kid rate
  // under always_charge_one_kid_rate. 4-kid is gated at both sites.
  const pricing = await loadHouseholdPricing(input.householdId);

  if (input.body.kind === "package") {
    if (input.body.swimmerCount === 4 && !pricing.allowFourKidLessons) {
      throw new FourKidLessonsNotAllowedError();
    }
    if (input.body.swimmerCount !== pricing.effectiveUsualGroupSize) {
      throw new InvalidPackageGroupError(
        input.body.swimmerCount,
        pricing.effectiveUsualGroupSize,
      );
    }
  } else {
    const requested =
      input.body.kind === "topup"
        ? [input.body.lessonTopup.swimmerCount]
        : input.body.lessons.map((group) => group.swimmerCount);
    if (requested.includes(4) && !pricing.allowFourKidLessons) {
      throw new FourKidLessonsNotAllowedError();
    }
  }

  const { metadata, amountCents, description } =
    input.body.kind === "shortfall"
      ? await buildShortfallLineItem(input, input.body.lessons, pricing)
      : buildLineItem(input, input.body, pricing);

  // The browser can suggest a relative path to return to after Checkout
  // (via `body.successReturnTo`); the Zod schema already forbids a scheme
  // or host, so joining it under `input.siteUrl` can't escape our origin.
  // Defaults to the balance page.
  const returnPath = input.body.successReturnTo ?? "/account/balance";
  const separator = returnPath.includes("?") ? "&" : "?";
  const successUrl = `${input.siteUrl}${returnPath}${separator}topup=success`;
  const cancelUrl = `${input.siteUrl}${returnPath}${separator}topup=cancelled`;

  // All amounts are integer cents under our pricing module; USD is the
  // only currency the business operates in.
  const session = await getStripe().checkout.sessions.create({
    mode: "payment",
    // Payment methods are configured in the Stripe dashboard (test + live).
    // Omitting payment_method_types lets Stripe present card plus any other
    // methods Jason enables (Link, Apple Pay, Google Pay) without a code
    // change here.
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: amountCents,
          product_data: {
            name: description,
          },
        },
      },
    ],
    // ADR 036 §3: the success redirect is cosmetic. The balance page
    // re-reads from the DB and shows a toast; it never writes, so a
    // forged success URL cannot mint credit.
    success_url: successUrl,
    cancel_url: cancelUrl,
    // Metadata is flat string→string per Stripe's API shape. The webhook
    // handler parses it back with CheckoutMetadataSchema.
    metadata: toStringMap(metadata),
  });

  if (!session.url) {
    // A Stripe-hosted Checkout session always returns a URL for `mode: payment`.
    // Null here would mean a Stripe behavior change; fail loud rather than
    // returning an unusable session.
    throw new Error("Stripe Checkout session created without a URL");
  }

  return { sessionId: session.id, url: session.url };
}

interface LineItem {
  metadata: CheckoutMetadata;
  amountCents: number;
  description: string;
}

// Charges only what the balance is missing. The lessons and the balance both go
// in the metadata, so the webhook can work out the same amount again.
async function buildShortfallLineItem(
  input: CreateCheckoutSessionInput,
  lessonGroups: CheckoutLessonGroup[],
  pricing: { alwaysChargeOneKidRate: boolean },
): Promise<LineItem> {
  const billedGroups = lessonGroups.map((group) => ({
    ...group,
    swimmerCount: billableSwimmerCount(group.swimmerCount, pricing.alwaysChargeOneKidRate),
  }));
  const balanceCents = await getHouseholdBalance(input.householdId);
  const amountCents = bookingShortfallCents(billedGroups, balanceCents);
  if (amountCents === 0) throw new NoShortfallError();
  const lessonCount = billedGroups.reduce((sum, group) => sum + group.quantity, 0);
  return {
    amountCents,
    description: `Lesson credit · ${lessonCount} ${lessonCount === 1 ? "lesson" : "lessons"}`,
    metadata: {
      kind: "shortfall",
      householdId: input.householdId,
      actorId: input.actorId,
      lessons: billedGroups,
      balanceCents,
    },
  };
}

function buildLineItem(
  input: CreateCheckoutSessionInput,
  body: Exclude<CheckoutSessionBody, { kind: "shortfall" }>,
  pricing: { alwaysChargeOneKidRate: boolean },
): LineItem {
  if (body.kind === "topup") {
    const { durationMinutes, swimmerCount, quantity } = body.lessonTopup;
    // ADR 043: the 1-kid-rate override applies at every charge site,
    // so a family on that flag always pays the 1-kid price even if the
    // top-up body names a larger group. The metadata records the
    // effective count so the webhook re-validation recomputes the same
    // amount Stripe collected.
    const effectiveSwimmerCount: SwimmerCount = pricing.alwaysChargeOneKidRate
      ? 1
      : swimmerCount;
    // ADR 036 Phase 8 Part B Stop 3 piece 8: multi-lesson top-up —
    // amount is quantity × per-lesson price. The webhook recomputes
    // the same product from metadata before crediting the balance,
    // so a caller that forges `quantity` or `amount_total` in flight
    // lands in amount_mismatch and never writes to the ledger.
    const amountCents =
      priceForLesson(durationMinutes, effectiveSwimmerCount) * quantity;
    const swimmerLabel = `${effectiveSwimmerCount} swimmer${effectiveSwimmerCount === 1 ? "" : "s"}`;
    const quantityLabel = `${quantity} × ${durationMinutes} min`;
    return {
      amountCents,
      description: `Lesson credit · ${quantityLabel} × ${swimmerLabel}`,
      metadata: {
        kind: "topup",
        householdId: input.householdId,
        actorId: input.actorId,
        durationMinutes,
        swimmerCount: effectiveSwimmerCount,
        quantity,
      },
    };
  }

  const { priceCents } = packagePrice(body.packageTier, body.swimmerCount);
  const tierLabel = body.packageTier === "cannonball" ? "Cannonball" : "Deep End";
  return {
    amountCents: priceCents,
    description: `${tierLabel} package · ${body.swimmerCount} swimmer${body.swimmerCount === 1 ? "" : "s"}`,
    metadata: {
      kind: "package",
      householdId: input.householdId,
      actorId: input.actorId,
      packageTier: body.packageTier,
      swimmerCount: body.swimmerCount,
    },
  };
}

// Stripe's SDK types metadata as Record<string, string> — numbers, booleans,
// and nested shapes are rejected at send. Convert each field to string so a
// future metadata addition doesn't silently violate the contract.
function toStringMap(metadata: CheckoutMetadata): Stripe.MetadataParam {
  const entries: [string, string][] = Object.entries(metadata).map(
    ([key, value]) => [key, Array.isArray(value) ? formatLessonGroups(value) : String(value)],
  );
  return Object.fromEntries(entries);
}
