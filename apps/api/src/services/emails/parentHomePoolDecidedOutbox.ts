// Transactional outbox writer for `parent_home_pool_decided` (ADR 044).
// Called inside the approve/reject tx so the audit row and the email row
// land together or roll back together — same pattern as balance_adjusted.

import { and, eq, inArray, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import * as schema from "../../db/schema";
import { householdMembers, lessonEmailOutbox } from "../../db/schema";
import { getActiveCoachProfile } from "../../lib/coachProfile";
import type { ParentHomePoolDecidedEmailPayload } from "./parentHomePoolDecidedTypes";

type Tx = PostgresJsDatabase<typeof schema>;

export interface EnqueueParentHomePoolDecidedInput {
  householdId: string;
  decision: "approved" | "rejected" | "removed";
  poolName: string;
  reason: string | null;
  siteUrl: string;
}

export async function enqueueParentHomePoolDecidedEmail(
  tx: Tx,
  input: EnqueueParentHomePoolDecidedInput,
): Promise<string | null> {
  const memberRows = await tx
    .select({ profileId: householdMembers.profileId })
    .from(householdMembers)
    .where(
      and(
        eq(householdMembers.householdId, input.householdId),
        inArray(householdMembers.role, ["owner", "manager"]),
      ),
    );
  const recipientProfileIds = memberRows.map((row) => row.profileId);
  if (recipientProfileIds.length === 0) return null;

  const coachFirstName = (await getActiveCoachProfile())?.firstName ?? null;

  const payload: ParentHomePoolDecidedEmailPayload = {
    kind: "parent_home_pool_decided",
    decision: input.decision,
    poolName: input.poolName,
    reason: input.reason,
    deepLink: `${input.siteUrl.replace(/\/$/, "")}/account/pools`,
    coachFirstName,
  };

  const nextSequence = await nextSequenceForHousehold(tx, input.householdId);
  const rows = await tx
    .insert(lessonEmailOutbox)
    .values({
      event: "parent_home_pool_decided",
      householdId: input.householdId,
      sequence: nextSequence,
      recipientProfileIds,
      icsMethod: null,
      icsSequence: null,
      payload,
    })
    .returning({ id: lessonEmailOutbox.id });

  return rows[0]?.id ?? null;
}

async function nextSequenceForHousehold(
  tx: Tx,
  householdId: string,
): Promise<number> {
  const rows = await tx
    .select({ max: sql<number | null>`max(${lessonEmailOutbox.sequence})` })
    .from(lessonEmailOutbox)
    .where(
      and(
        eq(lessonEmailOutbox.event, "parent_home_pool_decided"),
        eq(lessonEmailOutbox.householdId, householdId),
      ),
    );
  return (rows[0]?.max ?? 0) + 1;
}
