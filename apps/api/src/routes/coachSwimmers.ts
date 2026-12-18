import { Router } from "express";
import { createHash, randomBytes } from "crypto";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { IdParams } from "@swim-app/shared";
import { db } from "../db/client";
import {
  clubs,
  coachAuditLog,
  coachNotes,
  evaluationDrafts,
  evaluationSessions,
  householdAuditLog,
  householdMembers,
  households,
  leagueRegistrations,
  lessonLocations,
  lessons,
  lessonSwimmers,
  meetSwims,
  meets,
  profiles,
  ratingFaultTags,
  skillRatings,
  standardCuts,
  standardSetAgeGroups,
  standardSetLevels,
  standardSets,
  swimmerClaimLinks,
  swimmers,
  swimmerClubs,
} from "../db/schema";

// Accepts either the top-level `db` or a `tx` from `db.transaction()`.
// Drizzle's tx isn't assignable to the PostgresJsDatabase-with-$client
// surface the top-level db exposes, so the helpers that run both inside
// and outside a transaction take a union of the two concrete types.
type DbOrTx =
  | typeof db
  | Parameters<Parameters<typeof db.transaction>[0]>[0];
import { getEnv } from "../lib/env";
import { enqueueCoachLinkedSwimmerEmail } from "../services/emails/coachLinkedSwimmerOutbox";
import { nowUtc } from "../lib/clock";
import {
  activeRegsWhere,
  fetchLastLessonsForSwimmers,
  loadCoachSwimmerList,
  mapClub,
  swimmerColumns,
} from "../lib/coachSwimmerList";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";
import { isActiveSwimmer } from "../db/queries";
import { z } from "zod";
import {
  IdParamsSchema,
  CoachVisibilityBodySchema,
  CreateCoachNoteBodySchema,
  UpdateCoachNoteBodySchema,
  CreateCoachSwimmerBodySchema,
  CreateMeetSwimBodySchema,
  LinkCoachSwimmerBodySchema,
  MergeCoachSwimmerBodySchema,
  MergePreviewQuerySchema,
  PatchMeetSwimBodySchema,
  PatchCoachSwimmerBodySchema,
  MAX_SWIM_HUNDREDTHS,
  calculateAge,
  todayLA,
  ageGroupForSwimmer,
  agingUpSoon,
  cutsForLevelsSet,
  cutsForQualifyingSet,
  focusEventsForSwimmer,
  type CoachSwimmerDetail,
  type CoachVisibilityBody,
  type Course,
  type CreateCoachNoteBody,
  type UpdateCoachNoteBody,
  type CreateCoachSwimmerBody,
  type CreatedCoachSwimmer,
  type CoachSwimmerDeleteCounts,
  type CutLookup,
  type CutLookupKey,
  type GenerateClaimLinkResponse,
  type ListClaimLinkResponse,
  type LinkCoachSwimmerBody,
  type MergeCoachSwimmerBody,
  type MergeCoachSwimmerConflicts,
  type MergeCoachSwimmerCounts,
  type MergeCoachSwimmerResponse,
  type MergePreviewQuery,
  type MergePreviewResponse,
  type MergeSwimmerSummary,
  type ResolvedSet,
  type Sex,
  type StandardAgeGroup,
  type SwimStroke,
  type TimelineItem,
  type TimesViewCourseBlock,
  type TimesViewEventCard,
  type TimesViewEventSetChip,
  type TimesViewFocusEvent,
  type TimesViewHistoryRow,
  type TimesViewResponse,
  type TimesViewSetSummary,
  type CreateMeetSwimBody,
  type PatchMeetSwimBody,
  type MeetSwimResponse,
  type PersonalBest,
  type MeetSwimsResponse,
  type PatchCoachSwimmerBody,
} from "@swim-app/shared";
import { isValidEvent } from "@swim-app/shared";
import { parseSwimTime, formatSwimTime } from "../lib/swimTime";

const NoteIdParamsSchema = z.object({ id: z.string().uuid(), noteId: z.string().uuid() });
type NoteIdParams = z.infer<typeof NoteIdParamsSchema>;

const SwimIdParamsSchema = z.object({ id: z.string().uuid(), swimId: z.string().uuid() });
type SwimIdParams = z.infer<typeof SwimIdParamsSchema>;

export const coachSwimmersRouter = Router();

function toISO(date: Date): string {
  return date.toISOString();
}

// ── Routes ────────────────────────────────────────────────────────────────────

coachSwimmersRouter.get(
  "/",
  validate({}),
  asyncHandler(async (_req, res) => {
    const result = await loadCoachSwimmerList();
    res.json(result);
  }),
);

// POST /coach/swimmers — create an unlinked swimmer (ADR 038 Phase 2). The
// coach creates a swimmer with no household; coach_created_by points at
// req.profile.id. is_public is always false by DB check. Clubs are not
// accepted here — they can be added after a link / claim.
coachSwimmersRouter.post(
  "/",
  validate({ body: CreateCoachSwimmerBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as CreateCoachSwimmerBody;
    const coachId = req.profile.id;

    const created = await db.transaction(async (tx) => {
      const [swimmer] = await tx
        .insert(swimmers)
        .values({
          firstName: body.firstName,
          lastName: body.lastName,
          birthDate: body.birthDate,
          sex: body.sex,
          isPublic: false,
          householdId: null,
          coachCreatedBy: coachId,
        })
        .returning({
          id: swimmers.id,
          firstName: swimmers.firstName,
          lastName: swimmers.lastName,
          birthDate: swimmers.birthDate,
          sex: swimmers.sex,
          createdAt: swimmers.createdAt,
        });

      // Names are allowed in this coach-scoped payload per ADR 038 §5
      // (coach_swimmer_created, _updated, _archived carry first/last for
      // coach-side debugging). This is distinct from the pino-log PII
      // rule in docs/accounts.md, which forbids names in application
      // logs — the coach_audit_log is a different surface. The hard-
      // delete path strips these rows in the same transaction as the
      // swimmer delete, so a destructive event never leaves personal
      // data behind.
      await tx.insert(coachAuditLog).values({
        coachId,
        actorId: coachId,
        action: "coach_swimmer_created",
        targetSwimmerId: swimmer!.id,
        payload: {
          firstName: body.firstName,
          lastName: body.lastName,
        },
      });

      return swimmer!;
    });

    const response: CreatedCoachSwimmer = {
      id: created.id,
      firstName: created.firstName,
      lastName: created.lastName,
      birthDate: created.birthDate,
      sex: created.sex,
      householdId: null,
      createdAt: toISO(created.createdAt),
    };
    res.status(201).json(response);
  }),
);

// POST /coach/swimmers/:id/link — link an unlinked swimmer into an existing
// household (ADR 038 Phase 2). In one transaction:
//   1. Preflight: swimmer must be unlinked and non-archived; household
//      must exist.
//   2. UPDATE swimmers SET household_id = ?, coach_created_by = NULL.
//   3. Write paired audit rows (coach_audit_log + household_audit_log).
//   4. Enqueue one coach_linked_swimmer outbox email (owner + managers).
coachSwimmersRouter.post(
  "/:id/link",
  validate({ params: IdParamsSchema, body: LinkCoachSwimmerBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;
    const body = req.body as LinkCoachSwimmerBody;
    const coachId = req.profile.id;
    const targetHouseholdId = body.householdId;

    type LinkResult =
      | { kind: "ok" }
      | { kind: "not_found" }
      | { kind: "already_linked" }
      | { kind: "household_not_found" };

    const result: LinkResult = await db.transaction(async (tx) => {
      const swimmerRows = await tx
        .select({
          id: swimmers.id,
          firstName: swimmers.firstName,
          householdId: swimmers.householdId,
          archivedAt: swimmers.archivedAt,
        })
        .from(swimmers)
        .where(eq(swimmers.id, swimmerId))
        .for("update")
        .limit(1);
      const swimmer = swimmerRows[0];
      if (!swimmer || swimmer.archivedAt !== null) return { kind: "not_found" };
      if (swimmer.householdId !== null) return { kind: "already_linked" };

      const householdRows = await tx
        .select({ id: households.id, name: households.name })
        .from(households)
        .where(eq(households.id, targetHouseholdId))
        .limit(1);
      const household = householdRows[0];
      if (!household) return { kind: "household_not_found" };

      await tx
        .update(swimmers)
        .set({ householdId: targetHouseholdId, coachCreatedBy: null })
        .where(eq(swimmers.id, swimmerId));

      // Revoke any live claim link so the partial unique index doesn't
      // retain a stale "live" row for a swimmer that just got linked by
      // a different path. The /claim/:token preview + accept endpoints
      // reject revoked rows, so without this a parent who held the old
      // URL would see a stale pending preview and hit a runtime 409
      // instead of a clean "revoked" state.
      await tx
        .update(swimmerClaimLinks)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(swimmerClaimLinks.swimmerId, swimmerId),
            isNull(swimmerClaimLinks.revokedAt),
            isNull(swimmerClaimLinks.acceptedAt),
          ),
        );

      await tx.insert(coachAuditLog).values({
        coachId,
        actorId: coachId,
        action: "coach_swimmer_linked",
        targetSwimmerId: swimmerId,
        payload: { swimmerId, householdId: targetHouseholdId },
      });
      await tx.insert(householdAuditLog).values({
        householdId: targetHouseholdId,
        actorId: coachId,
        action: "swimmer_added_by_coach_link",
        targetSwimmerId: swimmerId,
      });

      // First-name-only email snapshot. Coach first-name comes from the
      // signed-in coach's profile (first whitespace token).
      const coachProfileRows = await tx
        .select({ fullName: profiles.fullName })
        .from(profiles)
        .where(eq(profiles.id, coachId))
        .limit(1);
      const coachFullName = coachProfileRows[0]?.fullName ?? null;
      const coachFirstName = coachFullName
        ? (coachFullName.trim().split(/\s+/)[0] ?? null)
        : null;

      await enqueueCoachLinkedSwimmerEmail(tx, {
        householdId: targetHouseholdId,
        swimmerFirstName: swimmer.firstName,
        coachFirstName,
        householdName: household.name,
        siteUrl: getEnv().siteUrl,
      });

      return { kind: "ok" };
    });

    if (result.kind === "not_found") {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (result.kind === "already_linked") {
      res.status(409).json({ error: "already_linked" });
      return;
    }
    if (result.kind === "household_not_found") {
      res.status(422).json({ error: "household_not_found" });
      return;
    }
    res.status(204).end();
  }),
);

