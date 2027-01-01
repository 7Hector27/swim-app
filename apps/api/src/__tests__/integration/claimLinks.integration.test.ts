// ADR 038 Phase 3 — integration coverage for coach claim-link endpoints
// and parent-side accept flow.
//
// Covers:
// - POST   /coach/swimmers/:id/claim-link  (generate; revokes any old live
//          link in the same transaction; audit row written)
// - DELETE /coach/swimmers/:id/claim-link/:linkId  (revoke)
// - GET    /claim/:token  (public preview)
// - POST   /claim/:token/accept  (parent accepts; owner/manager allowed,
//          viewer rejected; single-use CAS; expired / revoked rejected)

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray, sql } from "drizzle-orm";
import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  createTestUserInHousehold,
  hardDeleteSwimmer,
  type TestUser,
} from "./helpers";
import {
  coachAuditLog,
  householdAuditLog,
  lessonEmailOutbox,
  profiles,
  swimmerClaimLinks,
  swimmers,
} from "../../db/schema";

const logger = pino({ level: "silent" });
const app = createApp(logger);

const createdSwimmerIds = new Set<string>();

async function makeCoach(userId: string): Promise<void> {
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, userId));
}

async function clearSwimmerAuditLogs(swimmerId: string): Promise<void> {
  await adminDb()
    .delete(householdAuditLog)
    .where(eq(householdAuditLog.targetSwimmerId, swimmerId));
  await adminDb()
    .delete(coachAuditLog)
    .where(eq(coachAuditLog.targetSwimmerId, swimmerId));
}

async function cleanupClaimLinksForSwimmer(swimmerId: string): Promise<void> {
  await adminDb().delete(swimmerClaimLinks).where(eq(swimmerClaimLinks.swimmerId, swimmerId));
}

async function cleanupCoachAuditForCoach(coachId: string): Promise<void> {
  await adminDb().delete(coachAuditLog).where(eq(coachAuditLog.coachId, coachId));
}

async function cleanupLinkOutboxForHouseholds(householdIds: string[]): Promise<void> {
  if (householdIds.length === 0) return;
  await adminDb()
    .delete(lessonEmailOutbox)
    .where(
      and(
        eq(lessonEmailOutbox.event, "coach_linked_swimmer"),
        inArray(lessonEmailOutbox.householdId, householdIds),
      ),
    );
}

