// Coach-side household-balance endpoints (ADR 036 Phase 6).
//
// Three read endpoints and one write endpoint:
//
//   GET  /coach/households/balances               — list every household
//   GET  /coach/households/:householdId/balance    — one household's balance
//   GET  /coach/households/:householdId/balance/history
//                                                  — paginated ledger history
//   POST /coach/households/:householdId/balance/adjust
//                                                  — coach-initiated adjustment
//
// All of these sit under /coach so they inherit the requireUser + requireCoach
// chain from `coachRouter`. Response shapes for the per-household endpoints
// mirror `/me/balance` + `/me/balance/history` on purpose — the parent and
// the coach see the exact same rows, so the shared schemas are the contract.
//
// Mount note: the existing `GET /coach/households` search endpoint lives in
// coachLessons.ts. These additional endpoints use suffixed paths
// (`/balances`, `/:id/balance`, `/:id/balance/history`) so there's no
// routing ambiguity between them.

import { Router } from "express";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  ilike,
  inArray,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import {
  approximatePrivateHours,
  balanceDisplayType,
  BalanceEntryTypeSchema,
  BalanceHistoryQuerySchema,
  CashOutBreakdownSchema,
  CashOutResponseSchema,
  CoachAdjustBalanceBodySchema,
  CoachFamiliesPageQuerySchema,
  CoachLegacyHoursImportBodySchema,
  COACH_FAMILIES_PAGE_SIZE,
  CoachUpdateHouseholdBillingBodySchema,
  hourlyRateCents,
  HouseholdBillingSummarySchema,
  IdParamsSchema,
  type BalanceHistoryEntry,
  type BalanceHistoryQuery,
  type BalanceHistoryResponse,
  type BalanceResponse,
  type CashOutBreakdown,
  type CashOutResponse,
  type CoachAdjustBalanceBody,
  type CoachAdjustBalanceResponse,
  type CoachFamiliesPageQuery,
  type CoachHouseholdBalanceListResponse,
  type CoachHouseholdBalanceSummary,
  type CoachHouseholdBalanceSummaryResponse,
  type CoachLegacyHoursImportBody,
  type CoachLegacyHoursImportResponse,
  type CoachUpdateHouseholdBillingBody,
  type HouseholdBillingSummary,
  type IdParams,
  type NeedsManualRefundJob,
  type NeedsManualRefundListResponse,
  type BalanceEntryType,
} from "@swim-app/shared";

import { db } from "../db/client";
import {
  cashRefundJobs,
  households,
  householdAuditLog,
  householdMembers,
  householdBalanceLedger,
  profiles,
  swimmers,
} from "../db/schema";
import { loadCoachSwimmerList } from "../lib/coachSwimmerList";
import { loadHouseholdPricing } from "../lib/householdPricing";
import { loadLessonLedgerMeta } from "../lib/lessonLedgerMeta";
import { isPackageTier } from "../lib/ledgerFieldTypes";
import { getEnv } from "../lib/env";
import { asyncHandler } from "../middleware/asyncHandler";
import { validate } from "../middleware/validate";
import {
  applyLedgerEntry,
  executeCashOut,
  getCashOutBreakdown,
  getHouseholdBalance,
  kickCashRefundDrain,
  reasonForBanner,
  withBalanceLock,
} from "../services/balance";
import { enqueueBalanceAdjustedEmail } from "../services/emails/balanceAdjustedOutbox";
import { sendLessonEmailOutboxRow } from "../services/emails/sender";

export const coachHouseholdsRouter = Router();

// ── GET /coach/households/balances ──────────────────────────────────────────
//
// Paged roster: 20 households per page, with server-side search + sort.
// `search` is a case-insensitive substring match against household name
// OR any member's full name. `sort` picks between balance-asc, name-asc,
// and last-activity-desc. Response carries `items` plus pagination
// metadata and `lowBalanceCount` (families under one lesson's price,
// scoped to the same search) so the UI can render the top-of-page
// callouts without a second roundtrip.
//
// Everything runs in one REPEATABLE READ read-only transaction so the
// roster, aggregates, and the low-balance count see the same snapshot;
// without this a concurrent cash-out could skew the count relative to
// the rows on screen.

// $60 — one 30-min 1-swimmer lesson. Shared with the UI callout threshold.
const LOW_BALANCE_THRESHOLD_CENTS = 6_000;

// Build the per-household balance + last-activity aggregates joined
// to the roster. Same ledger-sum path that powers `getHouseholdBalance`,
// in bulk. A LEFT JOIN keeps households with zero ledger rows in the
// result (balance = 0, last activity = null). Takes the optional search
// filter so the summary count and the paged select share one source of
// truth — without this the UI's pager / low-balance callout drifted
// away from the items array whenever a search was active.
function buildRosterQuery(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  whereCondition?: SQL<unknown> | undefined,
) {
  const base = tx
    .select({
      id: households.id,
      name: households.name,
      balanceCents: sql<string>`COALESCE(SUM(${householdBalanceLedger.amountCents}), 0)`.as(
        "balance_cents",
      ),
      lastAt: sql<string | null>`MAX(${householdBalanceLedger.createdAt})::text`.as(
        "last_at",
      ),
    })
    .from(households)
    .leftJoin(
      householdBalanceLedger,
      eq(householdBalanceLedger.householdId, households.id),
    );
  const filtered = whereCondition !== undefined ? base.where(whereCondition) : base;
  return filtered.groupBy(households.id, households.name);
}

