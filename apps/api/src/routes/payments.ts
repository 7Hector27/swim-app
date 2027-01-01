// Payments routes (ADR 036 Phase 3 + 5).
//
// POST /payments/checkout-session — creates a Stripe-hosted Checkout session
// and returns the URL the client redirects to. The body carries only pricing
// inputs (`kind` + the discriminated union); the amount is computed
// server-side from the shared pricing module and the authenticated user's
// household id is read from the session, never the body.
//
// GET /me/balance — authoritative household balance in integer cents plus
// an approximate private-hours derivation from the pricing module. Phase 5.
//
// GET /me/balance/history — reverse-chronological ledger entries for the
// caller's household with plain-language labels + running balance per row.
// Paginated at HISTORY_PAGE_SIZE rows via an opaque cursor. Phase 5.
//
// The webhook route lives in app.ts rather than this router so it can be
// wired before `express.json()` with its own raw-body middleware.

import { Router } from "express";

import {
  approximatePrivateHours,
  BalanceHistoryQuerySchema,
  CheckoutSessionBodySchema,
  type BalanceHistoryQuery,
  type BalanceHistoryResponse,
  type BalanceResponse,
  type CheckoutSessionBody,
  type CheckoutSessionResponse,
} from "@swim-app/shared";

import { loadBalanceHistoryPage } from "../lib/balanceHistoryPage";
import { loadHouseholdPricing } from "../lib/householdPricing";
import { getEnv } from "../lib/env";
import { asyncHandler } from "../middleware/asyncHandler";
import { requireCurrentPolicyAcceptance } from "../middleware/requireCurrentPolicyAcceptance";
import { requireHouseholdMember } from "../middleware/requireHouseholdMember";
import { requireHouseholdRole } from "../middleware/requireHouseholdRole";
import { requireParent } from "../middleware/requireParent";
import { requireUser } from "../middleware/requireUser";
import { validate } from "../middleware/validate";
import { getHouseholdBalance } from "../services/balance";
import {
  createCheckoutSession,
  FourKidLessonsNotAllowedError,
  InvalidPackageGroupError,
  NoShortfallError,
} from "../services/stripe";

export const paymentsRouter = Router();
export const balanceRouter = Router();

paymentsRouter.post(
  "/checkout-session",
  requireUser,
  requireParent,
  requireHouseholdMember,
  // Viewers can't see the family's money, so they can't add to it either.
  requireHouseholdRole("manager"),
  // ADR 036 Phase 8 Part B Stop 3 piece 3: both top-ups and packages
  // ride this one route. Gated so a parent with a stale policy
  // acceptance can't fund their balance before re-accepting.
  requireCurrentPolicyAcceptance,
  validate({ body: CheckoutSessionBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as CheckoutSessionBody;

    try {
      const result = await createCheckoutSession({
        householdId: req.householdId,
        actorId: req.profile.id,
        siteUrl: getEnv().siteUrl,
        body,
      });

      const response: CheckoutSessionResponse = {
        url: result.url,
        sessionId: result.sessionId,
      };
      res.status(201).json(response);
    } catch (err) {
      if (err instanceof InvalidPackageGroupError) {
        res.status(422).json({
          error: "invalid_package_group",
          expectedSwimmerCount: err.expectedSwimmerCount,
          requestedSwimmerCount: err.requestedSwimmerCount,
        });
        return;
      }
      if (err instanceof FourKidLessonsNotAllowedError) {
        res.status(422).json({ error: "four_kid_lessons_not_allowed" });
        return;
      }
      if (err instanceof NoShortfallError) {
        res.status(422).json({ error: "no_shortfall" });
        return;
      }
      throw err;
    }
  }),
);

// ── GET /me/balance (Phase 5) ────────────────────────────────────────────────

balanceRouter.get(
  "/me/balance",
  requireUser,
  requireParent,
  requireHouseholdMember,
  // Viewers don't see the family's money (docs/accounts.md).
  requireHouseholdRole("manager"),
  validate({}),
  asyncHandler(async (req, res) => {
    const [balanceCents, pricing] = await Promise.all([
      getHouseholdBalance(req.householdId),
      loadHouseholdPricing(req.householdId),
    ]);
    const response: BalanceResponse = {
      balanceCents,
      approximatePrivateHours: approximatePrivateHours(balanceCents),
      effectiveUsualGroupSize: pricing.effectiveUsualGroupSize,
      alwaysChargeOneKidRate: pricing.alwaysChargeOneKidRate,
      allowFourKidLessons: pricing.allowFourKidLessons,
    };
    res.json(response);
  }),
);

// ── GET /me/balance/history (Phase 5) ────────────────────────────────────────
//
// Reverse-chronological ledger entries for the caller's household. Each row
// carries a plain-language `displayType` ("Lesson", "Refund", "Added
// credit", "Package: Cannonball (2 swimmers)", "Jason adjusted") and the
// running balance after the row, so the client renders a one-row-one-number
// table without re-summing on every render. See lib/balanceHistoryPage.ts
// for how paging stays correct when several rows share a timestamp.

// Enough to see a few weeks of activity without a very long page on a phone.
const HISTORY_PAGE_SIZE = 20;

balanceRouter.get(
  "/me/balance/history",
  requireUser,
  requireParent,
  requireHouseholdMember,
  requireHouseholdRole("manager"),
  validate({ query: BalanceHistoryQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as BalanceHistoryQuery;
    const response: BalanceHistoryResponse = await loadBalanceHistoryPage({
      householdId: req.householdId,
      cursor: query.cursor,
      filter: query.filter ?? "all",
      pageSize: HISTORY_PAGE_SIZE,
    });
    res.json(response);
  }),
);