async function createUnlinkedSwimmer(coachAccessToken: string): Promise<string> {
  const res = await request(app)
    .post("/coach/swimmers")
    .set("Authorization", `Bearer ${coachAccessToken}`)
    .send({
      firstName: "Claimee",
      lastName: "Phase3",
      birthDate: "2015-03-03",
      sex: "female" as const,
    });
  if (res.status !== 201) {
    throw new Error(`createUnlinkedSwimmer failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const id = res.body.id as string;
  createdSwimmerIds.add(id);
  return id;
}

function tokenFromUrl(url: string): string {
  return url.split("/claim/")[1]!;
}

afterEach(async () => {
  for (const swimmerId of createdSwimmerIds) {
    await cleanupClaimLinksForSwimmer(swimmerId).catch(() => undefined);
    await clearSwimmerAuditLogs(swimmerId).catch(() => undefined);
    await hardDeleteSwimmer(swimmerId).catch(() => undefined);
  }
  createdSwimmerIds.clear();
});

let coach: TestUser;
let parentOwner: TestUser;
let parentOwner2: TestUser;

beforeAll(async () => {
  coach = await createTestUser("adr038-claim-coach");
  await makeCoach(coach.userId);
  parentOwner = await createTestUser("adr038-claim-parent");
  parentOwner2 = await createTestUser("adr038-claim-parent2");
});

afterAll(async () => {
  await cleanupCoachAuditForCoach(coach.userId).catch(() => undefined);
  // Link emails pin households via RESTRICT; drain them before cleanup
  // tries to drop the test parents' households.
  await cleanupLinkOutboxForHouseholds([
    parentOwner.householdId,
    parentOwner2.householdId,
  ]).catch(() => undefined);
  if (coach) await coach.cleanup();
  if (parentOwner) await parentOwner.cleanup();
  if (parentOwner2) await parentOwner2.cleanup();
  await closeAdminDb();
});

// ── POST /coach/swimmers/:id/claim-link ──────────────────────────────────────

describe("POST /coach/swimmers/:id/claim-link", () => {
  it("mints a link with a raw token URL and SHA-256-hashed storage", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);

    const res = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(201);
    expect(typeof res.body.id).toBe("string");
    expect(typeof res.body.url).toBe("string");
    expect(res.body.url as string).toContain("/claim/");

    const raw = tokenFromUrl(res.body.url as string);
    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/);

    const rows = await adminDb()
      .select({
        tokenHash: swimmerClaimLinks.tokenHash,
        swimmerId: swimmerClaimLinks.swimmerId,
        createdBy: swimmerClaimLinks.createdBy,
      })
      .from(swimmerClaimLinks)
      .where(eq(swimmerClaimLinks.id, res.body.id as string));
    expect(rows[0]!.tokenHash).not.toBe(raw);
    expect(rows[0]!.tokenHash).toHaveLength(64);
    expect(rows[0]!.swimmerId).toBe(swimmerId);
    expect(rows[0]!.createdBy).toBe(coach.userId);

    const auditRows = await adminDb()
      .select({ action: coachAuditLog.action })
      .from(coachAuditLog)
      .where(eq(coachAuditLog.targetSwimmerId, swimmerId));
    expect(auditRows.map((row) => row.action)).toContain("coach_swimmer_claim_link_created");
  });

  it("regenerating a link revokes the previous one in the same transaction", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);

    const first = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(first.status).toBe(201);
    const firstToken = tokenFromUrl(first.body.url as string);
    const firstId = first.body.id as string;

    const second = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(second.status).toBe(201);

    // Old token is now revoked; parent preview surfaces that.
    const previewRes = await request(app).get(`/claim/${firstToken}`);
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.status).toBe("revoked");

    // Accept on the old token rejects as revoked.
    const acceptRes = await request(app)
      .post(`/claim/${firstToken}/accept`)
      .set("Authorization", `Bearer ${parentOwner.accessToken}`)
      .send({ guardianConfirmed: true });
    expect(acceptRes.status).toBe(409);
    expect(acceptRes.body.code).toBe("revoked");

    // Partial-unique enforced: only one live link per swimmer.
    const [liveCount] = await adminDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(swimmerClaimLinks)
      .where(
        sql`${swimmerClaimLinks.swimmerId} = ${swimmerId} AND ${swimmerClaimLinks.revokedAt} IS NULL AND ${swimmerClaimLinks.acceptedAt} IS NULL`,
      );
    expect(liveCount?.n).toBe(1);

    const [oldRow] = await adminDb()
      .select({ revokedAt: swimmerClaimLinks.revokedAt })
      .from(swimmerClaimLinks)
      .where(eq(swimmerClaimLinks.id, firstId));
    expect(oldRow?.revokedAt).not.toBeNull();
  });

  it("422s a claim-link request against a linked swimmer", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const linkRes = await request(app)
      .post(`/coach/swimmers/${swimmerId}/link`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ householdId: parentOwner.householdId });
    expect(linkRes.status).toBe(204);

    const res = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(422);
    expect(res.body?.error).toBe("swimmer_linked");

    await cleanupLinkOutboxForHouseholds([parentOwner.householdId]);
  });

  it("direct link revokes any live claim link in the same transaction", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const gen = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(gen.status).toBe(201);
    const linkId = gen.body.id as string;
    const token = tokenFromUrl(gen.body.url as string);

    const linkRes = await request(app)
      .post(`/coach/swimmers/${swimmerId}/link`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ householdId: parentOwner.householdId });
    expect(linkRes.status).toBe(204);

    // The claim link row is now revoked.
    const [row] = await adminDb()
      .select({
        revokedAt: swimmerClaimLinks.revokedAt,
        acceptedAt: swimmerClaimLinks.acceptedAt,
      })
      .from(swimmerClaimLinks)
      .where(eq(swimmerClaimLinks.id, linkId));
    expect(row?.revokedAt).not.toBeNull();
    expect(row?.acceptedAt).toBeNull();

    // The public preview surfaces the revoked status.
    const previewRes = await request(app).get(`/claim/${token}`);
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.status).toBe("revoked");

    await cleanupLinkOutboxForHouseholds([parentOwner.householdId]);
  });

  it("rejects parents (403)", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const res = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${parentOwner.accessToken}`);
    expect(res.status).toBe(403);
  });
});

