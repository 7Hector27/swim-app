// Household balance ledger service (ADR 036 Phase 2).
//
// The ledger is the authoritative record of every dollar in and out of a
// household's prepaid balance. All writes go through this module so three
// invariants hold:
//
//   1. Every ledger row lands in the same transaction as its matching
//      `household_audit_log` row (CLAUDE.md audit-log rule).
//   2. Every read-then-write of balance runs under the per-household
//      advisory lock, so two concurrent transactions on one household
//      serialize and can't both decide the same dollars are available
//      (ADR 036 §1, concurrency).
//   3. Rows are append-only. A DB trigger (migration 0077) rejects every
//      UPDATE and DELETE; this module only inserts.
//
// The service accepts an existing transaction for inserts so callers can
// bundle balance movements with the state change they describe (lesson
// insert, Stripe webhook commit, etc.). `withBalanceLock` opens the
// transaction when the caller has nothing else to bundle.

import { and, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { db } from "../../db/client";
import * as schema from "../../db/schema";
import { householdAuditLog, householdBalanceLedger } from "../../db/schema";

type Db = PostgresJsDatabase<typeof schema>;

// Fixed profile id that represents "the system did this." Seeded by
// migration 0087. Used as the `actorId` for refunds triggered by a
// background sweep (the cron's expired-pending pass and the lazy-expiry
// safety net inside GET /coach/lessons) so the audit trail can't confuse
// a system-driven refund with an action a real parent took.
export const SYSTEM_ACTOR_ID = "00000000-0000-0000-0000-000000000000";

// Discriminated union of every ledger entry the service accepts. Shape
// matches the per-entry-type CHECK constraints on `household_balance_ledger`
// so a caller that satisfies the type also satisfies the DB. `actorId` is
// required on every write — automatic refund paths (cron, lazy expiry)
// use SYSTEM_ACTOR_ID so the audit trail distinguishes "a sweep did
// this" from "a parent did this."
export type LedgerEntryInput =
  | {
      entryType: "card_topup";
      householdId: string;
      actorId: string;
      amountCents: number;
      stripeCheckoutSessionId: string;
      stripePaymentIntentId: string | null;
    }
  | {
      entryType: "package_purchase";
      householdId: string;
      actorId: string;
      amountCents: number;
      stripeCheckoutSessionId: string;
      stripePaymentIntentId: string | null;
    }
  | {
      entryType: "package_bonus";
      householdId: string;
      actorId: string;
      amountCents: number;
      stripeCheckoutSessionId: string;
      stripePaymentIntentId: string | null;
    }
  | {
      entryType: "lesson_charge";
      householdId: string;
      actorId: string;
      amountCents: number;
      lessonId: string;
    }
  | {
      entryType: "refund_to_balance";
      householdId: string;
      actorId: string;
      amountCents: number;
      lessonId: string;
      // The lesson_charge ledger row this refund offsets (ADR 036
      // Phase 4, migration 0080). "One refund per charge" idempotency
      // is enforced by the DB-level partial UNIQUE index on
      // (refund_of_ledger_id) scoped to entry_type='refund_to_balance'.
      refundOfLedgerId: string;
    }
  | {
      entryType: "coach_adjustment";
      householdId: string;
      actorId: string;
      amountCents: number;
      reason: string;
    }
  | {
      entryType: "free_lesson";
      householdId: string;
      actorId: string;
      lessonId: string;
    }
  // ADR 036 Phase 8 Part B — cash-out refund engine.
  // Two shapes: matched (normal — allocated to a live card payment) and
  // unmatched (Stop 2 — refundable residual that couldn't be matched to
  // a live card payment; the ledger row carries null Stripe ids and
  // null refund_of, the CHECKs permit both as of migration 0083).
  | {
      entryType: "cash_refund";
      householdId: string;
      actorId: string;
      amountCents: number; // negative
      stripeCheckoutSessionId: string; // of the original payment
      stripePaymentIntentId: string; // of the original payment
      refundOfLedgerId: string; // the card_topup / package_purchase row
    }
  | {
      entryType: "cash_refund";
      householdId: string;
      actorId: string;
      amountCents: number; // negative
    }
  | {
      entryType: "balance_writeoff";
      householdId: string;
      actorId: string;
      amountCents: number; // negative
    }
  // ADR 043: coach-written credit for a legacy out-of-band package.
  // amount = hours × 12000 cents (positive). `reason` carries the
  // optional coach note so balance history can render it alongside
  // the "N hrs" label.
  | {
      entryType: "legacy_hours_import";
      householdId: string;
      actorId: string;
      amountCents: number; // positive
      reason: string | null;
    };

// One audit action per entry type (ADR 036 §1). `package_bonus` shares the
// action with `package_purchase` — both audit rows describe the same
// parent-initiated package buy.
const AUDIT_ACTIONS: Record<LedgerEntryInput["entryType"], string> = {
  card_topup: "balance_card_topup",
  package_purchase: "balance_package_purchased",
  package_bonus: "balance_package_purchased",
  lesson_charge: "balance_lesson_charged",
  refund_to_balance: "balance_lesson_refunded",
  coach_adjustment: "balance_coach_adjusted",
  free_lesson: "balance_free_lesson",
  // ADR 036 Phase 8 Part B — cash-out refund engine.
  cash_refund: "balance_cash_refunded",
  balance_writeoff: "balance_written_off",
  // ADR 043 — coach-written credit for a legacy out-of-band package.
  legacy_hours_import: "balance_legacy_hours_imported",
};

/**
 * Sum the household's live ledger rows. Returns integer cents. Safe to call
 * outside a transaction for display (`GET /me/balance`); callers that use
 * the number to decide whether a write is allowed must call it inside the
 * balance lock (`withBalanceLock` → `getHouseholdBalance(id, tx)`), or the
 * read is racy.
 */
export async function getHouseholdBalance(
  householdId: string,
  dbOrTx: Db = db,
): Promise<number> {
  const rows = await dbOrTx
    .select({
      sum: sql<string>`COALESCE(SUM(${householdBalanceLedger.amountCents}), 0)`,
    })
    .from(householdBalanceLedger)
    .where(eq(householdBalanceLedger.householdId, householdId));
  return Number(rows[0]?.sum ?? "0");
}

/**
 * Insert one ledger row and its matching audit row in the given transaction.
 * The caller holds the advisory lock (via `withBalanceLock` or the enclosing
 * transaction that already took the lock) so the read-check-write cycle is
 * atomic from the perspective of any other household-balance writer.
 *
 * Returns the new ledger row's id. The audit row's payload carries this id
 * so audit traces back to the exact ledger entry it describes.
 */
export async function applyLedgerEntry(
  tx: Db,
  input: LedgerEntryInput,
): Promise<string> {
  const amountCents = input.entryType === "free_lesson" ? 0 : input.amountCents;

  const lessonId =
    input.entryType === "lesson_charge"
      || input.entryType === "refund_to_balance"
      || input.entryType === "free_lesson"
      ? input.lessonId
      : null;

  // `cash_refund` has two shapes (matched + unmatched residual); use
  // `in` checks instead of entryType-only narrowing so the discriminator
  // overlap doesn't break property access.
  const stripeCheckoutSessionId =
    "stripeCheckoutSessionId" in input ? input.stripeCheckoutSessionId : null;

  const stripePaymentIntentId =
    "stripePaymentIntentId" in input ? input.stripePaymentIntentId : null;

  const reason =
    input.entryType === "coach_adjustment"
      ? input.reason
      : input.entryType === "legacy_hours_import"
        ? input.reason
        : null;

  const refundOfLedgerId =
    "refundOfLedgerId" in input ? input.refundOfLedgerId : null;

  const insertedRows = await tx
    .insert(householdBalanceLedger)
    .values({
      householdId: input.householdId,
      entryType: input.entryType,
      amountCents,
      lessonId,
      stripeCheckoutSessionId,
      stripePaymentIntentId,
      actorId: input.actorId,
      reason,
      refundOfLedgerId,
    })
    .returning({ id: householdBalanceLedger.id });

  const ledgerId = insertedRows[0]?.id;
  if (!ledgerId) {
    // `returning` with a successful insert always yields one row; the undefined
    // branch is a type-narrowing guard, not an expected runtime state.
    throw new Error("applyLedgerEntry: ledger insert returned no row");
  }

  const auditPayload: Record<string, unknown> = {
    ledgerId,
    entryType: input.entryType,
    amountCents,
  };
  if (lessonId !== null) {
    auditPayload["lessonId"] = lessonId;
  }
  if (stripeCheckoutSessionId !== null) {
    auditPayload["stripeSessionId"] = stripeCheckoutSessionId;
  }
  if (reason !== null) {
    auditPayload["reason"] = reason;
  }

  await tx.insert(householdAuditLog).values({
    householdId: input.householdId,
    actorId: input.actorId,
    action: AUDIT_ACTIONS[input.entryType],
    payload: auditPayload,
  });

  return ledgerId;
}

/**
 * Open a transaction, acquire the per-household balance advisory lock, and
 * run `fn` inside it. Two concurrent calls with the same `householdId` run
 * serially; calls with different ids do not block each other.
 *
 * The lock namespace is independent of the lesson-day lock (ADR 029). When a
 * flow needs both (e.g. parent booking under Phase 4), the day lock is taken
 * first, then this one — one consistent acquire order across the codebase.
 */
export async function withBalanceLock<T>(
  householdId: string,
  fn: (tx: Db) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${"household-balance:" + householdId}))`,
    );
    return fn(tx);
  });
}

export type RefundLessonChargeResult =
  | { refunded: false; reason: "no_charge" | "already_refunded" }
  | { refunded: true; amountCents: number; ledgerId: string };

/**
 * Read a lesson's current outstanding charge amount in positive cents —
 * the dollar amount that would land back on the household's balance if
 * the lesson were cancelled now. Safe to call outside a transaction: the
 * value is a stable property of the ledger at read time and the UI uses
 * it for display only (the actual refund still re-reads inside the
 * balance lock in `refundLessonCharge`). Returns null when the lesson
 * has no outstanding charge (free, pre-Phase-4, or already-refunded).
 *
 * `householdId` is required and scopes the ledger read: the function
 * returns null if the lesson's charge lives on a different household
 * than the one the caller asserted it belongs to. Callers are
 * responsible for proving the lesson belongs to `householdId` before
 * calling (via a prior auth-scoped lesson query); passing the pair
 * here makes the leak-proof invariant ("a caller cannot read another
 * household's charge via a lesson id") part of this function's type.
 */
export async function getLessonOutstandingChargeCents(
  lessonId: string,
  householdId: string,
  dbOrTx: Db = db,
): Promise<number | null> {
  const outstanding = await findOutstandingLessonCharge(dbOrTx, lessonId, householdId);
  if (!outstanding) return null;
  // Charges are stored negative; flip to the positive refund amount.
  return -outstanding.amountCents;
}

/**
 * Find the lesson's current outstanding `lesson_charge` row — the one that
 * has not yet been offset by a `refund_to_balance`. A lesson may accumulate
 * several lesson_charge rows across its lifetime (duration-change
 * reschedule refunds the old charge and writes a new one at the new
 * price), so "the charge" isn't a fixed concept per lesson; it's "the
 * most recent charge that has no matching refund". Returns null if no such
 * row exists (free lessons, pre-Phase-4 rows, or a lesson whose charge
 * has already been refunded).
 */
async function findOutstandingLessonCharge(
  tx: Db,
  lessonId: string,
  householdId: string,
): Promise<{ id: string; amountCents: number } | null> {
  const rows = await tx.execute<{
    id: string;
    amount_cents: number;
  }>(sql`
    SELECT charge.id, charge.amount_cents
    FROM household_balance_ledger AS charge
    LEFT JOIN household_balance_ledger AS refund
      ON refund.refund_of_ledger_id = charge.id
      AND refund.entry_type = 'refund_to_balance'
    WHERE charge.lesson_id = ${lessonId}
      AND charge.household_id = ${householdId}
      AND charge.entry_type = 'lesson_charge'
      AND refund.id IS NULL
    ORDER BY charge.created_at DESC
    LIMIT 1
  `);
  const row = rows[0];
  if (!row) return null;
  return { id: row.id, amountCents: row.amount_cents };
}

/**
 * Write a `refund_to_balance` row that offsets the lesson's current
 * outstanding charge, in the same transaction as the caller's state
 * change. Refunds are idempotent per charge: once a charge has been
 * offset, a second call for the same lesson returns `{ refunded: false,
 * reason: "already_refunded" }` without writing a second row (and
 * without loosening the DB uniqueness guard that prevents the concurrent
 * double-refund race).
 *
 * Multiple lifetime charges per lesson are supported: a lesson charged,
 * refunded (reschedule-reprice), re-charged, then cancelled will refund
 * the current (newer) charge on the cancel — not the already-offset
 * first charge.
 *
 * Refund amount is read from the stored charge — never recomputed from
 * the current rate card — so rate changes between booking and refund
 * don't leak either direction.
 */
export async function refundLessonCharge(
  tx: Db,
  args: { householdId: string; lessonId: string; actorId: string },
): Promise<RefundLessonChargeResult> {
  const outstanding = await findOutstandingLessonCharge(tx, args.lessonId, args.householdId);
  if (!outstanding) {
    // Either the lesson has no lesson_charge rows at all (free lesson,
    // pre-Phase-4 row) or every charge already has a matching refund.
    // We can distinguish these by looking at the raw charge count, but
    // callers only care about "nothing to do" semantics.
    const anyChargeRows = await tx
      .select({ id: householdBalanceLedger.id })
      .from(householdBalanceLedger)
      .where(
        and(
          eq(householdBalanceLedger.lessonId, args.lessonId),
          eq(householdBalanceLedger.entryType, "lesson_charge"),
        ),
      )
      .limit(1);
    return {
      refunded: false,
      reason: anyChargeRows.length === 0 ? "no_charge" : "already_refunded",
    };
  }

  // Charge amounts are stored negative; flip the sign to produce the
  // refund. The DB enforces at most one refund per lesson_charge row via
  // the partial UNIQUE on (refund_of_ledger_id) scoped to
  // entry_type='refund_to_balance'. ON CONFLICT DO NOTHING keeps the
  // transaction healthy on the (rare, requires-lock-bypass) race.
  const refundAmount = -outstanding.amountCents;
  const insertedRows = await tx
    .insert(householdBalanceLedger)
    .values({
      householdId: args.householdId,
      entryType: "refund_to_balance",
      amountCents: refundAmount,
      lessonId: args.lessonId,
      actorId: args.actorId,
      refundOfLedgerId: outstanding.id,
    })
    .onConflictDoNothing({
      target: householdBalanceLedger.refundOfLedgerId,
      // The partial unique index is predicated on entry_type; Postgres
      // requires the inference predicate to match the index predicate
      // exactly before it will use the partial index for the conflict
      // check.
      where: sql`entry_type = 'refund_to_balance'`,
    })
    .returning({ id: householdBalanceLedger.id });

  const ledgerId = insertedRows[0]?.id;
  if (!ledgerId) {
    return { refunded: false, reason: "already_refunded" };
  }

  await tx.insert(householdAuditLog).values({
    householdId: args.householdId,
    actorId: args.actorId,
    action: AUDIT_ACTIONS["refund_to_balance"],
    payload: {
      ledgerId,
      entryType: "refund_to_balance",
      amountCents: refundAmount,
      lessonId: args.lessonId,
      refundOfLedgerId: outstanding.id,
    },
  });

  return { refunded: true, amountCents: refundAmount, ledgerId };
}

/**
 * Shared "refund on cancel-ish status change" step. Every code path that
 * moves a lesson to a non-billable terminal status (canceled, declined,
 * expired, no_show) must call this inside the same transaction as the
 * status UPDATE so the charge refund cannot be skipped.
 *
 * Does two things in order:
 *   1. Acquires the per-household balance advisory lock for every
 *      distinct household in sorted order — matches the global lock
 *      acquisition order used elsewhere so concurrent writers never
 *      deadlock.
 *   2. Calls `refundLessonCharge` once per lesson. The underlying DB
 *      partial-unique on `refund_of_ledger_id` scoped to
 *      `entry_type='refund_to_balance'` makes a double-call safe.
 *
 * Returns a map of `lessonId → refundAmountCents` for every lesson
 * that actually refunded (free lessons and already-refunded ones are
 * absent), so callers can snapshot amounts into email payloads
 * without re-reading the ledger.
 */
export async function refundLessonsForStatusChange(
  tx: Db,
  args: {
    lessons: ReadonlyArray<{ lessonId: string; householdId: string }>;
    actorId: string;
  },
): Promise<Map<string, number>> {
  const householdsToLock = Array.from(
    new Set(args.lessons.map((lesson) => lesson.householdId)),
  ).sort();
  for (const householdId of householdsToLock) {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${"household-balance:" + householdId}))`,
    );
  }

  const refundByLessonId = new Map<string, number>();
  for (const lesson of args.lessons) {
    const refund = await refundLessonCharge(tx, {
      householdId: lesson.householdId,
      lessonId: lesson.lessonId,
      actorId: args.actorId,
    });
    if (refund.refunded) {
      refundByLessonId.set(lesson.lessonId, refund.amountCents);
    }
  }
  return refundByLessonId;
}