// DELETE /coach/swimmers/:id — permanently delete an unlinked swimmer
// (ADR 038 §4.4). Linked swimmers are rejected with 422. Everything the
// swimmer owns (ratings, sessions, notes, meets, leagues, clubs, drafts,
// claim links) is removed in a single transaction. Enables the
// `swim_app.allow_coach_swimmer_rewrite` session variable at the top of
// the transaction for futureproofing (today's append-only triggers are
// UPDATE-only, so DELETE already succeeds; a later BEFORE DELETE trigger
// would otherwise break this handler silently). Audit payload is ids +
// counts only — the row outlives the swimmer and must not leak names.
coachSwimmersRouter.delete(
  "/:id",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;
    const coachId = req.profile.id;

    type DeleteResult =
      | { kind: "ok"; counts: CoachSwimmerDeleteCounts }
      | { kind: "not_found" }
      | { kind: "linked" };

    const result: DeleteResult = await db.transaction(async (tx) => {
      // Enabling the bypass is a no-op today for DELETE but keeps the
      // handler working if a future migration adds a BEFORE DELETE
      // trigger. Mirrors the merge path's future-facing guard.
      await tx.execute(sql`SET LOCAL swim_app.allow_coach_swimmer_rewrite = 'on'`);

      const swimmerRows = await tx
        .select({
          id: swimmers.id,
          householdId: swimmers.householdId,
        })
        .from(swimmers)
        .where(eq(swimmers.id, swimmerId))
        .for("update")
        .limit(1);
      const swimmer = swimmerRows[0];
      if (!swimmer) return { kind: "not_found" };
      if (swimmer.householdId !== null) return { kind: "linked" };

      // Defensive: unlinked swimmers can't be booked (coachLessons.ts
      // enforces household_id presence); confirm there is no lesson
      // join before we delete.
      const [lessonLinkCount] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(lessonSwimmers)
        .where(eq(lessonSwimmers.swimmerId, swimmerId));
      if ((lessonLinkCount?.n ?? 0) > 0) {
        throw new Error(
          `Invariant violated: unlinked swimmer ${swimmerId} has lesson_swimmers rows`,
        );
      }

      const sessionRows = await tx
        .select({ id: evaluationSessions.id })
        .from(evaluationSessions)
        .where(eq(evaluationSessions.swimmerId, swimmerId));
      const sessionIds = sessionRows.map((row) => row.id);
      const ratingRows = await tx
        .select({ id: skillRatings.id })
        .from(skillRatings)
        .where(eq(skillRatings.swimmerId, swimmerId));
      const ratingIds = ratingRows.map((row) => row.id);
      const [notesCountRow] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(coachNotes)
        .where(eq(coachNotes.swimmerId, swimmerId));
      const [meetsCountRow] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(meetSwims)
        .where(eq(meetSwims.swimmerId, swimmerId));
      const [leaguesCountRow] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(leagueRegistrations)
        .where(eq(leagueRegistrations.swimmerId, swimmerId));
      const [clubsCountRow] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(swimmerClubs)
        .where(eq(swimmerClubs.swimmerId, swimmerId));
      const [draftsCountRow] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(evaluationDrafts)
        .where(eq(evaluationDrafts.swimmerId, swimmerId));
      const [claimLinksCountRow] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(swimmerClaimLinks)
        .where(eq(swimmerClaimLinks.swimmerId, swimmerId));

      const counts: CoachSwimmerDeleteCounts = {
        evaluationSessions: sessionIds.length,
        skillRatings: ratingIds.length,
        coachNotes: notesCountRow?.n ?? 0,
        meetSwims: meetsCountRow?.n ?? 0,
        leagueRegistrations: leaguesCountRow?.n ?? 0,
        swimmerClubs: clubsCountRow?.n ?? 0,
        evaluationDrafts: draftsCountRow?.n ?? 0,
        swimmerClaimLinks: claimLinksCountRow?.n ?? 0,
      };

      // Children first, in FK-safe order. Mirrors
      // hardDeleteHouseholdSwimmerData's sequence, scoped to one swimmer.
      if (ratingIds.length > 0) {
        await tx.delete(ratingFaultTags).where(inArray(ratingFaultTags.ratingId, ratingIds));
        await tx.delete(skillRatings).where(inArray(skillRatings.id, ratingIds));
      }
      await tx.delete(coachNotes).where(eq(coachNotes.swimmerId, swimmerId));
      await tx.delete(evaluationDrafts).where(eq(evaluationDrafts.swimmerId, swimmerId));
      if (sessionIds.length > 0) {
        await tx.delete(evaluationSessions).where(inArray(evaluationSessions.id, sessionIds));
      }
      await tx.delete(meetSwims).where(eq(meetSwims.swimmerId, swimmerId));
      await tx.delete(swimmerClubs).where(eq(swimmerClubs.swimmerId, swimmerId));
      await tx.delete(leagueRegistrations).where(eq(leagueRegistrations.swimmerId, swimmerId));
      await tx.delete(swimmerClaimLinks).where(eq(swimmerClaimLinks.swimmerId, swimmerId));
      // Historical audit rows for this swimmer (coach_swimmer_created, _updated,
      // _archived, _claim_link_*) reference swimmers.id via ON DELETE RESTRICT.
      // Delete them so the swimmer delete can proceed. The terminal
      // coach_swimmer_hard_deleted row written below carries the id + counts
      // in its payload and does NOT populate target_swimmer_id, so it
      // survives the swimmer row — matching the ADR 034 posture for
      // destructive-event audit rows.
      await tx.delete(coachAuditLog).where(eq(coachAuditLog.targetSwimmerId, swimmerId));
      await tx.delete(swimmers).where(eq(swimmers.id, swimmerId));

      // Ids + counts only. No names, no birth date — the row survives
      // the swimmer, so leaking personal data here defeats the deletion.
      await tx.insert(coachAuditLog).values({
        coachId,
        actorId: coachId,
        action: "coach_swimmer_hard_deleted",
        // targetSwimmerId cannot be set — the swimmer row is gone and
        // the FK is ON DELETE RESTRICT; the payload carries the id.
        payload: { swimmerId, counts },
      });

      return { kind: "ok", counts };
    });

    if (result.kind === "not_found") {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (result.kind === "linked") {
      res.status(422).json({ error: "swimmer_linked" });
      return;
    }
    res.status(204).end();
  }),
);

// ── Claim links (ADR 038 Phase 3) ────────────────────────────────────────────

const ClaimLinkIdParamsSchema = z.object({
  id: z.string().uuid(),
  linkId: z.string().uuid(),
});
type ClaimLinkIdParams = z.infer<typeof ClaimLinkIdParamsSchema>;

// GET /coach/swimmers/:id/claim-link — return the current live claim link for
// the swimmer, if any. The raw token is never returned here; this endpoint
// only drives the "existing live link" card on the detail page.
coachSwimmersRouter.get(
  "/:id/claim-link",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;
    const now = new Date();

    const rows = await db
      .select({
        id: swimmerClaimLinks.id,
        expiresAt: swimmerClaimLinks.expiresAt,
        createdAt: swimmerClaimLinks.createdAt,
      })
      .from(swimmerClaimLinks)
      .where(
        and(
          eq(swimmerClaimLinks.swimmerId, swimmerId),
          isNull(swimmerClaimLinks.revokedAt),
          isNull(swimmerClaimLinks.acceptedAt),
          gt(swimmerClaimLinks.expiresAt, now),
        ),
      )
      .limit(1);

    const row = rows[0];
    const body: ListClaimLinkResponse = {
      link: row
        ? {
            id: row.id,
            expiresAt: row.expiresAt.toISOString(),
            createdAt: row.createdAt.toISOString(),
          }
        : null,
    };
    res.json(body);
  }),
);

// POST /coach/swimmers/:id/claim-link — mint a fresh claim link.
//
// One live link per swimmer by construction (partial unique index on
// swimmer_claim_links). This handler revokes any existing live link for the
// swimmer in the same transaction as the insert so regenerating always
// invalidates the previous URL — matches the household invites pattern.
// The raw token appears in the response URL exactly once; only the SHA-256
// hash is stored. 404 for unknown swimmer, 422 for linked swimmer (claim
// links only exist for unlinked swimmers).
coachSwimmersRouter.post(
  "/:id/claim-link",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;
    const coachId = req.profile.id;
    const now = new Date();

    const raw = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(raw).digest("hex");

    type Result =
      | { kind: "ok"; id: string; expiresAt: Date; createdAt: Date }
      | { kind: "not_found" }
      | { kind: "swimmer_linked" };

    const result: Result = await db.transaction(async (tx) => {
      const swimmerRows = await tx
        .select({ id: swimmers.id, householdId: swimmers.householdId, archivedAt: swimmers.archivedAt })
        .from(swimmers)
        .where(eq(swimmers.id, swimmerId))
        .for("update")
        .limit(1);
      const swimmer = swimmerRows[0];
      if (!swimmer || swimmer.archivedAt !== null) return { kind: "not_found" };
      if (swimmer.householdId !== null) return { kind: "swimmer_linked" };

      // Revoke any existing live link so the partial unique index stays
      // clear before we insert the new one.
      await tx
        .update(swimmerClaimLinks)
        .set({ revokedAt: now })
        .where(
          and(
            eq(swimmerClaimLinks.swimmerId, swimmerId),
            isNull(swimmerClaimLinks.revokedAt),
            isNull(swimmerClaimLinks.acceptedAt),
          ),
        );

      const inserted = await tx
        .insert(swimmerClaimLinks)
        .values({ swimmerId, tokenHash, createdBy: coachId })
        .returning({
          id: swimmerClaimLinks.id,
          expiresAt: swimmerClaimLinks.expiresAt,
          createdAt: swimmerClaimLinks.createdAt,
        });
      const row = inserted[0]!;

      await tx.insert(coachAuditLog).values({
        coachId,
        actorId: coachId,
        action: "coach_swimmer_claim_link_created",
        targetSwimmerId: swimmerId,
        payload: { swimmerId, claimLinkId: row.id },
      });

      return { kind: "ok", id: row.id, expiresAt: row.expiresAt, createdAt: row.createdAt };
    });

    if (result.kind === "not_found") {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (result.kind === "swimmer_linked") {
      res.status(422).json({ error: "swimmer_linked" });
      return;
    }

    const body: GenerateClaimLinkResponse = {
      id: result.id,
      url: `${getEnv().siteUrl}/claim/${raw}`,
      expiresAt: result.expiresAt.toISOString(),
      createdAt: result.createdAt.toISOString(),
    };
    res.status(201).json(body);
  }),
);

// DELETE /coach/swimmers/:id/claim-link/:linkId — revoke a live link.
coachSwimmersRouter.delete(
  "/:id/claim-link/:linkId",
  validate({ params: ClaimLinkIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId, linkId } = req.params as unknown as ClaimLinkIdParams;
    const coachId = req.profile.id;
    const now = new Date();

    type Result = { kind: "ok" } | { kind: "not_found" };

    const result: Result = await db.transaction(async (tx) => {
      const updated = await tx
        .update(swimmerClaimLinks)
        .set({ revokedAt: now })
        .where(
          and(
            eq(swimmerClaimLinks.id, linkId),
            eq(swimmerClaimLinks.swimmerId, swimmerId),
            isNull(swimmerClaimLinks.revokedAt),
            isNull(swimmerClaimLinks.acceptedAt),
          ),
        )
        .returning({ id: swimmerClaimLinks.id });
      if (!updated[0]) return { kind: "not_found" };

      await tx.insert(coachAuditLog).values({
        coachId,
        actorId: coachId,
        action: "coach_swimmer_claim_link_revoked",
        targetSwimmerId: swimmerId,
        payload: { swimmerId, claimLinkId: linkId },
      });
      return { kind: "ok" };
    });

    if (result.kind === "not_found") {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.status(204).end();
  }),
);