coachHouseholdsRouter.get(
  "/households/balances",
  validate({ query: CoachFamiliesPageQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as CoachFamiliesPageQuery;
    const page = query.page;
    const sort = query.sort;
    const search = query.search;

    // Search filter: name OR any member's full name (ILIKE). The EXISTS
    // subquery keeps the main household row set deduped — joining
    // household_members directly would multiply rows.
    const searchPattern = search ? `%${search}%` : null;
    const searchFilter =
      searchPattern === null
        ? undefined
        : or(
            ilike(households.name, searchPattern),
            exists(
              db
                .select({ one: sql`1` })
                .from(householdMembers)
                .innerJoin(profiles, eq(profiles.id, householdMembers.profileId))
                .where(
                  and(
                    eq(householdMembers.householdId, households.id),
                    ilike(profiles.fullName, searchPattern),
                  ),
                ),
            ),
          );

    const {
      totalCount,
      lowBalanceCount,
      pagedRows,
      memberRows,
      swimmerCountRows,
      swimmerSampleRows,
      lastEntryTypeRows,
    } = await db.transaction(
        async (tx) => {
          const whereCondition = searchFilter;
          const base = buildRosterQuery(tx, whereCondition).as("roster");

          // Count + low-balance tally in a single pass. The subquery is
          // already filtered inside buildRosterQuery, so total and
          // lowBalanceCount reflect the same set that the paged select
          // below returns in items.
          const summary = await tx
            .select({
              total: sql<string>`COUNT(*)`,
              lowCount: sql<string>`COUNT(*) FILTER (WHERE ${base.balanceCents}::bigint < ${LOW_BALANCE_THRESHOLD_CENTS})`,
            })
            .from(base);
          const totalCount = Number(summary[0]?.total ?? 0);
          const lowBalanceCount = Number(summary[0]?.lowCount ?? 0);

          if (totalCount === 0) {
            return {
              totalCount,
              lowBalanceCount,
              pagedRows: [],
              memberRows: [],
              swimmerCountRows: [],
              swimmerSampleRows: [],
              lastEntryTypeRows: [] as Array<{
                householdId: string | null;
                entryType: BalanceEntryType;
                createdAt: Date;
                id: string;
              }>,
            };
          }

          // Page selection: same aggregate shape, with the chosen sort.
          // Sort order maps to the three UI dropdown values.
          const sortClause =
            sort === "balance_asc"
              ? [asc(sql`balance_cents`), asc(sql`name`)]
              : sort === "name_asc"
                ? [asc(sql`name`)]
                : // activity_desc — nulls last so brand-new households
                  // (no ledger rows yet) don't float to the top of the
                  // "most recently active" list.
                  [sql`last_at DESC NULLS LAST`, asc(sql`name`)];

          const offset = (page - 1) * COACH_FAMILIES_PAGE_SIZE;

          // Re-declare the roster CTE with the same filter so the page
          // slice matches the count. Using a CTE lets us apply both the
          // search WHERE and the ORDER BY over the same derived columns.
          const pagedRowsRaw = await tx
            .select({
              id: households.id,
              name: households.name,
              balanceCents: sql<string>`COALESCE(SUM(${householdBalanceLedger.amountCents}), 0)`.as(
                "balance_cents",
              ),
              lastAt: sql<string | null>`MAX(${householdBalanceLedger.createdAt})::text`.as(
                "last_at",
              ),
            })
            .from(households)
            .leftJoin(
              householdBalanceLedger,
              eq(householdBalanceLedger.householdId, households.id),
            )
            .where(whereCondition)
            .groupBy(households.id, households.name)
            .orderBy(...sortClause)
            .limit(COACH_FAMILIES_PAGE_SIZE)
            .offset(offset);

          if (pagedRowsRaw.length === 0) {
            return {
              totalCount,
              lowBalanceCount,
              pagedRows: [],
              memberRows: [],
              swimmerCountRows: [],
              swimmerSampleRows: [],
              lastEntryTypeRows: [] as Array<{
                householdId: string | null;
                entryType: BalanceEntryType;
                createdAt: Date;
                id: string;
              }>,
            };
          }

          const pageIds = pagedRowsRaw.map((row) => row.id);
          const [memberRows, swimmerCountRows, swimmerSampleRows, lastEntryTypeRows] =
            await Promise.all([
              tx
                .select({
                  householdId: householdMembers.householdId,
                  fullName: profiles.fullName,
                  role: householdMembers.role,
                })
                .from(householdMembers)
                .innerJoin(profiles, eq(profiles.id, householdMembers.profileId))
                .where(inArray(householdMembers.householdId, pageIds)),
              tx
                .select({
                  householdId: swimmers.householdId,
                  count: sql<string>`COUNT(*)`,
                })
                .from(swimmers)
                .where(
                  and(
                    inArray(swimmers.householdId, pageIds),
                    sql`${swimmers.archivedAt} IS NULL`,
                  ),
                )
                .groupBy(swimmers.householdId),
              // First four active swimmer first-names per household for
              // the chip row. ROW_NUMBER keeps the sample stable per
              // household without a per-row subquery.
              tx
                .select({
                  householdId: swimmers.householdId,
                  id: swimmers.id,
                  firstName: swimmers.firstName,
                  rn: sql<string>`ROW_NUMBER() OVER (PARTITION BY ${swimmers.householdId} ORDER BY ${swimmers.firstName}, ${swimmers.id})`.as(
                    "rn",
                  ),
                })
                .from(swimmers)
                .where(
                  and(
                    inArray(swimmers.householdId, pageIds),
                    sql`${swimmers.archivedAt} IS NULL`,
                  ),
                ),
              // Newest ledger entry per household → entry type, so the
              // list can label last activity ("Lesson booked", "Funds
              // added", …) without a per-row subquery. The query pulls
              // every ledger row for the page's households, ordered
              // newest-first; the first row per household wins and the
              // rest are dropped in JS below. Over a 20-row page this
              // still visits a small index range, and avoids a raw
              // DISTINCT ON template.
              tx
                .select({
                  householdId: householdBalanceLedger.householdId,
                  entryType: householdBalanceLedger.entryType,
                  createdAt: householdBalanceLedger.createdAt,
                  id: householdBalanceLedger.id,
                })
                .from(householdBalanceLedger)
                .where(inArray(householdBalanceLedger.householdId, pageIds))
                .orderBy(
                  desc(householdBalanceLedger.createdAt),
                  desc(householdBalanceLedger.id),
                ),
            ]);

          return {
            totalCount,
            lowBalanceCount,
            pagedRows: pagedRowsRaw,
            memberRows,
            swimmerCountRows,
            swimmerSampleRows,
            lastEntryTypeRows,
          };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );

    const membersByHousehold = new Map<string, string[]>();
    const memberCountByHousehold = new Map<string, number>();
    const ownerByHousehold = new Map<string, string>();
    for (const row of memberRows) {
      const list = membersByHousehold.get(row.householdId) ?? [];
      if (row.fullName) list.push(row.fullName);
      membersByHousehold.set(row.householdId, list);
      memberCountByHousehold.set(
        row.householdId,
        (memberCountByHousehold.get(row.householdId) ?? 0) + 1,
      );
      if (row.role === "owner" && row.fullName) {
        ownerByHousehold.set(row.householdId, row.fullName);
      }
    }
    const countsByHousehold = new Map<string, number>();
    for (const row of swimmerCountRows) {
      // ADR 038: swimmers.householdId is nullable. The GROUP BY selected only
      // rows where householdId IS IN (pageIds), so SQL three-valued logic
      // already excluded nulls; this guard is for TypeScript's benefit.
      if (row.householdId === null) continue;
      countsByHousehold.set(row.householdId, Number(row.count));
    }
    // First four active swimmers per household — matches the schema cap.
    const swimmersByHousehold = new Map<
      string,
      CoachHouseholdBalanceSummary["activeSwimmers"]
    >();
    for (const row of swimmerSampleRows) {
      if (row.householdId === null) continue;
      if (Number(row.rn) > 4) continue;
      const list = swimmersByHousehold.get(row.householdId) ?? [];
      list.push({ id: row.id, firstName: row.firstName });
      swimmersByHousehold.set(row.householdId, list);
    }
    const lastEntryByHousehold = new Map<string, BalanceEntryType>();
    const entryTypeSet = new Set<string>(BalanceEntryTypeSchema.options);
    // Rows are ordered newest-first across the whole page set. First
    // row seen per householdId is that household's latest activity.
    for (const row of lastEntryTypeRows) {
      if (row.householdId === null) continue;
      if (lastEntryByHousehold.has(row.householdId)) continue;
      if (entryTypeSet.has(row.entryType)) {
        lastEntryByHousehold.set(
          row.householdId,
          row.entryType as BalanceEntryType,
        );
      }
    }

    // Hide empty-member households from the list. These are leftover
    // household rows whose last owner profile was scrubbed by the
    // ADR 034 "leave" deletion flow — the row survives for FK integrity
    // on audit log and ledger, but there's no person to show. See
    // docs/accounts.md.
    const allItems: CoachHouseholdBalanceSummary[] = pagedRows.map((row) => {
      const lastActivityAt = row.lastAt ? new Date(row.lastAt).toISOString() : null;
      return {
        householdId: row.id,
        householdName: row.name,
        memberFullNames: membersByHousehold.get(row.id) ?? [],
        ownerFullName: ownerByHousehold.get(row.id) ?? null,
        activeSwimmerCount: countsByHousehold.get(row.id) ?? 0,
        activeSwimmers: swimmersByHousehold.get(row.id) ?? [],
        balanceCents: Number(row.balanceCents),
        lastActivityAt,
        lastActivityType: lastEntryByHousehold.get(row.id) ?? null,
      };
    });
    const items = allItems.filter(
      (item) => (memberCountByHousehold.get(item.householdId) ?? 0) > 0,
    );

    const response: CoachHouseholdBalanceListResponse = {
      items,
      page,
      pageSize: COACH_FAMILIES_PAGE_SIZE,
      total: totalCount,
      lowBalanceCount,
    };
    res.json(response);
  }),
);

// ── GET /coach/households/:householdId/summary ─────────────────────────────
//
// Single-household summary, same shape as a row from the paged list.
// Detail-page server component reads household name + members + swimmer
// count from here now that the roster list is paged (the detail page
// can't assume a given id is on page 1 any more).

coachHouseholdsRouter.get(
  "/households/:id/summary",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    const {
      householdRow,
      memberRows,
      swimmerCountRows,
      swimmerSampleRows,
      balanceSumRow,
      lastActivityRow,
      lastEntryTypeRow,
    } = await db.transaction(
      async (tx) => {
        const householdRows = await tx
          .select({ id: households.id, name: households.name })
          .from(households)
          .where(eq(households.id, id))
          .limit(1);
        const householdRow = householdRows[0] ?? null;
        if (!householdRow) {
          return {
            householdRow: null,
            memberRows: [] as Array<{
              householdId: string;
              fullName: string | null;
              email: string | null;
              phone: string | null;
              role: "owner" | "manager" | "viewer";
            }>,
            swimmerCountRows: [] as Array<{
              householdId: string | null;
              count: string;
            }>,
            swimmerSampleRows: [] as Array<{
              householdId: string | null;
              id: string;
              firstName: string;
            }>,
            balanceSumRow: null as { sum: string } | null,
            lastActivityRow: null as { lastAt: string | null } | null,
            lastEntryTypeRow: null as { entryType: BalanceEntryType } | null,
          };
        }
        const [
          memberRows,
          swimmerCountRows,
          swimmerSampleRows,
          balanceSumRows,
          lastActivityRows,
          lastEntryTypeRows,
        ] = await Promise.all([
          tx
            .select({
              householdId: householdMembers.householdId,
              fullName: profiles.fullName,
              email: profiles.email,
              phone: profiles.phone,
              role: householdMembers.role,
            })
            .from(householdMembers)
            .innerJoin(profiles, eq(profiles.id, householdMembers.profileId))
            .where(eq(householdMembers.householdId, id)),
          tx
            .select({
              householdId: swimmers.householdId,
              count: sql<string>`COUNT(*)`,
            })
            .from(swimmers)
            .where(
              and(
                eq(swimmers.householdId, id),
                sql`${swimmers.archivedAt} IS NULL`,
              ),
            )
            .groupBy(swimmers.householdId),
          tx
            .select({
              householdId: swimmers.householdId,
              id: swimmers.id,
              firstName: swimmers.firstName,
            })
            .from(swimmers)
            .where(
              and(
                eq(swimmers.householdId, id),
                sql`${swimmers.archivedAt} IS NULL`,
              ),
            )
            .orderBy(asc(swimmers.firstName), asc(swimmers.id))
            .limit(4),
          tx
            .select({
              sum: sql<string>`COALESCE(SUM(${householdBalanceLedger.amountCents}), 0)`,
            })
            .from(householdBalanceLedger)
            .where(eq(householdBalanceLedger.householdId, id)),
          tx
            .select({
              lastAt: sql<string | null>`MAX(${householdBalanceLedger.createdAt})::text`,
            })
            .from(householdBalanceLedger)
            .where(eq(householdBalanceLedger.householdId, id)),
          tx
            .select({ entryType: householdBalanceLedger.entryType })
            .from(householdBalanceLedger)
            .where(eq(householdBalanceLedger.householdId, id))
            .orderBy(
              desc(householdBalanceLedger.createdAt),
              desc(householdBalanceLedger.id),
            )
            .limit(1),
        ]);
        return {
          householdRow,
          memberRows,
          swimmerCountRows,
          swimmerSampleRows,
          balanceSumRow: balanceSumRows[0] ?? null,
          lastActivityRow: lastActivityRows[0] ?? null,
          lastEntryTypeRow: (lastEntryTypeRows[0] ?? null) as
            | { entryType: BalanceEntryType }
            | null,
        };
      },
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );

    if (householdRow === null) {
      res.status(404).json({ error: "household_not_found" });
      return;
    }

    const memberFullNames = memberRows
      .map((row) => row.fullName)
      .filter((name): name is string => typeof name === "string" && name.length > 0);
    const ownerRow = memberRows.find((row) => row.role === "owner") ?? null;
    const activeSwimmerCount = Number(swimmerCountRows[0]?.count ?? 0);
    const activeSwimmers = swimmerSampleRows
      .filter((row): row is { householdId: string; id: string; firstName: string } =>
        row.householdId !== null,
      )
      .map((row) => ({ id: row.id, firstName: row.firstName }));
    const balanceCents = Number(balanceSumRow?.sum ?? 0);
    const lastActivityAt = lastActivityRow?.lastAt
      ? new Date(lastActivityRow.lastAt).toISOString()
      : null;

    const response: CoachHouseholdBalanceSummaryResponse = {
      householdId: householdRow.id,
      householdName: householdRow.name,
      memberFullNames,
      ownerFullName: ownerRow?.fullName ?? null,
      ownerEmail: ownerRow?.email ?? null,
      ownerPhone: ownerRow?.phone ?? null,
      activeSwimmerCount,
      activeSwimmers,
      balanceCents,
      lastActivityAt,
      lastActivityType: lastEntryTypeRow?.entryType ?? null,
    };
    res.json(response);
  }),
);

