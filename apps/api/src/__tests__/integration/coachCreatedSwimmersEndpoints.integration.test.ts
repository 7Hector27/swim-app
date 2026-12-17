// ADR 038 Phase 2 — integration coverage for POST /coach/swimmers,
// POST /coach/swimmers/:id/link, and DELETE /coach/swimmers/:id.

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, sql } from "drizzle-orm";
import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  hardDeleteSwimmer,
  type TestUser,
} from "./helpers";
import {
  coachAuditLog,
  coachNotes,
  evaluationSessions,
  householdAuditLog,
  householdMembers,
  lessonEmailOutbox,
  leagueRegistrations,
  meetSwims,
  profiles,
  skillRatings,
  swimmerClaimLinks,
  swimmerClubs,
  swimmers,
} from "../../db/schema";

const logger = pino({ level: "silent" });
const app = createApp(logger);

const createdSwimmerIds = new Set<string>();

async function makeCoach(userId: string): Promise<void> {
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, userId));
}

async function cleanupLinkOutboxForHousehold(householdId: string): Promise<void> {
  await adminDb()
    .delete(lessonEmailOutbox)
    .where(
      and(
        eq(lessonEmailOutbox.event, "coach_linked_swimmer"),
        eq(lessonEmailOutbox.householdId, householdId),
      ),
    );
}

async function cleanupCoachAuditForCoach(coachId: string): Promise<void> {
  await adminDb().delete(coachAuditLog).where(eq(coachAuditLog.coachId, coachId));
}

async function clearSwimmerAuditLogs(swimmerId: string): Promise<void> {
  // Both coach- and household-scoped audit tables FK swimmers.id with
  // ON DELETE RESTRICT. Phase 2 create / link paths may write rows into
  // both; clear them so hardDeleteSwimmer can land.
  await adminDb().delete(householdAuditLog).where(eq(householdAuditLog.targetSwimmerId, swimmerId));
  await adminDb().delete(coachAuditLog).where(eq(coachAuditLog.targetSwimmerId, swimmerId));
}

afterEach(async () => {
  for (const swimmerId of createdSwimmerIds) {
    await clearSwimmerAuditLogs(swimmerId).catch(() => undefined);
    await hardDeleteSwimmer(swimmerId).catch(() => undefined);
  }
  createdSwimmerIds.clear();
});

afterAll(async () => {
  await closeAdminDb();
});

let coach: TestUser;
let otherCoach: TestUser;
let parent: TestUser;

beforeAll(async () => {
  coach = await createTestUser("adr038-ep-coach");
  await makeCoach(coach.userId);
  otherCoach = await createTestUser("adr038-ep-coach2");
  await makeCoach(otherCoach.userId);
  parent = await createTestUser("adr038-ep-parent");
});

afterAll(async () => {
  await cleanupCoachAuditForCoach(coach.userId).catch(() => undefined);
  await cleanupCoachAuditForCoach(otherCoach.userId).catch(() => undefined);
  if (coach) await coach.cleanup();
  if (otherCoach) await otherCoach.cleanup();
  if (parent) await parent.cleanup();
});

const validCreateBody = () => ({
  firstName: "Avery",
  lastName: "Coachcreated",
  birthDate: "2015-04-04",
  sex: "female" as const,
});

// ── POST /coach/swimmers ─────────────────────────────────────────────────────

describe("POST /coach/swimmers", () => {
  it("creates an unlinked swimmer and writes coach_swimmer_created audit", async () => {
    const res = await request(app)
      .post("/coach/swimmers")
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send(validCreateBody());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      firstName: "Avery",
      lastName: "Coachcreated",
      birthDate: "2015-04-04",
      sex: "female",
      householdId: null,
    });
    const id = res.body.id as string;
    createdSwimmerIds.add(id);

    const [swimmerRow] = await adminDb()
      .select({
        householdId: swimmers.householdId,
        coachCreatedBy: swimmers.coachCreatedBy,
        isPublic: swimmers.isPublic,
      })
      .from(swimmers)
      .where(eq(swimmers.id, id));
    expect(swimmerRow?.householdId).toBeNull();
    expect(swimmerRow?.coachCreatedBy).toBe(coach.userId);
    expect(swimmerRow?.isPublic).toBe(false);

    const auditRows = await adminDb()
      .select({ action: coachAuditLog.action, targetSwimmerId: coachAuditLog.targetSwimmerId })
      .from(coachAuditLog)
      .where(eq(coachAuditLog.targetSwimmerId, id));
    expect(auditRows).toContainEqual({
      action: "coach_swimmer_created",
      targetSwimmerId: id,
    });
  });

  it("rejects parents (403)", async () => {
    const res = await request(app)
      .post("/coach/swimmers")
      .set("Authorization", `Bearer ${parent.accessToken}`)
      .send(validCreateBody());
    expect(res.status).toBe(403);
  });

  it("rejects unauthenticated callers (401)", async () => {
    const res = await request(app).post("/coach/swimmers").send(validCreateBody());
    expect(res.status).toBe(401);
  });

  it("422s a malformed body", async () => {
    const res = await request(app)
      .post("/coach/swimmers")
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ firstName: "x" });
    expect(res.status).toBe(422);
  });
});

