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
import { and, desc, eq, lt, or, sql } from "drizzle-orm";

import {
  approximatePrivateHours,
  balanceDisplayType,
  BalanceHistoryQuerySchema,
  CheckoutSessionBodySchema,
  hourlyRateCents,
  type BalanceHistoryEntry,
  type BalanceHistoryQuery,
  type BalanceHistoryResponse,
  type BalanceResponse,
  type CheckoutSessionBody,
  type CheckoutSessionResponse,
} from "@swim-app/shared";

import { db } from "../db/client";
import { householdBalanceLedger } from "../db/schema";
import { loadLessonLedgerMeta } from "../lib/lessonLedgerMeta";
import { loadHouseholdPricing } from "../lib/householdPricing";
import { isPackageTier } from "../lib/ledgerFieldTypes";
import { getEnv } from "../lib/env";
import { asyncHandler } from "../middleware/asyncHandler";
import { requireCurrentPolicyAcceptance } from "../middleware/requireCurrentPolicyAcceptance";
import { requireHouseholdMember } from "../middleware/requireHouseholdMember";
import { requireParent } from "../middleware/requireParent";
import { requireUser } from "../middleware/requireUser";
import { validate } from "../middleware/validate";
import { getHouseholdBalance } from "../services/balance";
import {
  createCheckoutSession,
  FourKidLessonsNotAllowedError,
  InvalidPackageGroupError,
} from "../services/stripe";

export const paymentsRouter = Router();
export const balanceRouter = Router();

