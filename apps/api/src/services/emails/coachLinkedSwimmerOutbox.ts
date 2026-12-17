// Transactional outbox writer for the `coach_linked_swimmer` email event
// (ADR 038 Phase 2). Called inside POST /coach/swimmers/:id/link so the
// email is lost or committed with the link — never half-sent.
//
// Household-scoped shape: scope columns (lesson/batch/bulk) stay null,
// household_id carries the identity. Matches balanceFundedOutbox.

import { and, eq, inArray, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import * as schema from "../../db/schema";
import {
  householdMembers,
  lessonEmailOutbox,
} from "../../db/schema";
import type { CoachLinkedSwimmerEmailPayload } from "./coachLinkedSwimmerTypes";

type Tx = PostgresJsDatabase<typeof schema>;

export interface EnqueueCoachLinkedSwimmerInput {
  householdId: string;
  swimmerFirstName: string;
  coachFirstName: string | null;
  householdName: string;
  siteUrl: string;
}

// Insert one `coach_linked_swimmer` row inside the given transaction. The
// recipient list is the household's owner + managers (viewers are
// excluded — they cannot manage swimmers, so the email has no action for
// them). Returns the new row's id, or null when the household has no
// qualifying recipients (edge case: a household with only viewers; the
// link still commits).
export async function enqueueCoachLinkedSwimmerEmail(
  tx: Tx,
  input: EnqueueCoachLinkedSwimmerInput,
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

  const payload: CoachLinkedSwimmerEmailPayload = {
    kind: "coach_linked_swimmer",
    swimmerFirstName: input.swimmerFirstName,
    coachFirstName: input.coachFirstName,
    householdName: input.householdName,
    deepLink: new URL("/dashboard", input.siteUrl).toString(),
  };

  const nextSequence = await nextSequenceForHousehold(tx, input.householdId);
  const rows = await tx
    .insert(lessonEmailOutbox)
    .values({
      event: "coach_linked_swimmer",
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
        eq(lessonEmailOutbox.event, "coach_linked_swimmer"),
        eq(lessonEmailOutbox.householdId, householdId),
      ),
    );
  return (rows[0]?.max ?? 0) + 1;
}