// ── POST /coach/swimmers/:id/link ────────────────────────────────────────────

describe("POST /coach/swimmers/:id/link", () => {
  async function createUnlinkedForTest(): Promise<string> {
    const res = await request(app)
      .post("/coach/swimmers")
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send(validCreateBody());
    const id = res.body.id as string;
    createdSwimmerIds.add(id);
    return id;
  }

  it("moves the swimmer into the household, pairs audit rows, and queues the email", async () => {
    const id = await createUnlinkedForTest();

    const res = await request(app)
      .post(`/coach/swimmers/${id}/link`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ householdId: parent.householdId });
    expect(res.status).toBe(204);

    const [swimmerRow] = await adminDb()
      .select({
        householdId: swimmers.householdId,
        coachCreatedBy: swimmers.coachCreatedBy,
      })
      .from(swimmers)
      .where(eq(swimmers.id, id));
    expect(swimmerRow?.householdId).toBe(parent.householdId);
    expect(swimmerRow?.coachCreatedBy).toBeNull();

    const coachAudit = await adminDb()
      .select({ action: coachAuditLog.action })
      .from(coachAuditLog)
      .where(eq(coachAuditLog.targetSwimmerId, id));
    expect(coachAudit.map((row) => row.action)).toContain("coach_swimmer_linked");

    const householdAudit = await adminDb()
      .select({ action: householdAuditLog.action })
      .from(householdAuditLog)
      .where(eq(householdAuditLog.targetSwimmerId, id));
    expect(householdAudit.map((row) => row.action)).toContain("swimmer_added_by_coach_link");

    // Outbox row: household-scoped, owner recipient, payload first-name only.
    const outboxRows = await adminDb()
      .select({
        event: lessonEmailOutbox.event,
        householdId: lessonEmailOutbox.householdId,
        recipientProfileIds: lessonEmailOutbox.recipientProfileIds,
        status: lessonEmailOutbox.status,
        payload: lessonEmailOutbox.payload,
        lessonId: lessonEmailOutbox.lessonId,
        batchId: lessonEmailOutbox.batchId,
        bulkCancellationId: lessonEmailOutbox.bulkCancellationId,
      })
      .from(lessonEmailOutbox)
      .where(
        and(
          eq(lessonEmailOutbox.event, "coach_linked_swimmer"),
          eq(lessonEmailOutbox.householdId, parent.householdId),
        ),
      );
    expect(outboxRows.length).toBe(1);
    const row = outboxRows[0]!;
    expect(row.lessonId).toBeNull();
    expect(row.batchId).toBeNull();
    expect(row.bulkCancellationId).toBeNull();
    expect(row.status).toBe("pending");
    expect(row.recipientProfileIds).toEqual([parent.userId]);
    const payload = row.payload as {
      kind: string;
      swimmerFirstName: string;
      householdName: string;
    };
    expect(payload.kind).toBe("coach_linked_swimmer");
    expect(payload.swimmerFirstName).toBe("Avery");
    // Content rule: no last name anywhere in the payload.
    expect(JSON.stringify(payload)).not.toContain("Coachcreated");

    await cleanupLinkOutboxForHousehold(parent.householdId);
  });

  it("rejects linking a swimmer that is already linked (409)", async () => {
    const id = await createUnlinkedForTest();

    const first = await request(app)
      .post(`/coach/swimmers/${id}/link`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ householdId: parent.householdId });
    expect(first.status).toBe(204);

    const second = await request(app)
      .post(`/coach/swimmers/${id}/link`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ householdId: parent.householdId });
    expect(second.status).toBe(409);

    await cleanupLinkOutboxForHousehold(parent.householdId);
  });

  it("422s an unknown household id", async () => {
    const id = await createUnlinkedForTest();
    const res = await request(app)
      .post(`/coach/swimmers/${id}/link`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ householdId: "00000000-0000-0000-0000-000000000000" });
    expect(res.status).toBe(422);
    expect(res.body?.error).toBe("household_not_found");
  });

  it("rejects parents (403)", async () => {
    const id = await createUnlinkedForTest();
    const res = await request(app)
      .post(`/coach/swimmers/${id}/link`)
      .set("Authorization", `Bearer ${parent.accessToken}`)
      .send({ householdId: parent.householdId });
    expect(res.status).toBe(403);
  });
});

// ── DELETE /coach/swimmers/:id ───────────────────────────────────────────────

