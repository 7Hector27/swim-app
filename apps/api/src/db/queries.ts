import { and, eq, inArray, isNull } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { db } from "./client";
import { swimmers } from "./schema";

// Single source of truth for the "active swimmer" filter.
// Every query against the swimmers table must use this to exclude archived rows.
export const isActiveSwimmer: SQL = isNull(swimmers.archivedAt);

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Call while holding the household-balance lock, right before booking a lesson.
// Removing a swimmer takes the same lock, so a swimmer removed since the
// request's first check is caught here.
export async function areSwimmersStillActive(
  tx: DbTransaction,
  swimmerIds: string[],
  householdId: string,
): Promise<boolean> {
  const activeRows = await tx
    .select({ id: swimmers.id })
    .from(swimmers)
    .where(
      and(
        isActiveSwimmer,
        inArray(swimmers.id, swimmerIds),
        eq(swimmers.householdId, householdId),
      ),
    );
  return activeRows.length === new Set(swimmerIds).size;
}

export function activeSwimmersBase(extraWhere?: SQL, tx: typeof db = db) {
  return tx.select().from(swimmers).where(and(isActiveSwimmer, extraWhere));
}