// ── Merge (ADR 038 Phase 4) ──────────────────────────────────────────────────

// Reusable helper: fetch two swimmers with the fields the review screen
// renders. Returns null entries when a row doesn't exist so the handlers
// can surface precise 422 codes. Birth date is the full date — this
// payload is coach-only (requireCoach) and surfacing the full date on
// the review is what lets Jason confirm the two profiles are the same
// kid (ADR 038 §4.1 step 2).
async function loadMergeSwimmerSummary(
  tx: DbOrTx,
  swimmerId: string,
): Promise<
  | {
      id: string;
      firstName: string;
      lastName: string;
      birthDate: string;
      sex: "female" | "male";
      householdId: string | null;
      archivedAt: Date | null;
      clubNames: string[];
      currentLeagues: Array<"club" | "summer_league">;
    }
  | null
> {
  const rows = await tx
    .select({
      id: swimmers.id,
      firstName: swimmers.firstName,
      lastName: swimmers.lastName,
      birthDate: swimmers.birthDate,
      sex: swimmers.sex,
      householdId: swimmers.householdId,
      archivedAt: swimmers.archivedAt,
    })
    .from(swimmers)
    .where(eq(swimmers.id, swimmerId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;

  const [clubRows, regRows] = await Promise.all([
    tx
      .select({
        clubName: clubs.name,
        otherClubName: swimmerClubs.otherClubName,
      })
      .from(swimmerClubs)
      .leftJoin(clubs, eq(swimmerClubs.clubId, clubs.id))
      .where(eq(swimmerClubs.swimmerId, swimmerId)),
    tx
      .select({ league: leagueRegistrations.league })
      .from(leagueRegistrations)
      .where(activeRegsWhere([swimmerId])),
  ]);

  return {
    ...row,
    clubNames: clubRows
      .map((row) => row.otherClubName ?? row.clubName ?? null)
      .filter((name): name is string => name !== null),
    currentLeagues: regRows.map((row) => row.league),
  };
}

// Compute the counts + conflicts both the preview and the response row
// surface. Runs read-only against the same tx (so the POST handler sees
// the row-locked state after FOR UPDATE).
async function computeMergeCountsAndConflicts(
  tx: DbOrTx,
  sourceId: string,
  destinationId: string,
): Promise<{ counts: MergeCoachSwimmerCounts; conflicts: MergeCoachSwimmerConflicts }> {
  const [
    sessionRow,
    ratingRow,
    noteRow,
    meetRow,
    clubsRow,
    draftsRow,
    leaguesRow,
    destClubRows,
    destLeagueRows,
    destDraftRows,
    sourceClubRows,
    sourceLeagueRows,
    sourceDraftRows,
  ] = await Promise.all([
    tx.select({ n: sql<number>`count(*)::int` }).from(evaluationSessions).where(eq(evaluationSessions.swimmerId, sourceId)),
    tx.select({ n: sql<number>`count(*)::int` }).from(skillRatings).where(eq(skillRatings.swimmerId, sourceId)),
    tx.select({ n: sql<number>`count(*)::int` }).from(coachNotes).where(eq(coachNotes.swimmerId, sourceId)),
    tx.select({ n: sql<number>`count(*)::int` }).from(meetSwims).where(eq(meetSwims.swimmerId, sourceId)),
    tx.select({ n: sql<number>`count(*)::int` }).from(swimmerClubs).where(eq(swimmerClubs.swimmerId, sourceId)),
    tx.select({ n: sql<number>`count(*)::int` }).from(evaluationDrafts).where(eq(evaluationDrafts.swimmerId, sourceId)),
    tx.select({ n: sql<number>`count(*)::int` }).from(leagueRegistrations).where(eq(leagueRegistrations.swimmerId, sourceId)),
    tx.select({ clubId: swimmerClubs.clubId }).from(swimmerClubs).where(and(eq(swimmerClubs.swimmerId, destinationId), isNotNull(swimmerClubs.clubId))),
    tx.select({ league: leagueRegistrations.league, seasonStartYear: leagueRegistrations.seasonStartYear }).from(leagueRegistrations).where(eq(leagueRegistrations.swimmerId, destinationId)),
    tx.select({ coachId: evaluationDrafts.coachId, screenSlug: evaluationDrafts.screenSlug }).from(evaluationDrafts).where(eq(evaluationDrafts.swimmerId, destinationId)),
    tx.select({ clubId: swimmerClubs.clubId }).from(swimmerClubs).where(and(eq(swimmerClubs.swimmerId, sourceId), isNotNull(swimmerClubs.clubId))),
    tx.select({ league: leagueRegistrations.league, seasonStartYear: leagueRegistrations.seasonStartYear }).from(leagueRegistrations).where(eq(leagueRegistrations.swimmerId, sourceId)),
    tx.select({ coachId: evaluationDrafts.coachId, screenSlug: evaluationDrafts.screenSlug }).from(evaluationDrafts).where(eq(evaluationDrafts.swimmerId, sourceId)),
  ]);

  const destClubIds = new Set(destClubRows.map((row) => row.clubId!).filter(Boolean));
  const destLeagueKeys = new Set(destLeagueRows.map((row) => `${row.league}|${row.seasonStartYear}`));
  const destDraftKeys = new Set(destDraftRows.map((row) => `${row.coachId}|${row.screenSlug}`));

  const skippedClubs = sourceClubRows.filter((row) => row.clubId !== null && destClubIds.has(row.clubId)).length;
  const skippedLeagueRegs = sourceLeagueRows.filter((row) => destLeagueKeys.has(`${row.league}|${row.seasonStartYear}`)).length;
  const skippedDrafts = sourceDraftRows.filter((row) => destDraftKeys.has(`${row.coachId}|${row.screenSlug}`)).length;

  const counts: MergeCoachSwimmerCounts = {
    evaluationSessions: sessionRow[0]?.n ?? 0,
    skillRatings: ratingRow[0]?.n ?? 0,
    coachNotes: noteRow[0]?.n ?? 0,
    meetSwims: meetRow[0]?.n ?? 0,
    leagueRegistrations: leaguesRow[0]?.n ?? 0,
    swimmerClubs: clubsRow[0]?.n ?? 0,
    evaluationDrafts: draftsRow[0]?.n ?? 0,
  };
  const conflicts: MergeCoachSwimmerConflicts = {
    skippedClubs,
    skippedLeagueRegs,
    skippedDrafts,
  };
  return { counts, conflicts };
}

// GET /coach/swimmers/:sourceId/merge/preview?destinationId=...
// Read-only preview powering the side-by-side review screen (§4.1 step 2).
// 404 if either swimmer is missing; 422 with a specific code if the source
// is linked or archived, or if the destination is unlinked or archived.
coachSwimmersRouter.get(
  "/:id/merge/preview",
  validate({ params: IdParamsSchema, query: MergePreviewQuerySchema }),
  asyncHandler(async (req, res) => {
    const { id: sourceId } = req.params as unknown as IdParams;
    const { destinationId } = req.query as unknown as MergePreviewQuery;

    if (sourceId === destinationId) {
      res.status(422).json({ error: "same_swimmer" });
      return;
    }

    const source = await loadMergeSwimmerSummary(db, sourceId);
    if (!source) {
      res.status(404).json({ error: "source_not_found" });
      return;
    }
    const destination = await loadMergeSwimmerSummary(db, destinationId);
    if (!destination) {
      res.status(404).json({ error: "destination_not_found" });
      return;
    }

    if (source.householdId !== null) {
      res.status(422).json({ error: "source_not_unlinked" });
      return;
    }
    if (source.archivedAt !== null) {
      res.status(422).json({ error: "source_archived" });
      return;
    }
    if (destination.householdId === null) {
      res.status(422).json({ error: "destination_not_linked" });
      return;
    }
    if (destination.archivedAt !== null) {
      res.status(422).json({ error: "destination_archived" });
      return;
    }

    // Household + member names for the destination panel. Both are
    // coach-visible already (used by the roster + detail payloads).
    const [householdRows, memberRows] = await Promise.all([
      db
        .select({ name: households.name })
        .from(households)
        .where(eq(households.id, destination.householdId))
        .limit(1),
      db
        .select({ fullName: profiles.fullName })
        .from(householdMembers)
        .innerJoin(profiles, eq(profiles.id, householdMembers.profileId))
        .where(eq(householdMembers.householdId, destination.householdId)),
    ]);
    const householdName = householdRows[0]?.name ?? "";
    const memberNames = memberRows
      .map((row) => row.fullName)
      .filter((name): name is string => name !== null);

    const { counts, conflicts } = await computeMergeCountsAndConflicts(
      db,
      sourceId,
      destinationId,
    );

    const toSummary = (
      row: NonNullable<Awaited<ReturnType<typeof loadMergeSwimmerSummary>>>,
    ): MergeSwimmerSummary => ({
      id: row.id,
      firstName: row.firstName,
      lastName: row.lastName,
      birthDate: row.birthDate,
      sex: row.sex,
      clubNames: row.clubNames,
      currentLeagues: row.currentLeagues,
    });

    const body: MergePreviewResponse = {
      source: toSummary(source),
      destination: { ...toSummary(destination), householdName, memberNames },
      counts,
      conflicts,
    };
    res.json(body);
  }),
);

// POST /coach/swimmers/:sourceId/merge — move the source's history into
// the destination and delete the source. Runs under
// SET LOCAL swim_app.allow_coach_swimmer_rewrite = 'on' (one of the two
// callers permitted by CLAUDE.md). The handler also preflight-checks the
// source is unlinked, which the append-only trigger also enforces at the
// DB level — belt and braces (§1.6).
coachSwimmersRouter.post(
  "/:id/merge",
  validate({ params: IdParamsSchema, body: MergeCoachSwimmerBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: sourceId } = req.params as unknown as IdParams;
    const body = req.body as MergeCoachSwimmerBody;
    const destinationId = body.destinationId;
    const coachId = req.profile.id;

    if (sourceId === destinationId) {
      res.status(422).json({ error: "same_swimmer" });
      return;
    }

    type MergeResult =
      | {
          kind: "ok";
          householdId: string;
          counts: MergeCoachSwimmerCounts;
          conflicts: MergeCoachSwimmerConflicts;
        }
      | { kind: "source_not_found" }
      | { kind: "destination_not_found" }
      | { kind: "source_not_unlinked" }
      | { kind: "source_archived" }
      | { kind: "destination_not_linked" }
      | { kind: "destination_archived" }
      | { kind: "lesson_links" };

    const result: MergeResult = await db.transaction(async (tx) => {
      // First statement in the transaction — relax the append-only
      // triggers for the duration of this one transaction. SET LOCAL
      // resets on commit/rollback (§1.6).
      await tx.execute(sql`SET LOCAL swim_app.allow_coach_swimmer_rewrite = 'on'`);

      // FOR UPDATE on both rows so a concurrent merge of the same source
      // is serialized against this one. Consistent id order (lower id
      // first) to avoid deadlocks against the reverse direction.
      const orderedIds = [sourceId, destinationId].sort();
      const lockRows = await tx
        .select({
          id: swimmers.id,
          householdId: swimmers.householdId,
          archivedAt: swimmers.archivedAt,
        })
        .from(swimmers)
        .where(inArray(swimmers.id, orderedIds))
        .for("update");
      const sourceRow = lockRows.find((row) => row.id === sourceId);
      const destinationRow = lockRows.find((row) => row.id === destinationId);

      if (!sourceRow) return { kind: "source_not_found" };
      if (!destinationRow) return { kind: "destination_not_found" };

      if (sourceRow.householdId !== null) return { kind: "source_not_unlinked" };
      if (sourceRow.archivedAt !== null) return { kind: "source_archived" };
      if (destinationRow.householdId === null) return { kind: "destination_not_linked" };
      if (destinationRow.archivedAt !== null) return { kind: "destination_archived" };

      // Defensive: unlinked swimmers can't be booked (coachLessons.ts
      // enforces household_id presence). Confirm no lesson_swimmers rows
      // exist on the source so the swimmer row can be deleted after the
      // moves land.
      const [lessonLinkCount] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(lessonSwimmers)
        .where(eq(lessonSwimmers.swimmerId, sourceId));
      if ((lessonLinkCount?.n ?? 0) > 0) return { kind: "lesson_links" };

      // Preflight the counts and conflicts under lock so the audit
      // payload matches what actually moved, and a stale client-side
      // preview can't lie to us.
      const { counts, conflicts } = await computeMergeCountsAndConflicts(
        tx,
        sourceId,
        destinationId,
      );

      // Drop the source-side dupes before the move so the unique
      // indexes on (swimmer, club), (swimmer, league, season), and
      // (coach, swimmer, screen) don't fire on the UPDATE.
      if (conflicts.skippedClubs > 0) {
        const destClubRows = await tx
          .select({ clubId: swimmerClubs.clubId })
          .from(swimmerClubs)
          .where(
            and(
              eq(swimmerClubs.swimmerId, destinationId),
              isNotNull(swimmerClubs.clubId),
            ),
          );
        const destClubIds = destClubRows
          .map((row) => row.clubId)
          .filter((id): id is string => id !== null);
        if (destClubIds.length > 0) {
          await tx
            .delete(swimmerClubs)
            .where(
              and(
                eq(swimmerClubs.swimmerId, sourceId),
                inArray(swimmerClubs.clubId, destClubIds),
              ),
            );
        }
      }
      if (conflicts.skippedLeagueRegs > 0) {
        const destLeagueRows = await tx
          .select({
            league: leagueRegistrations.league,
            seasonStartYear: leagueRegistrations.seasonStartYear,
          })
          .from(leagueRegistrations)
          .where(eq(leagueRegistrations.swimmerId, destinationId));
        // Postgres has no efficient tuple-in-set query here; fall back
        // to deleting each conflicting source row individually. Rare and
        // small so N round-trips is fine.
        for (const dest of destLeagueRows) {
          await tx
            .delete(leagueRegistrations)
            .where(
              and(
                eq(leagueRegistrations.swimmerId, sourceId),
                eq(leagueRegistrations.league, dest.league),
                eq(leagueRegistrations.seasonStartYear, dest.seasonStartYear),
              ),
            );
        }
      }
      if (conflicts.skippedDrafts > 0) {
        const destDraftRows = await tx
          .select({
            coachId: evaluationDrafts.coachId,
            screenSlug: evaluationDrafts.screenSlug,
          })
          .from(evaluationDrafts)
          .where(eq(evaluationDrafts.swimmerId, destinationId));
        for (const dest of destDraftRows) {
          await tx
            .delete(evaluationDrafts)
            .where(
              and(
                eq(evaluationDrafts.swimmerId, sourceId),
                eq(evaluationDrafts.coachId, dest.coachId),
                eq(evaluationDrafts.screenSlug, dest.screenSlug),
              ),
            );
        }
      }

      // Move the remaining rows. Single UPDATE per table.
      await tx
        .update(evaluationSessions)
        .set({ swimmerId: destinationId })
        .where(eq(evaluationSessions.swimmerId, sourceId));
      await tx
        .update(skillRatings)
        .set({ swimmerId: destinationId })
        .where(eq(skillRatings.swimmerId, sourceId));
      await tx
        .update(coachNotes)
        .set({ swimmerId: destinationId })
        .where(eq(coachNotes.swimmerId, sourceId));
      await tx
        .update(meetSwims)
        .set({ swimmerId: destinationId })
        .where(eq(meetSwims.swimmerId, sourceId));
      await tx
        .update(leagueRegistrations)
        .set({ swimmerId: destinationId })
        .where(eq(leagueRegistrations.swimmerId, sourceId));
      await tx
        .update(swimmerClubs)
        .set({ swimmerId: destinationId })
        .where(eq(swimmerClubs.swimmerId, sourceId));
      await tx
        .update(evaluationDrafts)
        .set({ swimmerId: destinationId })
        .where(eq(evaluationDrafts.swimmerId, sourceId));

      // Clean up any claim links on the source (defensive — Phase 3
      // ensures only unlinked swimmers get links, which the source is).
      // Historical swimmer-scoped audit rows reference swimmers.id via
      // ON DELETE RESTRICT; clear them so the swimmer DELETE lands. The
      // terminal coach_swimmer_merged audit written below carries the
      // id in its payload and is NOT targeted at swimmers.id.
      await tx
        .delete(swimmerClaimLinks)
        .where(eq(swimmerClaimLinks.swimmerId, sourceId));
      await tx
        .delete(coachAuditLog)
        .where(eq(coachAuditLog.targetSwimmerId, sourceId));
      await tx.delete(swimmers).where(eq(swimmers.id, sourceId));

      // Paired audit rows (§1.5): coach-scoped summary + a household row
      // for the destination's audit view. targetSwimmerId is not set on
      // the coach row — the source swimmer is gone and its FK would
      // reject it anyway; the payload carries the id.
      await tx.insert(coachAuditLog).values({
        coachId,
        actorId: coachId,
        action: "coach_swimmer_merged",
        payload: {
          sourceId,
          destinationId,
          counts,
          conflicts,
        },
      });
      await tx.insert(householdAuditLog).values({
        householdId: destinationRow.householdId,
        actorId: coachId,
        action: "swimmer_merged_in_by_coach",
        targetSwimmerId: destinationId,
      });

      return {
        kind: "ok",
        householdId: destinationRow.householdId,
        counts,
        conflicts,
      };
    });

    if (result.kind === "source_not_found" || result.kind === "destination_not_found") {
      res.status(404).json({ error: result.kind });
      return;
    }
    if (result.kind === "lesson_links") {
      // Invariant violation — unlinked swimmers can't be booked. Surface
      // as a 500 so it does not look like an expected 422 code.
      throw new Error(
        `Invariant violated: unlinked swimmer ${sourceId} has lesson_swimmers rows`,
      );
    }
    if (result.kind !== "ok") {
      res.status(422).json({ error: result.kind });
      return;
    }

    const response: MergeCoachSwimmerResponse = {
      destinationId,
      householdId: result.householdId,
      counts: result.counts,
      conflicts: result.conflicts,
    };
    res.json(response);
  }),
);

// GET /coach/swimmer-bests — bulk personal bests for every active swimmer,
// shaped for the meet-detail entry form. Practice swims are excluded.
coachSwimmersRouter.get(
  "/bests/all",
  validate({}),
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select({
        swimmerId: meetSwims.swimmerId,
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: sql<number>`min(${meetSwims.timeHundredths})`.mapWith(Number),
        // The swimId of the fastest swim is picked separately below.
      })
      .from(meetSwims)
      .innerJoin(swimmers, eq(swimmers.id, meetSwims.swimmerId))
      .where(
        and(
          isActiveSwimmer,
          eq(meetSwims.swimType, "meet"),
          eq(meetSwims.isDq, false),
          isNotNull(meetSwims.timeHundredths),
        ),
      )
      .groupBy(meetSwims.swimmerId, meetSwims.eventDistance, meetSwims.eventStroke, meetSwims.course);

    // Resolve swimId for each (swimmer, event, course, bestTime). One extra
    // query; deliberate keep-it-simple — the meet-detail page refetches on
    // revalidate so a small extra read is fine.
    const idRows = rows.length === 0 ? [] : await db
      .select({
        id: meetSwims.id,
        swimmerId: meetSwims.swimmerId,
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: meetSwims.timeHundredths,
      })
      .from(meetSwims)
      .where(
        and(
          eq(meetSwims.swimType, "meet"),
          eq(meetSwims.isDq, false),
          isNotNull(meetSwims.timeHundredths),
        ),
      );

    const idByKey = new Map<string, string>();
    for (const row of idRows) {
      const key = `${row.swimmerId}|${row.eventDistance}|${row.eventStroke}|${row.course}|${row.timeHundredths}`;
      if (!idByKey.has(key)) idByKey.set(key, row.id);
    }

    const byId = new Map<string, Array<{
      eventDistance: number;
      eventStroke: "free" | "back" | "breast" | "fly" | "im";
      course: "scy" | "scm" | "lcm";
      timeHundredths: number;
      timeString: string;
      swimId: string;
    }>>();

    for (const row of rows) {
      const key = `${row.swimmerId}|${row.eventDistance}|${row.eventStroke}|${row.course}|${row.timeHundredths}`;
      const swimId = idByKey.get(key);
      if (!swimId) continue;
      const bucket = byId.get(row.swimmerId) ?? [];
      bucket.push({
        eventDistance: row.eventDistance,
        eventStroke: row.eventStroke,
        course: row.course,
        timeHundredths: row.timeHundredths,
        timeString: formatSwimTime(row.timeHundredths),
        swimId,
      });
      byId.set(row.swimmerId, bucket);
    }

    const response = {
      rows: Array.from(byId.entries()).map(([swimmerId, personalBests]) => ({
        swimmerId,
        personalBests,
      })),
    };
    res.json(response);
  }),
);