describe("DELETE /coach/swimmers/:id", () => {
  async function createUnlinkedForTest(): Promise<string> {
    const res = await request(app)
      .post("/coach/swimmers")
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send(validCreateBody());
    const id = res.body.id as string;
    createdSwimmerIds.add(id);
    return id;
  }

  it("hard-deletes the swimmer and every child row in one transaction", async () => {
    const id = await createUnlinkedForTest();

    // Seed children so the delete has something to remove.
    const sessionRows = await adminDb()
      .insert(evaluationSessions)
      .values({
        swimmerId: id,
        coachId: coach.userId,
        screenSlug: "freestyle",
        sessionDate: "2026-01-01",
        context: "drill",
      })
      .returning({ id: evaluationSessions.id });
    const sessionId = sessionRows[0]!.id;
    await adminDb().insert(coachNotes).values({
      swimmerId: id,
      body: "n",
      createdBy: coach.userId,
    });
    await adminDb().insert(meetSwims).values({
      swimmerId: id,
      swimType: "practice",
      eventDistance: 50,
      eventStroke: "free",
      course: "scy",
      swumOn: "2026-01-02",
      timeHundredths: 3500,
      createdBy: coach.userId,
    });
    await adminDb().insert(leagueRegistrations).values({
      swimmerId: id,
      league: "summer_league",
      seasonStartYear: 2025,
      registeredOn: "2025-06-01",
    });
    await adminDb().insert(swimmerClubs).values({
      swimmerId: id,
      otherClubName: "Scratch Pad",
    });

    const res = await request(app)
      .delete(`/coach/swimmers/${id}`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(204);

    const [swimmerCount] = await adminDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(swimmers)
      .where(eq(swimmers.id, id));
    expect(swimmerCount?.n).toBe(0);
    const [sessionCount] = await adminDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(evaluationSessions)
      .where(eq(evaluationSessions.id, sessionId));
    expect(sessionCount?.n).toBe(0);
    const [notesCount] = await adminDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(coachNotes)
      .where(eq(coachNotes.swimmerId, id));
    expect(notesCount?.n).toBe(0);
    const [meetsCount] = await adminDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(meetSwims)
      .where(eq(meetSwims.swimmerId, id));
    expect(meetsCount?.n).toBe(0);
    const [leaguesCount] = await adminDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(leagueRegistrations)
      .where(eq(leagueRegistrations.swimmerId, id));
    expect(leaguesCount?.n).toBe(0);
    const [clubsCount] = await adminDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(swimmerClubs)
      .where(eq(swimmerClubs.swimmerId, id));
    expect(clubsCount?.n).toBe(0);
    const [claimCount] = await adminDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(swimmerClaimLinks)
      .where(eq(swimmerClaimLinks.swimmerId, id));
    expect(claimCount?.n).toBe(0);

    // Audit row: no targetSwimmerId (the row outlives the swimmer), ids +
    // counts only in the payload, and it must not contain names or birthdate.
    const auditRows = await adminDb()
      .select({
        action: coachAuditLog.action,
        targetSwimmerId: coachAuditLog.targetSwimmerId,
        payload: coachAuditLog.payload,
      })
      .from(coachAuditLog)
      .where(eq(coachAuditLog.coachId, coach.userId));
    const deleteAudit = auditRows.find((row) => row.action === "coach_swimmer_hard_deleted");
    expect(deleteAudit).toBeDefined();
    expect(deleteAudit?.targetSwimmerId).toBeNull();
    const payload = deleteAudit?.payload as {
      swimmerId: string;
      counts: Record<string, number>;
    };
    expect(payload.swimmerId).toBe(id);
    expect(payload.counts.evaluationSessions).toBe(1);
    expect(payload.counts.coachNotes).toBe(1);
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain("Avery");
    expect(serialized).not.toContain("Coachcreated");
    expect(serialized).not.toContain("2015-04-04");

    // Swimmer id is already gone; drop it from the cleanup set so afterEach
    // doesn't try to re-delete the (already deleted) row.
    createdSwimmerIds.delete(id);
  });

  it("rejects a linked swimmer with 422 swimmer_linked", async () => {
    const id = await createUnlinkedForTest();
    const linkRes = await request(app)
      .post(`/coach/swimmers/${id}/link`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ householdId: parent.householdId });
    expect(linkRes.status).toBe(204);

    const res = await request(app)
      .delete(`/coach/swimmers/${id}`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(422);
    expect(res.body?.error).toBe("swimmer_linked");

    // Swimmer still present and still linked.
    const [row] = await adminDb()
      .select({ householdId: swimmers.householdId })
      .from(swimmers)
      .where(eq(swimmers.id, id));
    expect(row?.householdId).toBe(parent.householdId);

    await cleanupLinkOutboxForHousehold(parent.householdId);
  });

  it("rejects parents (403)", async () => {
    const id = await createUnlinkedForTest();
    const res = await request(app)
      .delete(`/coach/swimmers/${id}`)
      .set("Authorization", `Bearer ${parent.accessToken}`);
    expect(res.status).toBe(403);
    // Swimmer should still exist.
    const [swimmerCount] = await adminDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(swimmers)
      .where(eq(swimmers.id, id));
    expect(swimmerCount?.n).toBe(1);
  });

  it("404s an unknown swimmer id", async () => {
    const res = await request(app)
      .delete(`/coach/swimmers/00000000-0000-0000-0000-000000000000`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(404);
  });
});

// Suppress "unused" error by referencing householdMembers (used indirectly by
// outbox writer). Without this the importer thinks householdMembers is dead.
void householdMembers;
void skillRatings;