// ── GET /coach/households/:householdId/swimmers ────────────────────────────
//
// Active swimmers in the household, same CoachSwimmer shape as the roster
// list. Archived swimmers are excluded; a household with none returns [].
// 404 only when the household row is missing — an empty roster is a valid
// state (newly created family).

coachHouseholdsRouter.get(
  "/households/:id/swimmers",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    // 404 only when the household row itself is gone (hard-deleted via the
    // ADR 034 solo teardown after its swimmers were archived). A household
    // that still exists but whose swimmers were all archived surfaces as
    // [] from loadCoachSwimmerList, which the UI renders as "No swimmers
    // yet." — never as a missing-page.
    const householdRows = await db
      .select({ id: households.id })
      .from(households)
      .where(eq(households.id, id))
      .limit(1);
    if (householdRows.length === 0) {
      res.status(404).json({ error: "household_not_found" });
      return;
    }
    const result = await loadCoachSwimmerList(eq(swimmers.householdId, id));
    res.json(result);
  }),
);

// ── GET /coach/households/:householdId/balance ─────────────────────────────

coachHouseholdsRouter.get(
  "/households/:id/balance",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    // Confirm the household exists so we return 404 instead of a silent
    // `{ balanceCents: 0 }` on a typo or deleted-household id.
    const householdRows = await db
      .select({ id: households.id })
      .from(households)
      .where(eq(households.id, id))
      .limit(1);
    if (householdRows.length === 0) {
      res.status(404).json({ error: "household_not_found" });
      return;
    }
    const [balanceCents, pricing] = await Promise.all([
      getHouseholdBalance(id),
      loadHouseholdPricing(id),
    ]);
    // ADR 043: the coach family-detail view uses the same effective-group
    // hourly basis the parent surface shows, so the numbers Jason sees
    // match what the family sees.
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

// ── GET /coach/households/:householdId/balance/history ─────────────────────
//
// Reverse-chronological ledger view, same shape + cursor scheme as
// /me/balance/history. Centralizing the cursor helpers in a shared module
// would be premature — one more caller is fine; both implementations stay
// on the same (createdAt, id) convention so the cursor an older /me row
// produces parses correctly on either route.

const HISTORY_PAGE_SIZE = 10;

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

coachHouseholdsRouter.get(
  "/households/:id/balance/history",
  validate({ params: IdParamsSchema, query: BalanceHistoryQuerySchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    const query = req.query as unknown as BalanceHistoryQuery;
    const cursor = decodeCursor(query.cursor);

    const householdRows = await db
      .select({ id: households.id })
      .from(households)
      .where(eq(households.id, id))
      .limit(1);
    if (householdRows.length === 0) {
      res.status(404).json({ error: "household_not_found" });
      return;
    }

    const whereClauses = [eq(householdBalanceLedger.householdId, id)];
    if (cursor) {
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

    if (pageRows.length === 0) {
      const emptyResponse: BalanceHistoryResponse = { entries: [], nextCursor: null };
      res.json(emptyResponse);
      return;
    }

    // One query per page to pull lesson time + swimmer roster for any
    // lesson-tied rows. See payments.ts for the parent-side mirror.
    const lessonMeta = await loadLessonLedgerMeta(
      pageRows.map((row) => row.lessonId).filter((id): id is string => id !== null),
    );

    // Running-balance-after-each-row: same approach as /me/balance/history.
    // Fetch SUM for everything strictly older than the earliest row on this
    // page, then walk oldest→newest adding each row's amount.
    const earliest = pageRows[pageRows.length - 1]!;
    const sumRows = await db
      .select({
        sum: sql<string>`COALESCE(SUM(${householdBalanceLedger.amountCents}), 0)`,
      })
      .from(householdBalanceLedger)
      .where(
        and(
          eq(householdBalanceLedger.householdId, id),
          or(
            lt(householdBalanceLedger.createdAt, earliest.createdAt),
            and(
              eq(householdBalanceLedger.createdAt, earliest.createdAt),
              lt(householdBalanceLedger.id, earliest.id),
            ),
          )!,
        ),
      );
    let acc = Number(sumRows[0]?.sum ?? "0");
    const reversed = [...pageRows].reverse();
    const runningById = new Map<string, number>();
    for (const row of reversed) {
      acc += row.amountCents;
      runningById.set(row.id, acc);
    }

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
  }),
);

// ── POST /coach/households/:householdId/balance/adjust ──────────────────────
//
// Coach-initiated adjustment. Signed `amountCents` + required `reason`. A
// negative amount that would drop the running balance below zero is rejected
// with 422 insufficient_balance; the write + its audit row land in the same
// transaction via `applyLedgerEntry` inside `withBalanceLock`, so the
// read-check-write cycle is atomic per CLAUDE.md's audit-log rule and ADR
// 036 §1.
//
// Phase 7 will wire the balance_adjusted email outbox row. The ledger
// service already writes `balance_coach_adjusted` into
// `household_audit_log` in the same transaction, so the outbox dispatcher
// can key off that audit action — no email-specific hook lives here yet.

coachHouseholdsRouter.post(
  "/households/:id/balance/adjust",
  validate({ params: IdParamsSchema, body: CoachAdjustBalanceBodySchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    const body = req.body as CoachAdjustBalanceBody;

    const householdRows = await db
      .select({ id: households.id })
      .from(households)
      .where(eq(households.id, id))
      .limit(1);
    if (householdRows.length === 0) {
      res.status(404).json({ error: "household_not_found" });
      return;
    }

    const siteUrl = getEnv().siteUrl;
    const trimmedReason = body.reason.trim();
    const result = await withBalanceLock(id, async (tx) => {
      const currentBalance = await getHouseholdBalance(id, tx);
      const nextBalance = currentBalance + body.amountCents;
      if (nextBalance < 0) {
        return {
          kind: "insufficient_balance" as const,
          balanceCents: currentBalance,
          // For a negative amount, "price" is the absolute magnitude we
          // can't cover — reuses the parent-side 422 shape so UI mapping
          // (readInsufficientBalanceBody) stays uniform.
          priceCents: -body.amountCents,
          shortfallCents: -body.amountCents - currentBalance,
        };
      }
      const ledgerId = await applyLedgerEntry(tx, {
        entryType: "coach_adjustment",
        householdId: id,
        actorId: req.profile.id,
        amountCents: body.amountCents,
        reason: trimmedReason,
      });
      // ADR 036 Phase 7: enqueue the family-facing email in the same
      // transaction. The adjust modal warns Jason the family sees this
      // reason — the payload stores it verbatim.
      const outboxId = await enqueueBalanceAdjustedEmail(tx, {
        householdId: id,
        amountCents: body.amountCents,
        newBalanceCents: nextBalance,
        reason: trimmedReason,
        siteUrl,
      });
      return {
        kind: "ok" as const,
        ledgerId,
        balanceCents: nextBalance,
        outboxId,
      };
    });

    if (result.kind === "insufficient_balance") {
      req.log.warn(
        {
          event: "insufficient_balance",
          route: "POST /coach/households/:id/balance/adjust",
          householdId: id,
          balanceCents: result.balanceCents,
          priceCents: result.priceCents,
          shortfallCents: result.shortfallCents,
        },
        "coach adjustment rejected: would take balance below zero",
      );
      res.status(422).json({
        error: "insufficient_balance",
        balanceCents: result.balanceCents,
        priceCents: result.priceCents,
        shortfallCents: result.shortfallCents,
      });
      return;
    }

    const response: CoachAdjustBalanceResponse = {
      balanceCents: result.balanceCents,
      ledgerId: result.ledgerId,
    };
    res.status(201).json(response);
    // Post-commit microtask — the transaction is already committed by
    // the time this fires. A rollback would've thrown above and we never
    // reach here, so the outbox row either exists or the `outboxId` is
    // null (edge case: no household members to email).
    if (result.outboxId !== null) {
      queueMicrotask(() => {
        void sendLessonEmailOutboxRow(result.outboxId!);
      });
    }
  }),
);

// ── GET /coach/households/:householdId/balance/cash-out/preview ────────────
//
// Returns the breakdown Jason sees before clicking "Refund leftover balance"
// on the family detail page (ADR 036 Phase 8 Part B Stop 2). Pure read; no
// ledger writes. The same breakdown runs again inside executeCashOut's
// transaction so the preview is advisory — a concurrent coach adjustment
// between preview and confirm is resolved by the write-side balance lock.

coachHouseholdsRouter.get(
  "/households/:id/balance/cash-out/preview",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    const householdRows = await db
      .select({ id: households.id })
      .from(households)
      .where(eq(households.id, id))
      .limit(1);
    if (householdRows.length === 0) {
      res.status(404).json({ error: "household_not_found" });
      return;
    }
    const breakdown: CashOutBreakdown = await getCashOutBreakdown(id);
    // Shape confirmation — the schema is the contract with the UI.
    res.json(CashOutBreakdownSchema.parse(breakdown));
  }),
);