coachSwimmersRouter.get(
  "/:id",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;

    const swimmerRows = await db
      .select(swimmerColumns)
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    const swimmer = swimmerRows[0];
    if (!swimmer) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const now = nowUtc();

    // ADR 038: unlinked swimmers have no household, so the household-scoped
    // lookups (members, home pool, household name) skip entirely and return
    // empty results. The detail payload surfaces null householdId /
    // householdName and an empty members array for those rows.
    const swimmerHouseholdId = swimmer.householdId;

    const [
      clubRows,
      regRows,
      memberRows,
      homePoolRows,
      householdRows,
      lastLessonBySwimmer,
      lastEvaluationRows,
      nextLessonRows,
    ] = await Promise.all([
      db
        .select({
          id: swimmerClubs.id,
          swimmerId: swimmerClubs.swimmerId,
          clubId: swimmerClubs.clubId,
          clubName: clubs.name,
          otherClubName: swimmerClubs.otherClubName,
          createdAt: swimmerClubs.createdAt,
          updatedAt: swimmerClubs.updatedAt,
        })
        .from(swimmerClubs)
        .leftJoin(clubs, eq(swimmerClubs.clubId, clubs.id))
        .where(eq(swimmerClubs.swimmerId, swimmerId)),
      db
        .select({ swimmerId: leagueRegistrations.swimmerId, league: leagueRegistrations.league })
        .from(leagueRegistrations)
        .where(activeRegsWhere([swimmerId])),
      swimmerHouseholdId === null
        ? Promise.resolve([] as { fullName: string | null; phone: string | null }[])
        : db
            .select({ fullName: profiles.fullName, phone: profiles.phone })
            .from(householdMembers)
            .innerJoin(profiles, eq(profiles.id, householdMembers.profileId))
            .where(eq(householdMembers.householdId, swimmerHouseholdId)),
      swimmerHouseholdId === null
        ? Promise.resolve([] as { address: string; city: string; state: string; zip: string }[])
        : db
            .select({
              address: lessonLocations.address,
              city: lessonLocations.city,
              state: lessonLocations.state,
              zip: lessonLocations.zip,
            })
            .from(lessonLocations)
            .where(
              and(
                eq(lessonLocations.householdId, swimmerHouseholdId),
                eq(lessonLocations.isActive, true),
              ),
            )
            .limit(1),
      swimmerHouseholdId === null
        ? Promise.resolve([] as { name: string }[])
        : db
            .select({ name: households.name })
            .from(households)
            .where(eq(households.id, swimmerHouseholdId))
            .limit(1),
      fetchLastLessonsForSwimmers([swimmerId], now),
      // Most recent saved evaluation. Drafts live in evaluation_drafts, so
      // every row here is already a finalized session — no status filter.
      db
        .select({ sessionDate: evaluationSessions.sessionDate })
        .from(evaluationSessions)
        .where(eq(evaluationSessions.swimmerId, swimmerId))
        .orderBy(desc(evaluationSessions.sessionDate))
        .limit(1),
      // Next upcoming lesson: starts_at in the future and status is
      // pending or approved (declined/canceled/expired/no_show/completed
      // all out). LEFT JOIN on lesson_locations so a (theoretical) null
      // location_id degrades to a null pool name instead of dropping the
      // row.
      db
        .select({
          id: lessons.id,
          startsAt: lessons.startsAt,
          status: lessons.status,
          poolName: lessonLocations.name,
        })
        .from(lessonSwimmers)
        .innerJoin(lessons, eq(lessons.id, lessonSwimmers.lessonId))
        .leftJoin(lessonLocations, eq(lessonLocations.id, lessons.locationId))
        .where(
          and(
            eq(lessonSwimmers.swimmerId, swimmerId),
            gt(lessons.startsAt, now),
            inArray(lessons.status, ["pending", "approved"]),
          ),
        )
        .orderBy(asc(lessons.startsAt))
        .limit(1),
    ]);

    const homePool = homePoolRows[0] ?? null;
    const lastLessonRaw = lastLessonBySwimmer.get(swimmerId);
    const lastEvaluatedAt = lastEvaluationRows[0]?.sessionDate ?? null;
    const nextLessonRaw = nextLessonRows[0];

    const result: CoachSwimmerDetail = {
      id: swimmer.id,
      firstName: swimmer.firstName,
      lastName: swimmer.lastName,
      age: calculateAge(swimmer.birthDate, todayLA()),
      birthDate: swimmer.birthDate,
      sex: swimmer.sex,
      isPublic: swimmer.isPublic,
      createdAt: toISO(swimmer.createdAt),
      updatedAt: toISO(swimmer.updatedAt),
      householdId: swimmer.householdId,
      householdName: householdRows[0]?.name ?? "",
      birthMonthYear: swimmer.birthDate.slice(0, 7),
      clubs: clubRows.map(mapClub),
      currentLeagues: regRows.map((row) => row.league),
      members: memberRows,
      memberNames: memberRows
        .map((member) => member.fullName)
        .filter((name): name is string => name !== null),
      homePool,
      lastLesson: lastLessonRaw
        ? { id: lastLessonRaw.id, startsAt: toISO(lastLessonRaw.startsAt) }
        : null,
      lastEvaluatedAt,
      nextLesson:
        nextLessonRaw && (nextLessonRaw.status === "pending" || nextLessonRaw.status === "approved")
          ? {
              id: nextLessonRaw.id,
              startsAt: toISO(nextLessonRaw.startsAt),
              status: nextLessonRaw.status,
              poolName: nextLessonRaw.poolName,
            }
          : null,
    };

    res.json(result);
  }),
);