// ── DELETE /coach/swimmers/:id/claim-link/:linkId ────────────────────────────

describe("DELETE /coach/swimmers/:id/claim-link/:linkId", () => {
  it("revokes a live link and writes the audit row", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const gen = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(gen.status).toBe(201);
    const linkId = gen.body.id as string;

    const del = await request(app)
      .delete(`/coach/swimmers/${swimmerId}/claim-link/${linkId}`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(del.status).toBe(204);

    const [row] = await adminDb()
      .select({ revokedAt: swimmerClaimLinks.revokedAt })
      .from(swimmerClaimLinks)
      .where(eq(swimmerClaimLinks.id, linkId));
    expect(row?.revokedAt).not.toBeNull();

    const auditRows = await adminDb()
      .select({ action: coachAuditLog.action })
      .from(coachAuditLog)
      .where(eq(coachAuditLog.targetSwimmerId, swimmerId));
    expect(auditRows.map((row) => row.action)).toContain("coach_swimmer_claim_link_revoked");
  });

  it("404s an already-revoked link", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const gen = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    const linkId = gen.body.id as string;
    await request(app)
      .delete(`/coach/swimmers/${swimmerId}/claim-link/${linkId}`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    const second = await request(app)
      .delete(`/coach/swimmers/${swimmerId}/claim-link/${linkId}`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(second.status).toBe(404);
  });
});

// ── GET /claim/:token ────────────────────────────────────────────────────────

describe("GET /claim/:token", () => {
  it("returns a pending preview with first name, YYYY-MM birth, coach first name", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const gen = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    const token = tokenFromUrl(gen.body.url as string);

    const res = await request(app).get(`/claim/${token}`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("pending");
    expect(res.body.swimmerFirstName).toBe("Claimee");
    // Precision is month+year only — never the full birth date.
    expect(res.body.birthMonthYear).toBe("2015-03");
    expect(String(JSON.stringify(res.body))).not.toContain("2015-03-03");
    expect(typeof res.body.coachFirstName === "string" || res.body.coachFirstName === null).toBe(true);
  });

  it("returns expired status when the row has expired", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const gen = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    const token = tokenFromUrl(gen.body.url as string);

    await adminDb()
      .update(swimmerClaimLinks)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(swimmerClaimLinks.id, gen.body.id as string));

    const res = await request(app).get(`/claim/${token}`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("expired");
    expect(res.body.swimmerFirstName).toBeNull();
    expect(res.body.birthMonthYear).toBeNull();
  });

  it("returns 404 for unknown token", async () => {
    const res = await request(app).get(`/claim/${"X".repeat(43)}`);
    expect(res.status).toBe(404);
  });
});

// ── POST /claim/:token/accept ────────────────────────────────────────────────

