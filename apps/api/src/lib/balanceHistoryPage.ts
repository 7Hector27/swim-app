import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  BALANCE_HISTORY_FILTER_ENTRY_TYPES,
  balanceDisplayType,
  type BalanceHistoryEntry,
  type BalanceHistoryFilter,
  type BalanceHistoryResponse,
} from "@swim-app/shared";

import { db } from "../db/client";
import { householdAuditLog, householdBalanceLedger } from "../db/schema";
import { isPackageTier } from "./ledgerFieldTypes";
import { loadLessonLedgerMeta } from "./lessonLedgerMeta";

export interface BalanceHistoryPageInput {
  householdId: string;
  // The id of the last row on the previous page.
  cursor: string | undefined;
  filter: BalanceHistoryFilter;
  pageSize: number;
}

// The ledger has no column for the payment method, so the webhook records Link
// on the audit row it writes with each credit.
async function loadLinkPaidLedgerIds(
  householdId: string,
  ledgerIds: readonly string[],
): Promise<Set<string>> {
  if (ledgerIds.length === 0) return new Set();
  const ledgerIdFromPayload = sql<string>`${householdAuditLog.payload}->>'ledgerId'`;
  const rows = await db
    .select({ ledgerId: ledgerIdFromPayload })
    .from(householdAuditLog)
    .where(
      and(
        eq(householdAuditLog.householdId, householdId),
        sql`${householdAuditLog.payload}->>'paidWith' = 'link'`,
        inArray(ledgerIdFromPayload, [...ledgerIds]),
      ),
    );
  return new Set(rows.map((row) => row.ledgerId));
}

// Newest first, one page at a time, for both the parent and the coach history.
//
// Rows written in one transaction (a package, a multi-lesson booking) share a
// timestamp down to the microsecond, and a JavaScript Date drops microseconds.
// So the position and the running balance are both worked out inside Postgres;
// only the row id ever leaves it.
export async function loadBalanceHistoryPage(
  input: BalanceHistoryPageInput,
): Promise<BalanceHistoryResponse> {
  // Summed before the filter, so a filtered row still shows the real balance.
  const ledger = db.$with("ledger").as(
    db
      .select({
        id: householdBalanceLedger.id,
        entryType: householdBalanceLedger.entryType,
        amountCents: householdBalanceLedger.amountCents,
        reason: householdBalanceLedger.reason,
        lessonId: householdBalanceLedger.lessonId,
        packageTier: householdBalanceLedger.packageTier,
        cardLast4: householdBalanceLedger.cardLast4,
        createdAt: householdBalanceLedger.createdAt,
        runningBalanceCents: sql<string>`SUM(${householdBalanceLedger.amountCents}) OVER (
          ORDER BY ${householdBalanceLedger.createdAt}, ${householdBalanceLedger.id}
        )`.as("running_balance_cents"),
      })
      .from(householdBalanceLedger)
      .where(eq(householdBalanceLedger.householdId, input.householdId)),
  );

  const rows = await db
    .with(ledger)
    .select()
    .from(ledger)
    .where(
      and(
        input.filter === "all"
          ? undefined
          : inArray(ledger.entryType, [...BALANCE_HISTORY_FILTER_ENTRY_TYPES[input.filter]]),
        // Looked up inside this household's rows, so another family's id
        // matches nothing and returns an empty page.
        input.cursor === undefined
          ? undefined
          : sql`(${ledger.createdAt}, ${ledger.id}) < (
              SELECT cursor_row.created_at, cursor_row.id
              FROM ledger AS cursor_row
              WHERE cursor_row.id = ${input.cursor}
            )`,
      ),
    )
    .orderBy(desc(ledger.createdAt), desc(ledger.id))
    .limit(input.pageSize + 1);

  const pageRows = rows.slice(0, input.pageSize);
  const [lessonMeta, linkPaidLedgerIds] = await Promise.all([
    loadLessonLedgerMeta(
      pageRows.map((row) => row.lessonId).filter((id): id is string => id !== null),
    ),
    loadLinkPaidLedgerIds(
      input.householdId,
      pageRows
        .filter((row) =>
          ["card_topup", "package_purchase", "package_bonus"].includes(row.entryType),
        )
        .map((row) => row.id),
    ),
  ]);

  const entries: BalanceHistoryEntry[] = pageRows.map((row) => {
    const meta = row.lessonId ? (lessonMeta.get(row.lessonId) ?? null) : null;
    return {
      id: row.id,
      entryType: row.entryType,
      amountCents: row.amountCents,
      runningBalanceCents: Number(row.runningBalanceCents),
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
      ...(linkPaidLedgerIds.has(row.id) && { paidWithLink: true }),
      reason: row.reason,
    };
  });

  return {
    entries,
    nextCursor: rows.length > input.pageSize ? (pageRows.at(-1)?.id ?? null) : null,
  };
}