coachSwimmersRouter.patch(
  "/:id",
  validate({ params: IdParamsSchema, body: PatchCoachSwimmerBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;
    const body = req.body as PatchCoachSwimmerBody;

    const rows = await db
      .update(swimmers)
      .set({
        ...(body.recommendedBreathingPattern !== undefined && {
          recommendedBreathingPattern: body.recommendedBreathingPattern,
        }),
      })
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .returning({ id: swimmers.id });

    if (rows.length === 0) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    res.status(200).json({ ok: true });
  }),
);

coachSwimmersRouter.patch(
  "/:id/visibility",
  validate({ params: IdParamsSchema, body: CoachVisibilityBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;
    const body = req.body as CoachVisibilityBody;

    const rows = await db
      .update(swimmers)
      .set({ isPublic: body.isPublic })
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .returning({ id: swimmers.id });

    if (rows.length === 0) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    res.status(204).end();
  }),
);

coachSwimmersRouter.get(
  "/:id/timeline",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;

    const swimmerRows = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    if (!swimmerRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const [noteRows, ratingRows, sessionRows] = await Promise.all([
      db
        .select({
          id: coachNotes.id,
          body: coachNotes.body,
          noteType: coachNotes.noteType,
          sessionId: coachNotes.sessionId,
          lessonId: coachNotes.lessonId,
          skillId: coachNotes.skillId,
          createdAt: coachNotes.createdAt,
        })
        .from(coachNotes)
        .where(eq(coachNotes.swimmerId, swimmerId)),
      db
        .select({
          id: skillRatings.id,
          note: skillRatings.note,
          sessionId: skillRatings.sessionId,
          skillId: skillRatings.skillId,
          createdAt: skillRatings.createdAt,
        })
        .from(skillRatings)
        .where(
          and(
            eq(skillRatings.swimmerId, swimmerId),
            isNotNull(skillRatings.note),
            isNull(skillRatings.voidedAt),
          ),
        ),
      db
        .select({
          id: evaluationSessions.id,
          coachingPriority: evaluationSessions.coachingPriority,
          createdAt: evaluationSessions.createdAt,
        })
        .from(evaluationSessions)
        .where(eq(evaluationSessions.swimmerId, swimmerId)),
    ]);

    const items: TimelineItem[] = [
      ...noteRows.map((note): TimelineItem => ({
        type: "note",
        id: note.id,
        body: note.body,
        noteType: note.noteType,
        createdAt: toISO(note.createdAt),
        ...(
          (note.sessionId !== null || note.lessonId !== null || note.skillId !== null) && {
            tiedTo: {
              ...(note.sessionId !== null && { sessionId: note.sessionId }),
              ...(note.lessonId !== null && { lessonId: note.lessonId }),
              ...(note.skillId !== null && { skillId: note.skillId }),
            },
          }
        ),
      })),
      ...ratingRows
        .filter((rating): rating is typeof rating & { note: string } => rating.note !== null)
        .map((rating): TimelineItem => ({
          type: "rating_note",
          id: rating.id,
          body: rating.note,
          createdAt: toISO(rating.createdAt),
          tiedTo: {
            sessionId: rating.sessionId,
            skillId: rating.skillId,
          },
        })),
      ...sessionRows
        .filter(
          (session): session is typeof session & { coachingPriority: string } =>
            session.coachingPriority !== null,
        )
        .map((session): TimelineItem => ({
          type: "coaching_priority",
          id: session.id,
          body: session.coachingPriority,
          createdAt: toISO(session.createdAt),
          tiedTo: { sessionId: session.id },
        })),
    ];

    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    res.json(items);
  }),
);