// ── POST /coach/households/:householdId/balance/cash-out ────────────────────
//
// Writes the cash_refund + balance_writeoff ledger rows and their drain
// jobs inside one transaction, then kicks the post-commit drain. Also
// enqueues the parent `balance_cashed_out` email (ADR 036 Phase 7). The
// deletion-path variant (`skipEmail: true`) is NOT used here — a coach-
// initiated cash-out always notifies the family.

coachHouseholdsRouter.post(
  "/households/:id/balance/cash-out",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    const householdRows = await db
      .select({ id: households.id })
      .from(households)
      .where(eq(households.id, id))
      .limit(1);
    if (householdRows.length === 0) {
      res.status(404).json({ error: "household_not_found" });
      return;
    }

    const result = await executeCashOut({
      householdId: id,
      actorId: req.profile.id,
    });

    const response: CashOutResponse = {
      breakdown: result.breakdown,
      refundJobCount: result.cashRefundJobIds.length,
      needsManualHandlingCents: result.needsManualHandlingCents,
    };
    res.status(200).json(CashOutResponseSchema.parse(response));

    // Post-commit kick — the drain claims the just-written jobs and
    // calls Stripe immediately. Passing the id list bypasses the
    // 2-minute cron-tick lead window on next_attempt_at so refunds
    // don't wait for the next tick. Residual needs-manual-handling
    // jobs are excluded from drainEligibleJobIds (no payment intent
    // to refund against).
    if (result.drainEligibleJobIds.length > 0) {
      kickCashRefundDrain(req.log, result.drainEligibleJobIds);
    }
    // Family receipt — queue the outbox send so the HTTP response
    // returns promptly. Null outboxId is the "no recipients" edge case.
    if (result.emailOutboxId !== null) {
      const emailOutboxId = result.emailOutboxId;
      queueMicrotask(() => {
        void sendLessonEmailOutboxRow(emailOutboxId);
      });
    }
  }),
);