describe("POST /claim/:token/accept", () => {
  it("moves the swimmer into the parent's household and pairs audit rows", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const gen = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    const token = tokenFromUrl(gen.body.url as string);

    const res = await request(app)
      .post(`/claim/${token}/accept`)
      .set("Authorization", `Bearer ${parentOwner.accessToken}`)
      .send({ guardianConfirmed: true });
    expect(res.status).toBe(200);
    expect(res.body.swimmerId).toBe(swimmerId);
    expect(res.body.householdId).toBe(parentOwner.householdId);

    // Swimmer moved; coach_created_by cleared; is_public stays false since
    // makePublic wasn't sent.
    const [row] = await adminDb()
      .select({
        householdId: swimmers.householdId,
        coachCreatedBy: swimmers.coachCreatedBy,
        isPublic: swimmers.isPublic,
      })
      .from(swimmers)
      .where(eq(swimmers.id, swimmerId));
    expect(row?.householdId).toBe(parentOwner.householdId);
    expect(row?.coachCreatedBy).toBeNull();
    expect(row?.isPublic).toBe(false);

    // Link row is now accepted; acceptedInto matches.
    const [linkRow] = await adminDb()
      .select({
        acceptedAt: swimmerClaimLinks.acceptedAt,
        acceptedBy: swimmerClaimLinks.acceptedBy,
        acceptedInto: swimmerClaimLinks.acceptedInto,
      })
      .from(swimmerClaimLinks)
      .where(eq(swimmerClaimLinks.id, gen.body.id as string));
    expect(linkRow?.acceptedAt).not.toBeNull();
    expect(linkRow?.acceptedBy).toBe(parentOwner.userId);
    expect(linkRow?.acceptedInto).toBe(parentOwner.householdId);

    // Paired audit rows (coach + household scope).
    const coachRows = await adminDb()
      .select({ action: coachAuditLog.action })
      .from(coachAuditLog)
      .where(eq(coachAuditLog.targetSwimmerId, swimmerId));
    expect(coachRows.map((row) => row.action)).toContain("coach_swimmer_claimed");
    const householdRows = await adminDb()
      .select({ action: householdAuditLog.action })
      .from(householdAuditLog)
      .where(eq(householdAuditLog.targetSwimmerId, swimmerId));
    expect(householdRows.map((row) => row.action)).toContain("swimmer_added_via_claim");
  });

  it("makes the swimmer public when owner opts in", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const gen = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    const token = tokenFromUrl(gen.body.url as string);

    const res = await request(app)
      .post(`/claim/${token}/accept`)
      .set("Authorization", `Bearer ${parentOwner.accessToken}`)
      .send({ guardianConfirmed: true, makePublic: true, consentAcknowledged: true });
    expect(res.status).toBe(200);

    const [row] = await adminDb()
      .select({
        isPublic: swimmers.isPublic,
        publicConsentBy: swimmers.publicConsentBy,
      })
      .from(swimmers)
      .where(eq(swimmers.id, swimmerId));
    expect(row?.isPublic).toBe(true);
    expect(row?.publicConsentBy).toBe(parentOwner.userId);
  });

  it("refuses makePublic without the consent tick, and leaves the link usable", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const gen = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    const token = tokenFromUrl(gen.body.url as string);
    const accept = (body: object) =>
      request(app)
        .post(`/claim/${token}/accept`)
        .set("Authorization", `Bearer ${parentOwner.accessToken}`)
        .send(body);

    const refused = await accept({ guardianConfirmed: true, makePublic: true });
    expect(refused.status).toBe(422);
    const readSwimmer = async () => {
      const [row] = await adminDb()
        .select({ isPublic: swimmers.isPublic, householdId: swimmers.householdId })
        .from(swimmers)
        .where(eq(swimmers.id, swimmerId));
      return row;
    };
    expect(await readSwimmer()).toEqual({ isPublic: false, householdId: null });

    expect((await accept({ guardianConfirmed: true })).status).toBe(200);
    expect(await readSwimmer()).toEqual({
      isPublic: false,
      householdId: parentOwner.householdId,
    });
  });

  it("ignores makePublic for a manager (owner-only flag)", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const gen = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    const token = tokenFromUrl(gen.body.url as string);

    const manager = await createTestUserInHousehold(
      "adr038-claim-manager",
      parentOwner.householdId,
      "manager",
    );
    try {
      const res = await request(app)
        .post(`/claim/${token}/accept`)
        .set("Authorization", `Bearer ${manager.accessToken}`)
        .send({ guardianConfirmed: true, makePublic: true, consentAcknowledged: true });
      expect(res.status).toBe(200);
      const [row] = await adminDb()
        .select({ isPublic: swimmers.isPublic })
        .from(swimmers)
        .where(eq(swimmers.id, swimmerId));
      expect(row?.isPublic).toBe(false);
    } finally {
      // swimmer_claim_links.accepted_by references profiles with ON DELETE
      // RESTRICT; drop the row before manager.cleanup() deletes the profile.
      await cleanupClaimLinksForSwimmer(swimmerId);
      await clearSwimmerAuditLogs(swimmerId);
      await hardDeleteSwimmer(swimmerId);
      createdSwimmerIds.delete(swimmerId);
      await manager.cleanup();
    }
  });

  it("rejects viewers with 403 and leaves the swimmer unlinked", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const gen = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    const token = tokenFromUrl(gen.body.url as string);

    const viewer = await createTestUserInHousehold(
      "adr038-claim-viewer",
      parentOwner.householdId,
      "viewer",
    );
    try {
      const res = await request(app)
        .post(`/claim/${token}/accept`)
        .set("Authorization", `Bearer ${viewer.accessToken}`)
        .send({ guardianConfirmed: true });
      expect(res.status).toBe(403);
      expect(res.body?.code).toBe("role_forbidden");
      const [row] = await adminDb()
        .select({ householdId: swimmers.householdId })
        .from(swimmers)
        .where(eq(swimmers.id, swimmerId));
      expect(row?.householdId).toBeNull();
    } finally {
      // Viewer never records accepted_by, but drain for parity with the
      // manager test so cleanup order is consistent.
      await cleanupClaimLinksForSwimmer(swimmerId);
      await clearSwimmerAuditLogs(swimmerId);
      await hardDeleteSwimmer(swimmerId);
      createdSwimmerIds.delete(swimmerId);
      await viewer.cleanup();
    }
  });

  it("second accept of the same token fails with 409 (single-use)", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const gen = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    const token = tokenFromUrl(gen.body.url as string);

    const first = await request(app)
      .post(`/claim/${token}/accept`)
      .set("Authorization", `Bearer ${parentOwner.accessToken}`)
      .send({ guardianConfirmed: true });
    expect(first.status).toBe(200);

    const second = await request(app)
      .post(`/claim/${token}/accept`)
      .set("Authorization", `Bearer ${parentOwner2.accessToken}`)
      .send({ guardianConfirmed: true });
    // Either already_used (the row is accepted) or already_linked (the
    // swimmer's household_id check fires first); both are 409.
    expect(second.status).toBe(409);
    expect(["already_used", "already_linked"]).toContain(second.body?.code);
  });

  it("two concurrent accepts resolve to exactly one 200 and one 409", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const gen = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    const token = tokenFromUrl(gen.body.url as string);

    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/claim/${token}/accept`)
        .set("Authorization", `Bearer ${parentOwner.accessToken}`)
        .send({ guardianConfirmed: true }),
      request(app)
        .post(`/claim/${token}/accept`)
        .set("Authorization", `Bearer ${parentOwner2.accessToken}`)
        .send({ guardianConfirmed: true }),
    ]);
    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 409]);
  });

  it("rejects an expired token with 409", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const gen = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    const token = tokenFromUrl(gen.body.url as string);

    await adminDb()
      .update(swimmerClaimLinks)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(swimmerClaimLinks.id, gen.body.id as string));

    const res = await request(app)
      .post(`/claim/${token}/accept`)
      .set("Authorization", `Bearer ${parentOwner.accessToken}`)
      .send({ guardianConfirmed: true });
    expect(res.status).toBe(409);
    expect(res.body?.code).toBe("expired");
  });

  it("accepting after a direct link returns 409 (link was revoked in the same transaction)", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const gen = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    const token = tokenFromUrl(gen.body.url as string);

    // Link the swimmer directly before the token is accepted. The link
    // handler revokes the live claim link inside its transaction, so
    // the subsequent accept hits the "revoked" branch — the revoke
    // runs before the swimmer-is-now-linked check at accept time.
    const linkRes = await request(app)
      .post(`/coach/swimmers/${swimmerId}/link`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ householdId: parentOwner.householdId });
    expect(linkRes.status).toBe(204);

    const res = await request(app)
      .post(`/claim/${token}/accept`)
      .set("Authorization", `Bearer ${parentOwner2.accessToken}`)
      .send({ guardianConfirmed: true });
    expect(res.status).toBe(409);
    expect(["revoked", "already_linked"]).toContain(res.body?.code);
  });

  it("422s a body without guardianConfirmed", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const gen = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    const token = tokenFromUrl(gen.body.url as string);

    const res = await request(app)
      .post(`/claim/${token}/accept`)
      .set("Authorization", `Bearer ${parentOwner.accessToken}`)
      .send({});
    expect(res.status).toBe(422);
  });

  it("401s an unauthenticated accept", async () => {
    const swimmerId = await createUnlinkedSwimmer(coach.accessToken);
    const gen = await request(app)
      .post(`/coach/swimmers/${swimmerId}/claim-link`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    const token = tokenFromUrl(gen.body.url as string);

    const res = await request(app)
      .post(`/claim/${token}/accept`)
      .send({ guardianConfirmed: true });
    expect(res.status).toBe(401);
  });
});
