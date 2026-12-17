import { Router } from "express";
import { createHash } from "crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { desc } from "drizzle-orm";
import { z } from "zod";
import type {
  AcceptClaimBody,
  AcceptClaimResponse,
  ClaimPreviewResponse,
} from "@swim-app/shared";
import { AcceptClaimBodySchema } from "@swim-app/shared";
import { db } from "../db/client";
import {
  coachAuditLog,
  evaluationSessions,
  householdAuditLog,
  householdMembers,
  profiles,
  swimmerClaimLinks,
  swimmers,
} from "../db/schema";
import { requireUser } from "../middleware/requireUser";
import { requireParent } from "../middleware/requireParent";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";

export const claimRouter = Router();

const TokenParamsSchema = z.object({ token: z.string().min(1) });
type TokenParams = z.infer<typeof TokenParamsSchema>;

class ClaimError extends Error {
  constructor(
    public readonly httpStatus: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

// GET /claim/:token — public preview. Resolves the token to the swimmer
// with coarse birth precision (YYYY-MM, same as the coach meet-detail
// picker) and the coach's first name. When the link is not pending
// (expired / revoked / already accepted), the preview fields are null and
// the status alone drives the UI.
claimRouter.get(
  "/:token",
  validate({ params: TokenParamsSchema }),
  asyncHandler(async (req, res) => {
    const { token } = req.params as unknown as TokenParams;
    const hash = hashToken(token);

    const rows = await db
      .select({
        id: swimmerClaimLinks.id,
        swimmerId: swimmerClaimLinks.swimmerId,
        acceptedAt: swimmerClaimLinks.acceptedAt,
        revokedAt: swimmerClaimLinks.revokedAt,
        expiresAt: swimmerClaimLinks.expiresAt,
        createdBy: swimmerClaimLinks.createdBy,
        swimmerFirstName: swimmers.firstName,
        swimmerBirthDate: swimmers.birthDate,
        swimmerHouseholdId: swimmers.householdId,
      })
      .from(swimmerClaimLinks)
      .innerJoin(swimmers, eq(swimmers.id, swimmerClaimLinks.swimmerId))
      .where(eq(swimmerClaimLinks.tokenHash, hash))
      .limit(1);

    const row = rows[0];
    if (!row) {
      res.status(404).json({ error: "Claim link not found" });
      return;
    }

    let status: ClaimPreviewResponse["status"];
    if (row.acceptedAt) status = "accepted";
    else if (row.revokedAt) status = "revoked";
    else if (row.expiresAt < new Date()) status = "expired";
    else if (row.swimmerHouseholdId !== null) {
      // Edge case: the swimmer was linked out-of-band (direct link). The
      // token row would normally be revoked by the merge / link flow, but
      // the DB check only forbids the NOT (revoked AND accepted) pair —
      // this double-check keeps the preview honest if a code path forgets.
      status = "accepted";
    } else {
      status = "pending";
    }

    if (status !== "pending") {
      const body: ClaimPreviewResponse = {
        status,
        swimmerFirstName: null,
        birthMonthYear: null,
        coachFirstName: null,
        lastEvaluatedAt: null,
      };
      res.json(body);
      return;
    }

    const coachRows = await db
      .select({ fullName: profiles.fullName })
      .from(profiles)
      .where(eq(profiles.id, row.createdBy))
      .limit(1);
    const coachFullName = coachRows[0]?.fullName ?? null;
    const coachFirstName = coachFullName
      ? (coachFullName.trim().split(/\s+/)[0] ?? null)
      : null;

    const lastEvalRows = await db
      .select({ sessionDate: evaluationSessions.sessionDate })
      .from(evaluationSessions)
      .where(eq(evaluationSessions.swimmerId, row.swimmerId))
      .orderBy(desc(evaluationSessions.sessionDate))
      .limit(1);

    const body: ClaimPreviewResponse = {
      status,
      swimmerFirstName: row.swimmerFirstName,
      birthMonthYear: row.swimmerBirthDate.slice(0, 7),
      coachFirstName,
      lastEvaluatedAt: lastEvalRows[0]?.sessionDate ?? null,
    };
    res.json(body);
  }),
);

// POST /claim/:token/accept — parent accepts the link. Must be signed in
// (requireUser + requireParent; coaches cannot accept their own links).
// Guardian consent is required by the body schema (`guardianConfirmed:
// true` literal). `makePublic` is owner-only; managers are accepted but
// the flag is ignored, viewers are rejected outright.
claimRouter.post(
  "/:token/accept",
  requireUser,
  requireParent,
  validate({ params: TokenParamsSchema, body: AcceptClaimBodySchema }),
  asyncHandler(async (req, res) => {
    const { token } = req.params as unknown as TokenParams;
    const body = req.body as AcceptClaimBody;
    const hash = hashToken(token);
    const now = new Date();
    const callerId = req.profile.id;

    let outcome: AcceptClaimResponse | undefined;

    try {
      await db.transaction(async (tx) => {
        const linkRows = await tx
          .select({
            id: swimmerClaimLinks.id,
            swimmerId: swimmerClaimLinks.swimmerId,
            createdBy: swimmerClaimLinks.createdBy,
            acceptedAt: swimmerClaimLinks.acceptedAt,
            revokedAt: swimmerClaimLinks.revokedAt,
            expiresAt: swimmerClaimLinks.expiresAt,
          })
          .from(swimmerClaimLinks)
          .where(eq(swimmerClaimLinks.tokenHash, hash))
          .limit(1);
        const link = linkRows[0];
        if (!link) throw new ClaimError(404, "not_found", "Claim link not found");
        if (link.acceptedAt)
          throw new ClaimError(409, "already_used", "This claim link has already been used.");
        if (link.revokedAt)
          throw new ClaimError(409, "revoked", "This claim link has been revoked.");
        if (link.expiresAt < now)
          throw new ClaimError(409, "expired", "This claim link has expired.");

        // Row-lock the swimmer so a parallel link / merge is serialized
        // against this accept.
        const swimmerRows = await tx
          .select({
            id: swimmers.id,
            householdId: swimmers.householdId,
            archivedAt: swimmers.archivedAt,
          })
          .from(swimmers)
          .where(eq(swimmers.id, link.swimmerId))
          .for("update")
          .limit(1);
        const swimmer = swimmerRows[0];
        if (!swimmer) throw new ClaimError(404, "not_found", "Swimmer not found");
        if (swimmer.archivedAt !== null)
          throw new ClaimError(409, "already_linked", "This swimmer is no longer claimable.");
        if (swimmer.householdId !== null)
          throw new ClaimError(409, "already_linked", "This swimmer already belongs to a family.");

        // Caller's household + role. Owner / manager can accept; viewer
        // cannot. Matches the household-swimmer creation rule used by
        // swimmers.ts (ADR 017 / accounts.md).
        const memberRows = await tx
          .select({
            householdId: householdMembers.householdId,
            role: householdMembers.role,
          })
          .from(householdMembers)
          .where(eq(householdMembers.profileId, callerId))
          .limit(1);
        const member = memberRows[0];
        if (!member) throw new ClaimError(409, "no_household", "Your account does not have a household.");
        if (member.role === "viewer")
          throw new ClaimError(403, "role_forbidden", "Viewers cannot accept a swimmer into a household.");

        // CAS: atomically claim the link. Concurrent accepts resolve to
        // exactly one success — the second attempt's UPDATE matches no
        // rows and throws below.
        const claimed = await tx
          .update(swimmerClaimLinks)
          .set({
            acceptedAt: now,
            acceptedBy: callerId,
            acceptedInto: member.householdId,
          })
          .where(
            and(
              eq(swimmerClaimLinks.id, link.id),
              isNull(swimmerClaimLinks.acceptedAt),
              isNull(swimmerClaimLinks.revokedAt),
              gt(swimmerClaimLinks.expiresAt, now),
            ),
          )
          .returning({ id: swimmerClaimLinks.id });
        if (!claimed[0])
          throw new ClaimError(409, "concurrent", "This claim link is no longer valid.");

        const canMakePublic = member.role === "owner" && body.makePublic === true;
        await tx
          .update(swimmers)
          .set({
            householdId: member.householdId,
            coachCreatedBy: null,
            ...(canMakePublic && {
              isPublic: true,
              publicConsentAt: now,
              publicConsentBy: callerId,
            }),
          })
          .where(eq(swimmers.id, swimmer.id));

        await tx.insert(coachAuditLog).values({
          coachId: link.createdBy,
          actorId: callerId,
          action: "coach_swimmer_claimed",
          targetSwimmerId: swimmer.id,
          payload: {
            swimmerId: swimmer.id,
            householdId: member.householdId,
            acceptedBy: callerId,
          },
        });
        await tx.insert(householdAuditLog).values({
          householdId: member.householdId,
          actorId: callerId,
          action: "swimmer_added_via_claim",
          targetSwimmerId: swimmer.id,
        });

        outcome = {
          swimmerId: swimmer.id,
          householdId: member.householdId,
        };
      });
    } catch (err) {
      if (err instanceof ClaimError) {
        res.status(err.httpStatus).json({ error: err.message, code: err.code });
        return;
      }
      throw err;
    }

    if (!outcome) throw new Error("claim accept committed without outcome");
    res.json(outcome);
  }),
);