// ── GET /coach/households/:householdId/needs-manual-refund ─────────────────
//
// Returns the pending needs-manual-handling cash-refund jobs the coach
// family-page banner surfaces. Reason strings are mapped through
// `reasonForBanner` so the UI never sees Stripe internals.

coachHouseholdsRouter.get(
  "/households/:id/needs-manual-refund",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    const householdRows = await db
      .select({ id: households.id })
      .from(households)
      .where(eq(households.id, id))
      .limit(1);
    if (householdRows.length === 0) {
      res.status(404).json({ error: "household_not_found" });
      return;
    }

    const jobRows = await db
      .select({
        id: cashRefundJobs.id,
        amountCents: cashRefundJobs.amountCents,
        needsManualReason: cashRefundJobs.needsManualReason,
        createdAt: cashRefundJobs.createdAt,
      })
      .from(cashRefundJobs)
      .where(
        and(
          eq(cashRefundJobs.householdId, id),
          eq(cashRefundJobs.status, "needs_manual_handling"),
        ),
      )
      .orderBy(desc(cashRefundJobs.createdAt));

    const jobs: NeedsManualRefundJob[] = jobRows.map((row) => ({
      id: row.id,
      amountCents: row.amountCents,
      reason: reasonForBanner(row.needsManualReason),
      createdAt: row.createdAt.toISOString(),
    }));
    const response: NeedsManualRefundListResponse = { jobs };
    res.json(response);
  }),
);