coachSwimmersRouter.post(
  "/:id/notes",
  validate({ params: IdParamsSchema, body: CreateCoachNoteBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;
    const body = req.body as CreateCoachNoteBody;

    const swimmerRows = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    if (!swimmerRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    if (body.sessionId !== undefined) {
      const sessionRows = await db
        .select({ id: evaluationSessions.id, swimmerId: evaluationSessions.swimmerId })
        .from(evaluationSessions)
        .where(eq(evaluationSessions.id, body.sessionId))
        .limit(1);
      const session = sessionRows[0];
      if (!session || session.swimmerId !== swimmerId) {
        res.status(422).json({ error: "session_swimmer_mismatch" });
        return;
      }
    }

    if (body.lessonId !== undefined) {
      const linkRows = await db
        .select({ lessonId: lessonSwimmers.lessonId })
        .from(lessonSwimmers)
        .where(and(eq(lessonSwimmers.lessonId, body.lessonId), eq(lessonSwimmers.swimmerId, swimmerId)))
        .limit(1);
      if (!linkRows[0]) {
        res.status(422).json({ error: "lesson_swimmer_mismatch" });
        return;
      }
    }

    const [inserted] = await db
      .insert(coachNotes)
      .values({
        swimmerId,
        body: body.body,
        noteType: body.noteType,
        createdBy: req.profile.id,
        ...(body.sessionId !== undefined && { sessionId: body.sessionId }),
        ...(body.lessonId !== undefined && { lessonId: body.lessonId }),
        ...(body.skillId !== undefined && { skillId: body.skillId }),
      })
      .returning({ id: coachNotes.id, createdAt: coachNotes.createdAt });

    res.status(201).json({ id: inserted!.id, createdAt: toISO(inserted!.createdAt) });
  }),
);

coachSwimmersRouter.patch(
  "/:id/notes/:noteId",
  validate({ params: NoteIdParamsSchema, body: UpdateCoachNoteBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId, noteId } = req.params as unknown as NoteIdParams;
    const body = req.body as UpdateCoachNoteBody;

    const swimmerRows = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    if (!swimmerRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const noteRows = await db
      .select({ id: coachNotes.id, swimmerId: coachNotes.swimmerId, createdBy: coachNotes.createdBy })
      .from(coachNotes)
      .where(eq(coachNotes.id, noteId))
      .limit(1);

    const note = noteRows[0];
    if (!note || note.swimmerId !== swimmerId) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    if (note.createdBy !== req.profile.id) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    await db
      .update(coachNotes)
      .set({
        body: body.body,
        noteType: body.noteType,
        ...(body.skillId !== undefined && { skillId: body.skillId }),
      })
      .where(eq(coachNotes.id, noteId));

    res.status(200).json({ ok: true });
  }),
);

coachSwimmersRouter.delete(
  "/:id/notes/:noteId",
  validate({ params: NoteIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId, noteId } = req.params as unknown as NoteIdParams;

    const swimmerRows = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    if (!swimmerRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const noteRows = await db
      .select({ id: coachNotes.id, swimmerId: coachNotes.swimmerId, createdBy: coachNotes.createdBy })
      .from(coachNotes)
      .where(eq(coachNotes.id, noteId))
      .limit(1);

    const note = noteRows[0];
    if (!note || note.swimmerId !== swimmerId) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    if (note.createdBy !== req.profile.id) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    await db.delete(coachNotes).where(eq(coachNotes.id, noteId));

    res.status(204).end();
  }),
);

// ── Meet swims ────────────────────────────────────────────────────────────────

function toSwimResponse(
  swim: {
    id: string;
    swimmerId: string;
    swimType: "meet" | "practice";
    meetId: string | null;
    eventDistance: number;
    eventStroke: "free" | "back" | "breast" | "fly" | "im";
    course: "scy" | "scm" | "lcm";
    timeHundredths: number | null;
    isDq: boolean;
    swumOn: string;
    createdAt: Date;
  },
  meetName: string | null,
  meetStartDate: string | null,
): MeetSwimResponse {
  const timeString =
    swim.timeHundredths === null
      ? "DQ"
      : swim.isDq
      ? `DQ · ${formatSwimTime(swim.timeHundredths)}`
      : formatSwimTime(swim.timeHundredths);
  return {
    id: swim.id,
    swimmerId: swim.swimmerId,
    swimType: swim.swimType,
    ...(swim.meetId !== null && { meetId: swim.meetId }),
    ...(meetName !== null && { meetName }),
    ...(meetStartDate !== null && { meetStartDate }),
    eventDistance: swim.eventDistance,
    eventStroke: swim.eventStroke,
    course: swim.course,
    timeHundredths: swim.timeHundredths,
    timeString,
    isDq: swim.isDq,
    swumOn: swim.swumOn,
    createdAt: swim.createdAt.toISOString(),
  };
}

// GET /coach/swimmers/:id/meet-swims
coachSwimmersRouter.get(
  "/:id/meet-swims",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;

    const swimmerRows = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    if (!swimmerRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const swimRows = await db
      .select({
        id: meetSwims.id,
        swimmerId: meetSwims.swimmerId,
        swimType: meetSwims.swimType,
        meetId: meetSwims.meetId,
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: meetSwims.timeHundredths,
        isDq: meetSwims.isDq,
        swumOn: meetSwims.swumOn,
        createdAt: meetSwims.createdAt,
        meetName: meets.name,
        meetStartDate: meets.startDate,
      })
      .from(meetSwims)
      .leftJoin(meets, eq(meets.id, meetSwims.meetId))
      .where(eq(meetSwims.swimmerId, swimmerId))
      .orderBy(desc(meetSwims.swumOn));

    const swims: MeetSwimResponse[] = swimRows.map((row) =>
      toSwimResponse(row, row.meetName ?? null, row.meetStartDate ?? null),
    );

    // Personal bests: fastest time per event+course for non-DQ meet swims only.
    // DQ rows always have is_dq = true; they may also have a typed-then-flagged
    // time, so the is_dq filter (not just the null-time filter) is load-bearing.
    const pbRows = await db
      .select({
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: sql<number>`MIN(${meetSwims.timeHundredths})`.as("time_hundredths"),
      })
      .from(meetSwims)
      .where(
        and(
          eq(meetSwims.swimmerId, swimmerId),
          eq(meetSwims.swimType, "meet"),
          eq(meetSwims.isDq, false),
          isNotNull(meetSwims.timeHundredths),
        ),
      )
      .groupBy(meetSwims.eventDistance, meetSwims.eventStroke, meetSwims.course);

    const personalBests: PersonalBest[] = pbRows.flatMap((pb) => {
      const match = swimRows.find(
        (row) =>
          row.swimType === "meet" &&
          row.isDq === false &&
          row.eventDistance === pb.eventDistance &&
          row.eventStroke === pb.eventStroke &&
          row.course === pb.course &&
          row.timeHundredths === pb.timeHundredths,
      );
      if (!match) return [];
      return [
        {
          eventDistance: pb.eventDistance,
          eventStroke: pb.eventStroke,
          course: pb.course,
          timeHundredths: pb.timeHundredths,
          timeString: formatSwimTime(pb.timeHundredths),
          swimId: match.id,
        },
      ];
    });

    const body: MeetSwimsResponse = { swims, personalBests };
    res.json(body);
  }),
);