paymentsRouter.post(
  "/checkout-session",
  requireUser,
  requireParent,
  requireHouseholdMember,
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
  validate({}),
  asyncHandler(async (req, res) => {
    const [balanceCents, pricing] = await Promise.all([
      getHouseholdBalance(req.householdId),
      loadHouseholdPricing(req.householdId),
    ]);
    // ADR 043: the balance card "≈ N hours" line uses the family's
    // effective-group hourly rate so the hours reflect what they actually
    // buy. The grid below uses priceForLesson directly per cell.
    const response: BalanceResponse = {
      balanceCents,
      approximatePrivateHours: approximatePrivateHours(
        balanceCents,
        hourlyRateCents(pricing.effectiveUsualGroupSize),
      ),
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
// table without re-summing on every render. Pagination is cursor-based —
// the server encodes (created_at, id) so a deterministic order survives
// identical-timestamp rows that an atomic package purchase might emit.

// 20 rows per page matches the "Load more" affordance in the balance
// history UI — enough to see a few weeks of activity at a glance
// without pushing the lesson-booking context off the screen on a
// phone. The running balance stays correct across pages because the
// server anchors the per-page sum to the ledger's temporal boundary,
// not the cursor position (see assemble loop below).
const HISTORY_PAGE_SIZE = 20;

interface HistoryCursor {
  createdAt: string;
  id: string;
}

function encodeCursor(cursor: HistoryCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeCursor(raw: string | undefined): HistoryCursor | null {
  if (!raw) return null;
  try {
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    const parsed = JSON.parse(decoded) as Partial<HistoryCursor>;
    if (typeof parsed.createdAt !== "string" || typeof parsed.id !== "string") return null;
    return { createdAt: parsed.createdAt, id: parsed.id };
  } catch {
    return null;
  }
}

balanceRouter.get(
  "/me/balance/history",
  requireUser,
  requireParent,
  requireHouseholdMember,
  validate({ query: BalanceHistoryQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as BalanceHistoryQuery;
    const cursor = decodeCursor(query.cursor);

    // Fetch one row beyond the page size so we know whether to issue a
    // next cursor. The partial `(household_id, created_at DESC)` index
    // (migration 0076) covers this read.
    const whereClauses = [eq(householdBalanceLedger.householdId, req.householdId)];
    if (cursor) {
      // Strict lex-less than on (created_at DESC, id DESC) — rows "older"
      // than the cursor's position. Composite cursor keeps pagination
      // deterministic under identical createdAt values.
      whereClauses.push(
        or(
          lt(householdBalanceLedger.createdAt, new Date(cursor.createdAt)),
          and(
            eq(householdBalanceLedger.createdAt, new Date(cursor.createdAt)),
            lt(householdBalanceLedger.id, cursor.id),
          ),
        )!,
      );
    }

    const rows = await db
      .select({
        id: householdBalanceLedger.id,
        entryType: householdBalanceLedger.entryType,
        amountCents: householdBalanceLedger.amountCents,
        reason: householdBalanceLedger.reason,
        lessonId: householdBalanceLedger.lessonId,
        packageTier: householdBalanceLedger.packageTier,
        cardLast4: householdBalanceLedger.cardLast4,
        createdAt: householdBalanceLedger.createdAt,
      })
      .from(householdBalanceLedger)
      .where(and(...whereClauses))
      .orderBy(desc(householdBalanceLedger.createdAt), desc(householdBalanceLedger.id))
      .limit(HISTORY_PAGE_SIZE + 1);

    const hasMore = rows.length > HISTORY_PAGE_SIZE;
    const pageRows = rows.slice(0, HISTORY_PAGE_SIZE);

    // Lesson rows (lesson_charge / refund_to_balance / free_lesson) carry
    // a lessonId; look up each lesson's time, duration, and swimmer roster
    // so the display string can identify *which* lesson the charge was
    // for instead of a bare "Lesson". One batched query per page.
    const lessonMeta = await loadLessonLedgerMeta(
      pageRows.map((row) => row.lessonId).filter((id): id is string => id !== null),
    );

    // Compute running balance per row. We can't do this per-page with just
    // the page's rows — "running balance AFTER row N" needs the sum of
    // everything up to and including row N (DESC order means row N
    // includes everything older too). So: fetch SUM(amount_cents) WHERE
    // created_at <= pageRows[last].createdAt, then subtract each row's
    // own impact as we walk the page.
    //
    // For a household with hundreds of entries per year this is a
    // sub-millisecond SUM — the same shape getHouseholdBalance uses.
    if (pageRows.length > 0) {
      const earliest = pageRows[pageRows.length - 1]!;
      const sumRows = await db
        .select({
          sum: sql<string>`COALESCE(SUM(${householdBalanceLedger.amountCents}), 0)`,
        })
        .from(householdBalanceLedger)
        .where(
          and(
            eq(householdBalanceLedger.householdId, req.householdId),
            or(
              lt(householdBalanceLedger.createdAt, earliest.createdAt),
              and(
                eq(householdBalanceLedger.createdAt, earliest.createdAt),
                lt(householdBalanceLedger.id, earliest.id),
              ),
            )!,
          ),
        );
      // Start at the balance up to but not including the earliest row on
      // this page; we'll add each row's amount as we walk backwards.
      let acc = Number(sumRows[0]?.sum ?? "0");
      // Walk oldest → newest, assigning the running-balance *after* each
      // row.
      const reversed = [...pageRows].reverse();
      const walk = reversed.map((row) => {
        acc += row.amountCents;
        return { id: row.id, running: acc };
      });
      // Flip back to newest-first and pick the running balance per row.
      const runningById = new Map(walk.map((entry) => [entry.id, entry.running]));
      const entries: BalanceHistoryEntry[] = pageRows.map((row) => {
        const meta = row.lessonId ? lessonMeta.get(row.lessonId) ?? null : null;
        return {
          id: row.id,
          entryType: row.entryType,
          amountCents: row.amountCents,
          runningBalanceCents: runningById.get(row.id) ?? 0,
          createdAt: row.createdAt.toISOString(),
          displayType: balanceDisplayType({
            entryType: row.entryType,
            amountCents: row.amountCents,
            reason: row.reason,
            lessonStartsAt: meta?.lessonStartsAt ?? null,
            lessonSwimmerNames: meta?.lessonSwimmerNames ?? null,
          }),
          lessonId: meta ? row.lessonId : null,
          lessonStartsAt: meta?.lessonStartsAt ?? null,
          lessonDurationMinutes: meta?.lessonDurationMinutes ?? null,
          lessonType: meta?.lessonType ?? null,
          lessonSwimmerCount: meta?.lessonSwimmerCount ?? null,
          lessonSwimmerNames: meta?.lessonSwimmerNames ?? null,
          lessonLocationName: meta?.lessonLocationName ?? null,
          packageTier: isPackageTier(row.packageTier) ? row.packageTier : null,
          cardLast4: row.cardLast4,
          reason: row.reason,
        };
      });
      const last = pageRows[pageRows.length - 1]!;
      const response: BalanceHistoryResponse = {
        entries,
        nextCursor: hasMore
          ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.id })
          : null,
      };
      res.json(response);
      return;
    }

    const emptyResponse: BalanceHistoryResponse = { entries: [], nextCursor: null };
    res.json(emptyResponse);
  }),
);