// ── GET /coach/households/:id/billing (ADR 043) ─────────────────────────────
//
// Billing summary surfaced on the coach family detail page. Combines the
// three per-family toggles with the server-derived effective usual group
// size (so the UI never re-derives the rule) and the current active
// swimmer count (so the UI can label "Auto" with the resulting number).

coachHouseholdsRouter.get(
  "/households/:id/billing",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    const householdRows = await db
      .select({ id: households.id })
      .from(households)
      .where(eq(households.id, id))
      .limit(1);
    if (householdRows.length === 0) {
      res.status(404).json({ error: "household_not_found" });
      return;
    }
    const pricing = await loadHouseholdPricing(id);
    const response: HouseholdBillingSummary = {
      usualGroupSize:
        pricing.usualGroupSize === 1 ||
        pricing.usualGroupSize === 2 ||
        pricing.usualGroupSize === 3 ||
        pricing.usualGroupSize === 4
          ? pricing.usualGroupSize
          : null,
      effectiveUsualGroupSize: pricing.effectiveUsualGroupSize,
      allowFourKidLessons: pricing.allowFourKidLessons,
      alwaysChargeOneKidRate: pricing.alwaysChargeOneKidRate,
      activeSwimmerCount: pricing.activeSwimmerCount,
    };
    res.json(HouseholdBillingSummarySchema.parse(response));
  }),
);