// POST /coach/swimmers/:id/meet-swims
coachSwimmersRouter.post(
  "/:id/meet-swims",
  validate({ params: IdParamsSchema, body: CreateMeetSwimBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;
    const body = req.body as CreateMeetSwimBody;

    const swimmerRows = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    if (!swimmerRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    if (!isValidEvent(body.eventDistance, body.eventStroke)) {
      res.status(422).json({ error: "invalid_event" });
      return;
    }

    const isDq = body.isDq === true;
    let timeHundredths: number | null = null;
    if (body.timeString !== undefined) {
      const parsed = parseSwimTime(body.timeString);
      if (parsed === null) {
        res.status(422).json({ error: "invalid_time" });
        return;
      }
      if (parsed <= 0 || parsed > MAX_SWIM_HUNDREDTHS) {
        res.status(422).json({ error: "time_out_of_range" });
        return;
      }
      timeHundredths = parsed;
    }
    if (!isDq && timeHundredths === null) {
      res.status(422).json({ error: "time_required_unless_dq" });
      return;
    }

    const meetRows = await db
      .select({
        id: meets.id,
        name: meets.name,
        startDate: meets.startDate,
        endDate: meets.endDate,
      })
      .from(meets)
      .where(eq(meets.id, body.meetId))
      .limit(1);

    const meet = meetRows[0];
    if (!meet) {
      res.status(422).json({ error: "meet_not_found" });
      return;
    }

    if (body.swumOn < meet.startDate || body.swumOn > meet.endDate) {
      res.status(422).json({ error: "swum_on_out_of_range" });
      return;
    }

    if (timeHundredths !== null) {
      const duplicates = await db
        .select({ id: meetSwims.id })
        .from(meetSwims)
        .where(
          and(
            eq(meetSwims.swimmerId, swimmerId),
            eq(meetSwims.meetId, body.meetId),
            eq(meetSwims.eventDistance, body.eventDistance),
            eq(meetSwims.eventStroke, body.eventStroke),
            eq(meetSwims.course, body.course),
            eq(meetSwims.timeHundredths, timeHundredths),
          ),
        )
        .limit(1);

      if (duplicates[0]) {
        res.status(422).json({ error: "duplicate_swim" });
        return;
      }
    }

    const rows = await db
      .insert(meetSwims)
      .values({
        swimmerId,
        swimType: "meet",
        meetId: body.meetId,
        eventDistance: body.eventDistance,
        eventStroke: body.eventStroke,
        course: body.course,
        timeHundredths,
        isDq,
        swumOn: body.swumOn,
        createdBy: req.profile.id,
      })
      .returning();

    const created = rows[0]!;

    res.status(201).json(toSwimResponse(created, meet.name, meet.startDate));
  }),
);

// PATCH /coach/swimmers/:id/meet-swims/:swimId
coachSwimmersRouter.patch(
  "/:id/meet-swims/:swimId",
  validate({ params: SwimIdParamsSchema, body: PatchMeetSwimBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId, swimId } = req.params as unknown as SwimIdParams;
    const body = req.body as PatchMeetSwimBody;

    const swimmerRows = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    if (!swimmerRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const swimRows = await db
      .select({
        id: meetSwims.id,
        swimmerId: meetSwims.swimmerId,
        swimType: meetSwims.swimType,
        meetId: meetSwims.meetId,
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: meetSwims.timeHundredths,
        isDq: meetSwims.isDq,
        swumOn: meetSwims.swumOn,
        createdAt: meetSwims.createdAt,
      })
      .from(meetSwims)
      .where(eq(meetSwims.id, swimId))
      .limit(1);

    const swim = swimRows[0];
    if (!swim || swim.swimmerId !== swimmerId) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const newDistance = body.eventDistance ?? swim.eventDistance;
    const newStroke = body.eventStroke ?? swim.eventStroke;

    if ((body.eventDistance !== undefined || body.eventStroke !== undefined) && !isValidEvent(newDistance, newStroke)) {
      res.status(422).json({ error: "invalid_event" });
      return;
    }

    let newTimeHundredths: number | null | undefined;
    if (body.timeString !== undefined) {
      const parsedHundredths = parseSwimTime(body.timeString);
      if (parsedHundredths === null) {
        res.status(422).json({ error: "invalid_time" });
        return;
      }
      if (parsedHundredths <= 0 || parsedHundredths > MAX_SWIM_HUNDREDTHS) {
        res.status(422).json({ error: "time_out_of_range" });
        return;
      }
      newTimeHundredths = parsedHundredths;
    }

    const newIsDq = body.isDq ?? swim.isDq;
    const resolvedTimeHundredths =
      newTimeHundredths !== undefined ? newTimeHundredths : swim.timeHundredths;
    if (!newIsDq && resolvedTimeHundredths === null) {
      res.status(422).json({ error: "time_required_unless_dq" });
      return;
    }

    const newSwumOn = body.swumOn ?? swim.swumOn;

    if (body.swumOn !== undefined && swim.swimType === "meet" && swim.meetId !== null) {
      const meetRows = await db
        .select({ startDate: meets.startDate, endDate: meets.endDate })
        .from(meets)
        .where(eq(meets.id, swim.meetId))
        .limit(1);

      const meet = meetRows[0];
      if (meet && (newSwumOn < meet.startDate || newSwumOn > meet.endDate)) {
        res.status(422).json({ error: "swum_on_out_of_range" });
        return;
      }
    }

    const updatedRows = await db
      .update(meetSwims)
      .set({
        ...(body.eventDistance !== undefined && { eventDistance: body.eventDistance }),
        ...(body.eventStroke !== undefined && { eventStroke: body.eventStroke }),
        ...(newTimeHundredths !== undefined && { timeHundredths: newTimeHundredths }),
        ...(body.isDq !== undefined && { isDq: body.isDq }),
        ...(body.swumOn !== undefined && { swumOn: body.swumOn }),
      })
      .where(eq(meetSwims.id, swimId))
      .returning();

    const updated = updatedRows[0]!;

    let meetName: string | null = null;
    let meetStartDate: string | null = null;
    if (updated.meetId !== null) {
      const meetRows = await db
        .select({ name: meets.name, startDate: meets.startDate })
        .from(meets)
        .where(eq(meets.id, updated.meetId))
        .limit(1);
      const meet = meetRows[0];
      if (meet) {
        meetName = meet.name;
        meetStartDate = meet.startDate;
      }
    }

    res.json(toSwimResponse(updated, meetName, meetStartDate));
  }),
);

// DELETE /coach/swimmers/:id/meet-swims/:swimId
coachSwimmersRouter.delete(
  "/:id/meet-swims/:swimId",
  validate({ params: SwimIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId, swimId } = req.params as unknown as SwimIdParams;

    const swimmerRows = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    if (!swimmerRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const swimRows = await db
      .select({ id: meetSwims.id, swimmerId: meetSwims.swimmerId })
      .from(meetSwims)
      .where(eq(meetSwims.id, swimId))
      .limit(1);

    const swim = swimRows[0];
    if (!swim || swim.swimmerId !== swimmerId) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    await db.delete(meetSwims).where(eq(meetSwims.id, swimId));

    res.status(204).send();
  }),
);

// ── GET /coach/swimmers/:id/times-view ────────────────────────────────────────
//
// One-shot swimmer Times tab payload (mock 2). Loads every meet swim for
// the swimmer, every standard set valid today whose age brackets contain
// the swimmer, and runs the shared cut logic per (event, course, set) so
// the client only renders.
//
// Grouped by course (SCY/SCM/LCM). Each course block contains the set
// chips that apply (age brackets as of TODAY, not any meet date — this
// isn't a meet), the per-event cards, and the top-3 focus-event lines.
//
// The swimmer's birthDate is used inside this handler to resolve age +
// age-group + aging-up, but is never serialized. `ageTodayLabel` and
// `ageGroupLabel` are the only derived strings in the response.

// Map an event (distance, stroke, course) to a sort order matching the
// mock's "50 Free · 100 Free · 50 Back · 50 Breast · 50 Fly · IM" flow:
// shortest distance first, then free → back → breast → fly → IM. Used so
// per-course event cards and the meet history list render the same way.
const STROKE_SORT: Record<SwimStroke, number> = {
  free: 0,
  back: 1,
  breast: 2,
  fly: 3,
  im: 4,
};

// Tie-break between courses for `defaultCourse` when swim counts are equal.
// Favours US training formats, matches the roster column ordering, and
// keeps a swimmer with zero swims on SCY by default instead of leaving
// defaultCourse undefined.
const COURSE_SORT: Record<Course, number> = { scy: 0, scm: 1, lcm: 2 };

function sexAgeGroupLabel(sex: Sex, ageGroupLabel: string): string {
  return `${sex === "female" ? "Girls" : "Boys"} ${ageGroupLabel}`;
}

coachSwimmersRouter.get(
  "/:id/times-view",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;

    const swimmerRows = await db
      .select({
        id: swimmers.id,
        firstName: swimmers.firstName,
        lastName: swimmers.lastName,
        birthDate: swimmers.birthDate,
        sex: swimmers.sex,
      })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    const swimmer = swimmerRows[0];
    if (!swimmer) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    // Pull birthDate into a local and never place it on a response object.
    // Everything derived from it (age groups, aging-up) lives in this
    // handler; the serialized payload only carries labels.
    const { birthDate, sex, firstName, lastName } = swimmer;
    const today = todayLA();

    // Load every non-DQ meet swim for this swimmer. We need both the PB
    // rows AND the full history (for the per-event meet list), so we
    // select the superset once and derive PBs in memory.
    const swimRows = await db
      .select({
        id: meetSwims.id,
        meetId: meetSwims.meetId,
        meetName: meets.name,
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: meetSwims.timeHundredths,
        isDq: meetSwims.isDq,
        swumOn: meetSwims.swumOn,
      })
      .from(meetSwims)
      .leftJoin(meets, eq(meets.id, meetSwims.meetId))
      .where(
        and(eq(meetSwims.swimmerId, swimmerId), eq(meetSwims.swimType, "meet")),
      )
      .orderBy(desc(meetSwims.swumOn), desc(meetSwims.createdAt));

    // Sets valid today. Phase 1 only seeds usa-swimming, but the handler
    // is multi-set from day one so SCS/ISL just become data when they
    // land.
    const setRows = await db
      .select({
        id: standardSets.id,
        key: standardSets.key,
        name: standardSets.name,
        kind: standardSets.kind,
      })
      .from(standardSets)
      .where(sql`${today} between ${standardSets.validFrom} and ${standardSets.validTo}`)
      .orderBy(asc(standardSets.name));

    // Per-set levels + age groups + cuts. Loaded in parallel across all
    // active sets so phase 4 doesn't need a second DB round-trip once
    // SCS/ISL land.
    const setIds = setRows.map((row) => row.id);
    const [levelRows, ageGroupRows, cutRows] =
      setIds.length === 0
        ? [[], [], []]
        : await Promise.all([
            db
              .select({
                id: standardSetLevels.id,
                standardSetId: standardSetLevels.standardSetId,
                name: standardSetLevels.name,
                displayOrder: standardSetLevels.displayOrder,
              })
              .from(standardSetLevels)
              .where(inArray(standardSetLevels.standardSetId, setIds))
              .orderBy(asc(standardSetLevels.displayOrder)),
            db
              .select({
                id: standardSetAgeGroups.id,
                standardSetId: standardSetAgeGroups.standardSetId,
                key: standardSetAgeGroups.key,
                label: standardSetAgeGroups.label,
                minAge: standardSetAgeGroups.minAge,
                maxAge: standardSetAgeGroups.maxAge,
                displayOrder: standardSetAgeGroups.displayOrder,
              })
              .from(standardSetAgeGroups)
              .where(inArray(standardSetAgeGroups.standardSetId, setIds))
              .orderBy(asc(standardSetAgeGroups.displayOrder)),
            db
              .select({
                standardSetId: standardCuts.standardSetId,
                levelId: standardCuts.standardLevelId,
                ageGroupId: standardCuts.ageGroupId,
                eventDistance: standardCuts.eventDistance,
                eventStroke: standardCuts.eventStroke,
                course: standardCuts.course,
                sex: standardCuts.sex,
                cutTimeHundredths: standardCuts.cutTimeHundredths,
              })
              .from(standardCuts)
              .where(inArray(standardCuts.standardSetId, setIds)),
          ]);

    // Build the ResolvedSet + CutLookup the shared cut logic wants. One
    // lookup per set so we can run USA Swimming / SCS / ISL side-by-side
    // for each event card without re-indexing.
    const resolvedSets: ResolvedSet[] = setRows.map((set) => ({
      id: set.id,
      key: set.key,
      kind: set.kind,
      levels: levelRows
        .filter((level) => level.standardSetId === set.id)
        .map((level) => ({ id: level.id, name: level.name, displayOrder: level.displayOrder })),
      ageGroups: ageGroupRows
        .filter((group) => group.standardSetId === set.id)
        .map((group) => ({
          id: group.id,
          key: group.key,
          label: group.label,
          minAge: group.minAge,
          maxAge: group.maxAge,
        })),
    }));
    const resolvedSetById = new Map(resolvedSets.map((set) => [set.id, set]));

    const makeCutKey = (key: CutLookupKey): string =>
      `${key.ageGroupId}|${key.eventDistance}|${key.eventStroke}|${key.course}|${key.sex}|${key.levelId}`;
    const cutMapBySet = new Map<string, Map<string, number>>();
    // Per (setId, ageGroupId, event, course, sex) presence check — drives
    // the "No <set> cut for <age group>" muted row, distinct from
    // "below B" (cut exists, swimmer just hasn't reached it).
    const hasCutByEvent = new Map<string, Set<string>>();
    const makeEventKey = (
      ageGroupId: string,
      distance: number,
      stroke: SwimStroke,
      course: Course,
      s: Sex,
    ): string => `${ageGroupId}|${distance}|${stroke}|${course}|${s}`;
    for (const setId of setIds) {
      cutMapBySet.set(setId, new Map());
      hasCutByEvent.set(setId, new Set());
    }
    for (const cut of cutRows) {
      cutMapBySet.get(cut.standardSetId)!.set(
        makeCutKey({
          ageGroupId: cut.ageGroupId,
          eventDistance: cut.eventDistance,
          eventStroke: cut.eventStroke,
          course: cut.course,
          sex: cut.sex,
          levelId: cut.levelId,
        }),
        cut.cutTimeHundredths,
      );
      hasCutByEvent.get(cut.standardSetId)!.add(
        makeEventKey(
          cut.ageGroupId,
          cut.eventDistance,
          cut.eventStroke,
          cut.course,
          cut.sex,
        ),
      );
    }
    const cutsBySetLookup = new Map<string, CutLookup>();
    for (const [setId, cutMap] of cutMapBySet.entries()) {
      cutsBySetLookup.set(setId, { get: (key) => cutMap.get(makeCutKey(key)) });
    }

    // Age today label is sourced from the "primary" levels set — in
    // practice USA Swimming today, but the first available levels set is
    // the right proxy once SCS / ISL land (both are qualifying sets with
    // different brackets; USA stays the general-purpose yardstick).
    const primaryLevelsSet = resolvedSets.find((set) => set.kind === "levels") ?? null;
    const ageTodayGroup =
      primaryLevelsSet !== null ? ageGroupForSwimmer(birthDate, today, primaryLevelsSet) : null;
    const ageTodayLabel = ageTodayGroup?.label ?? null;

    // Pre-compute each set's age group for the swimmer TODAY and the
    // aging-up chip (60-day window). Both reuse the shared helpers.
    const perSetContext = new Map<
      string,
      {
        ageGroupToday: StandardAgeGroup | null;
        agingUp: TimesViewSetSummary["agingUp"];
      }
    >();
    for (const set of resolvedSets) {
      const ageGroupToday = ageGroupForSwimmer(birthDate, today, set);
      const aging = agingUpSoon({
        swimmers: [{ id: swimmerId, birthDate }],
        set,
        today,
      });
      const entry = aging[0] ?? null;
      perSetContext.set(set.id, {
        ageGroupToday,
        agingUp:
          entry !== null
            ? { nextAgeGroupLabel: sexAgeGroupLabel(sex, entry.next.label), birthday: entry.birthday }
            : null,
      });
    }

    // ── Group swims by course, event ────────────────────────────────────
    //
    // Per course: a Map<eventKey, SwimRow[]> keeps history order (already
    // newest-first from the SQL). PBs = min(non-DQ timeHundredths); we
    // also need the meet name / date for the PB, pulled from that min
    // row.
    type SwimRow = (typeof swimRows)[number];
    const byCourse = new Map<Course, SwimRow[]>();
    for (const row of swimRows) {
      let bucket = byCourse.get(row.course);
      if (!bucket) {
        bucket = [];
        byCourse.set(row.course, bucket);
      }
      bucket.push(row);
    }

    // Default course: the course with the most non-DQ meet swims today.
    // Ties broken by COURSE_SORT (SCY > SCM > LCM). Swimmer with zero
    // swims lands on SCY.
    const courseCounts: Array<{ course: Course; count: number }> = (
      ["scy", "scm", "lcm"] as const
    ).map((course) => ({
      course,
      count: (byCourse.get(course) ?? []).filter((swim) => !swim.isDq).length,
    }));
    courseCounts.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return COURSE_SORT[a.course] - COURSE_SORT[b.course];
    });
    const defaultCourse: Course = courseCounts[0]?.course ?? "scy";

    // Build one course block per course with any swims. Courses with no
    // swims are omitted — the toggle only shows what the swimmer has
    // actually raced in. The default always resolves to one of the
    // returned courses (or SCY if none).
    const courses: TimesViewCourseBlock[] = [];

    for (const [course, rows] of byCourse.entries()) {
      // Per-event bucket for this course, preserving history order.
      const byEvent = new Map<string, SwimRow[]>();
      for (const row of rows) {
        const key = `${row.eventDistance}|${row.eventStroke}`;
        let bucket = byEvent.get(key);
        if (!bucket) {
          bucket = [];
          byEvent.set(key, bucket);
        }
        bucket.push(row);
      }

      // Event cards + the per-event PB list (shared with focusEvents).
      const pbsByEvent: Array<{
        eventDistance: number;
        eventStroke: SwimStroke;
        course: Course;
        pbHundredths: number;
      }> = [];
      const events: TimesViewEventCard[] = [];

      for (const [, eventRows] of byEvent.entries()) {
        // Shape used to render the event. The event key is stable across
        // DQ and non-DQ rows, so both come off the first row.
        const representativeRow = eventRows[0]!;
        const eventDistance = representativeRow.eventDistance;
        const eventStroke = representativeRow.eventStroke;

        // PB = min non-DQ time. Null when the swimmer only has DQ rows in
        // this event — in that case the card still renders (header +
        // history) but with no chips and no "Best X" line.
        const nonDqRows = eventRows.filter(
          (row): row is SwimRow & { timeHundredths: number } =>
            !row.isDq && row.timeHundredths !== null,
        );
        const pbRow =
          nonDqRows.length === 0
            ? null
            : nonDqRows.reduce((best, row) =>
                row.timeHundredths < best.timeHundredths ? row : best,
              );
        const pbHundredths = pbRow?.timeHundredths ?? null;

        if (pbHundredths !== null) {
          pbsByEvent.push({ eventDistance, eventStroke, course, pbHundredths });
        }

        // ── Per-set chip row ─────────────────────────────────────────
        //
        // Chips need a PB to match against — a DQ-only event gets no
        // chips (the UI falls back to the "No valid time yet" header).
        const perSet: TimesViewEventSetChip[] = [];
        if (pbHundredths !== null) {
          for (const set of resolvedSets) {
            const ctx = perSetContext.get(set.id);
            const ageGroupToday = ctx?.ageGroupToday ?? null;
            if (ageGroupToday === null) continue; // swimmer outside every bracket → omit
            const lookup = cutsBySetLookup.get(set.id);
            if (!lookup) continue;

            const chip: TimesViewEventSetChip = {
              setId: set.id,
              setKind: set.kind,
              hasCut: hasCutByEvent
                .get(set.id)!
                .has(makeEventKey(ageGroupToday.id, eventDistance, eventStroke, course, sex)),
              reachedLevelName: null,
              nextLevelName: null,
              nextLevelCutHundredths: null,
              nextLevelCutString: null,
              previousLevelCutHundredths: null,
              previousLevelCutString: null,
              secondsAwayToNext: null,
              progressPercent: null,
              qualifiedLevelName: null,
              qualifiedCutHundredths: null,
              qualifiedCutString: null,
              secondsAwayToQualify: null,
            };

            if (chip.hasCut) {
              const common = {
                pbHundredths,
                ageGroup: ageGroupToday,
                eventDistance,
                eventStroke,
                course,
                sex,
                set,
                cuts: lookup,
              };
              if (set.kind === "levels") {
                const result = cutsForLevelsSet(common);
                chip.reachedLevelName = result.reached?.name ?? null;
                if (result.next !== null) {
                  chip.nextLevelName = result.next.level.name;
                  chip.nextLevelCutHundredths = result.next.cutHundredths;
                  chip.nextLevelCutString = formatSwimTime(result.next.cutHundredths);
                  chip.secondsAwayToNext = result.next.secondsAway;
                }
                // Previous-cut lookup: the cut for the reached level.
                if (result.reached !== null) {
                  const prevCut = lookup.get({
                    ageGroupId: ageGroupToday.id,
                    eventDistance,
                    eventStroke,
                    course,
                    sex,
                    levelId: result.reached.id,
                  });
                  if (prevCut !== undefined) {
                    chip.previousLevelCutHundredths = prevCut;
                    chip.previousLevelCutString = formatSwimTime(prevCut);
                  }
                }
                // Bar fill: how far from previous cut toward next cut. Only
                // when both endpoints exist — otherwise the UI omits the
                // bar and renders the gap chip alone.
                if (
                  chip.previousLevelCutHundredths !== null &&
                  chip.nextLevelCutHundredths !== null &&
                  chip.previousLevelCutHundredths > chip.nextLevelCutHundredths
                ) {
                  const span =
                    chip.previousLevelCutHundredths - chip.nextLevelCutHundredths;
                  const dropped = chip.previousLevelCutHundredths - pbHundredths;
                  const raw = (dropped / span) * 100;
                  chip.progressPercent = Math.max(0, Math.min(100, raw));
                }
              } else {
                const result = cutsForQualifyingSet(common);
                if (result.cut !== null) {
                  if (result.qualified) {
                    chip.qualifiedLevelName = result.cut.level.name;
                    chip.qualifiedCutHundredths = result.cut.cutHundredths;
                    chip.qualifiedCutString = formatSwimTime(result.cut.cutHundredths);
                  } else if (result.secondsAway !== null) {
                    chip.qualifiedLevelName = null;
                    chip.qualifiedCutHundredths = result.cut.cutHundredths;
                    chip.qualifiedCutString = formatSwimTime(result.cut.cutHundredths);
                    chip.secondsAwayToQualify = result.secondsAway;
                  }
                }
              }
            }
            perSet.push(chip);
          }
        }

        // ── Meet history for this event ─────────────────────────────
        //
        // isPb: cumulative-from-oldest. The rows are sorted newest-first,
        // so we walk the array reversed and track the running min.
        // newCutLabel: for the primary levels set only — the first level
        // name this swim crosses relative to prior non-DQ swims in this
        // event. Swims before any level cut was reached return null.
        const history: TimesViewHistoryRow[] = [];
        let runningBest: number | null = null;
        let runningHighestLevelOrder = 0;
        const oldestFirst = [...eventRows].reverse();
        const primaryContext =
          primaryLevelsSet !== null ? perSetContext.get(primaryLevelsSet.id) : null;
        const primaryAgeGroup = primaryContext?.ageGroupToday ?? null;
        const primaryLookup =
          primaryLevelsSet !== null ? cutsBySetLookup.get(primaryLevelsSet.id) ?? null : null;
        const primaryHasCut =
          primaryLevelsSet !== null && primaryAgeGroup !== null
            ? hasCutByEvent
                .get(primaryLevelsSet.id)!
                .has(
                  makeEventKey(primaryAgeGroup.id, eventDistance, eventStroke, course, sex),
                )
            : false;

        const perSwimRow: Array<{
          row: SwimRow;
          isPb: boolean;
          newCutLabel: string | null;
        }> = [];
        for (const row of oldestFirst) {
          let isPb = false;
          let newCutLabel: string | null = null;
          if (!row.isDq && row.timeHundredths !== null) {
            if (runningBest === null || row.timeHundredths < runningBest) {
              runningBest = row.timeHundredths;
              isPb = true;
            }
            if (
              primaryLevelsSet !== null &&
              primaryAgeGroup !== null &&
              primaryLookup !== null &&
              primaryHasCut
            ) {
              const result = cutsForLevelsSet({
                pbHundredths: row.timeHundredths,
                ageGroup: primaryAgeGroup,
                eventDistance,
                eventStroke,
                course,
                sex,
                set: primaryLevelsSet,
                cuts: primaryLookup,
              });
              const reachedOrder = result.reached?.displayOrder ?? 0;
              if (reachedOrder > runningHighestLevelOrder) {
                newCutLabel = result.reached?.name ?? null;
                runningHighestLevelOrder = reachedOrder;
              }
            }
          }
          perSwimRow.push({ row, isPb, newCutLabel });
        }
        // Restore newest-first for the response.
        for (const entry of perSwimRow.reverse()) {
          const { row, isPb, newCutLabel } = entry;
          const timeString =
            row.timeHundredths === null
              ? "DQ"
              : row.isDq
              ? `DQ · ${formatSwimTime(row.timeHundredths)}`
              : formatSwimTime(row.timeHundredths);
          history.push({
            swimId: row.id,
            meetId: row.meetId,
            meetName: row.meetName,
            swumOn: row.swumOn,
            timeHundredths: row.timeHundredths,
            timeString,
            isDq: row.isDq,
            isPb,
            newCutLabel,
          });
        }

        events.push({
          eventDistance,
          eventStroke,
          course,
          // All four `best*` fields collapse to null for a DQ-only event.
          // The UI renders a "No valid time yet" header then.
          bestTimeHundredths: pbHundredths,
          bestTimeString: pbHundredths !== null ? formatSwimTime(pbHundredths) : null,
          bestMeetId: pbRow?.meetId ?? null,
          bestMeetName: pbRow?.meetName ?? null,
          bestSwumOn: pbRow?.swumOn ?? null,
          perSet,
          history,
        });
      }

      // Sort events shortest-distance first, then stroke order.
      events.sort((a, b) => {
        if (a.eventDistance !== b.eventDistance) return a.eventDistance - b.eventDistance;
        return STROKE_SORT[a.eventStroke] - STROKE_SORT[b.eventStroke];
      });

      // Focus events across every set, across this course only. Shared
      // helper handles ranking by smallest percent gap.
      const focus = focusEventsForSwimmer({
        pbsByEvent,
        swimmer: { sex, birthDate },
        meetStartDate: today,
        sets: resolvedSets,
        cutsBySet: cutsBySetLookup,
        n: 3,
      });
      const focusEventsOut: TimesViewFocusEvent[] = focus.map((entry) => {
        const set = resolvedSetById.get(entry.setId);
        return {
          setId: entry.setId,
          setName: set?.key ?? "", // key is stable; UI prefers the user-visible name below
          eventDistance: entry.eventDistance,
          eventStroke: entry.eventStroke,
          label: entry.label,
          secondsAway: entry.secondsAway,
          percentAway: entry.percentAway,
        };
      });
      // Overlay the user-visible `name` from the setRows query, since
      // resolvedSets carries `key` as a stable identifier but the UI shows
      // the human label ("USA Swimming").
      const setNameById = new Map(setRows.map((row) => [row.id, row.name]));
      for (const entry of focusEventsOut) {
        entry.setName = setNameById.get(entry.setId) ?? entry.setName;
      }

      // Per-set summary chip strip for this course.
      const setsOut: TimesViewSetSummary[] = [];
      for (const set of resolvedSets) {
        const ctx = perSetContext.get(set.id);
        const ageGroupToday = ctx?.ageGroupToday ?? null;
        setsOut.push({
          id: set.id,
          key: set.key,
          name: setNameById.get(set.id) ?? set.key,
          kind: set.kind,
          ageGroupKey: ageGroupToday?.key ?? null,
          ageGroupLabel:
            ageGroupToday !== null ? sexAgeGroupLabel(sex, ageGroupToday.label) : null,
          agingUp: ctx?.agingUp ?? null,
        });
      }

      courses.push({
        course,
        swimCount: rows.length,
        sets: setsOut,
        events,
        focusEvents: focusEventsOut,
      });
    }

    // Course order inside the response: by swimCount desc, then SCY/SCM/LCM.
    courses.sort((a, b) => {
      if (b.swimCount !== a.swimCount) return b.swimCount - a.swimCount;
      return COURSE_SORT[a.course] - COURSE_SORT[b.course];
    });

    const body: TimesViewResponse = {
      swimmer: {
        id: swimmerId,
        firstName,
        lastName,
        sex,
        ageTodayLabel:
          ageTodayLabel !== null ? sexAgeGroupLabel(sex, ageTodayLabel) : null,
      },
      defaultCourse,
      courses,
    };
    res.json(body);
  }),
);