// ── PATCH /coach/households/:id/billing (ADR 043) ───────────────────────────
//
// Coach-only flip of the per-family toggles. Any subset of the three
// fields may be sent; each changed field writes its own householdAuditLog
// row in the same transaction so the history reads as a field-level diff.

coachHouseholdsRouter.patch(
  "/households/:id/billing",
  validate({ params: IdParamsSchema, body: CoachUpdateHouseholdBillingBodySchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    const body = req.body as CoachUpdateHouseholdBillingBody;

    const householdRows = await db
      .select({ id: households.id })
      .from(households)
      .where(eq(households.id, id))
      .limit(1);
    if (householdRows.length === 0) {
      res.status(404).json({ error: "household_not_found" });
      return;
    }

    await db.transaction(async (tx) => {
      const rows = await tx
        .select({
          usualGroupSize: households.usualGroupSize,
          allowFourKidLessons: households.allowFourKidLessons,
          alwaysChargeOneKidRate: households.alwaysChargeOneKidRate,
        })
        .from(households)
        .where(eq(households.id, id))
        .limit(1);
      const existing = rows[0];
      if (!existing) {
        return { kind: "not_found" as const };
      }

      // Compare each field; track the changes we emit audit rows for.
      const patch: Partial<{
        usualGroupSize: number | null;
        allowFourKidLessons: boolean;
        alwaysChargeOneKidRate: boolean;
      }> = {};
      const changes: Array<{ field: string; from: unknown; to: unknown }> = [];
      if (
        body.usualGroupSize !== undefined &&
        body.usualGroupSize !== existing.usualGroupSize
      ) {
        patch.usualGroupSize = body.usualGroupSize;
        changes.push({
          field: "usualGroupSize",
          from: existing.usualGroupSize,
          to: body.usualGroupSize,
        });
      }
      if (
        body.allowFourKidLessons !== undefined &&
        body.allowFourKidLessons !== existing.allowFourKidLessons
      ) {
        patch.allowFourKidLessons = body.allowFourKidLessons;
        changes.push({
          field: "allowFourKidLessons",
          from: existing.allowFourKidLessons,
          to: body.allowFourKidLessons,
        });
      }
      if (
        body.alwaysChargeOneKidRate !== undefined &&
        body.alwaysChargeOneKidRate !== existing.alwaysChargeOneKidRate
      ) {
        patch.alwaysChargeOneKidRate = body.alwaysChargeOneKidRate;
        changes.push({
          field: "alwaysChargeOneKidRate",
          from: existing.alwaysChargeOneKidRate,
          to: body.alwaysChargeOneKidRate,
        });
      }

      if (Object.keys(patch).length > 0) {
        await tx.update(households).set(patch).where(eq(households.id, id));
        for (const change of changes) {
          await tx.insert(householdAuditLog).values({
            householdId: id,
            actorId: req.profile.id,
            action: "household_billing_changed",
            payload: change,
          });
        }
      }
      return { kind: "ok" as const };
    });

    // Re-read so the response reflects the new effective derived group.
    const pricing = await loadHouseholdPricing(id);
    const response: HouseholdBillingSummary = {
      usualGroupSize:
        pricing.usualGroupSize === 1 ||
        pricing.usualGroupSize === 2 ||
        pricing.usualGroupSize === 3 ||
        pricing.usualGroupSize === 4
          ? pricing.usualGroupSize
          : null,
      effectiveUsualGroupSize: pricing.effectiveUsualGroupSize,
      allowFourKidLessons: pricing.allowFourKidLessons,
      alwaysChargeOneKidRate: pricing.alwaysChargeOneKidRate,
      activeSwimmerCount: pricing.activeSwimmerCount,
    };
    res.json(HouseholdBillingSummarySchema.parse(response));
  }),
);

// ── POST /coach/households/:id/balance/legacy-hours (ADR 043) ───────────────
//
// Credits a legacy out-of-band package purchase to the family's balance.
// amount = round(hours × 12000). Writes one legacy_hours_import ledger
// row + one householdAuditLog row in the same transaction.

coachHouseholdsRouter.post(
  "/households/:id/balance/legacy-hours",
  validate({
    params: IdParamsSchema,
    body: CoachLegacyHoursImportBodySchema,
  }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as unknown as IdParams;
    const body = req.body as CoachLegacyHoursImportBody;

    const householdRows = await db
      .select({ id: households.id })
      .from(households)
      .where(eq(households.id, id))
      .limit(1);
    if (householdRows.length === 0) {
      res.status(404).json({ error: "household_not_found" });
      return;
    }

    const amountCents = Math.round(body.hours * 12_000);
    const note = body.note?.trim() ?? "";
    const reason = note.length > 0 ? note : null;

    const result = await withBalanceLock(id, async (tx) => {
      const ledgerId = await applyLedgerEntry(tx, {
        entryType: "legacy_hours_import",
        householdId: id,
        actorId: req.profile.id,
        amountCents,
        reason,
      });
      const newBalance = await getHouseholdBalance(id, tx);
      return { ledgerId, newBalanceCents: newBalance };
    });

    const response: CoachLegacyHoursImportResponse = {
      ledgerId: result.ledgerId,
      amountCents,
      newBalanceCents: result.newBalanceCents,
    };
    res.status(201).json(response);
  }),
);
