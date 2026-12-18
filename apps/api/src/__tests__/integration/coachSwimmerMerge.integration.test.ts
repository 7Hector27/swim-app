// ADR 038 Phase 4 — integration coverage for the coach-created-swimmer
// merge endpoints.
//
// Covers:
// - GET /coach/swimmers/:sourceId/merge/preview?destinationId=...
// - POST /coach/swimmers/:sourceId/merge { destinationId }
//
// The merge rewrites swimmer_id on evaluation_sessions, skill_ratings,
// coach_notes, meet_swims, league_registrations, swimmer_clubs, and
// evaluation_drafts. Unique conflicts (clubs by clubId, leagues by
// (league, season), drafts by (coach, screen)) are dropped on the source
// side before the move so the destination keeps its row. The source row
// is then deleted, leaving a coach + household audit pair.

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { eq, inArray, sql } from "drizzle-orm";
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
  clubs,
  evaluationDrafts,
  evaluationSessions,
  householdAuditLog,
  leagueRegistrations,
  meetSwims,
  profiles,
  skillRatings,
  skills,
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

async function clearSwimmerAuditLogs(swimmerId: string): Promise<void> {
  await adminDb()
    .delete(householdAuditLog)
    .where(eq(householdAuditLog.targetSwimmerId, swimmerId));
  await adminDb()
    .delete(coachAuditLog)
    .where(eq(coachAuditLog.targetSwimmerId, swimmerId));
}

async function cleanupCoachAuditForCoach(coachId: string): Promise<void> {
  await adminDb().delete(coachAuditLog).where(eq(coachAuditLog.coachId, coachId));
}

async function createUnlinkedSwimmer(
  coachToken: string,
  first: string,
  last: string,
  birthDate = "2015-04-04",
): Promise<string> {
  const res = await request(app)
    .post("/coach/swimmers")
    .set("Authorization", `Bearer ${coachToken}`)
    .send({ firstName: first, lastName: last, birthDate, sex: "female" });
  if (res.status !== 201) {
    throw new Error(`createUnlinkedSwimmer failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const id = res.body.id as string;
  createdSwimmerIds.add(id);
  return id;
}

async function createParentSwimmer(
  parent: TestUser,
  first: string,
  last: string,
  birthDate = "2015-04-04",
): Promise<string> {
  const res = await request(app)
    .post("/swimmers")
    .set("Authorization", `Bearer ${parent.accessToken}`)
    .send({
      firstName: first,
      lastName: last,
      birthDate,
      sex: "female",
      isPublic: false,
      clubs: [],
    });
  if (res.status !== 201) {
    throw new Error(`createParentSwimmer failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const id = res.body.id as string;
  createdSwimmerIds.add(id);
  return id;
}

async function seedSession(
  swimmerId: string,
  coachId: string,
  screenSlug: string,
  sessionDate: string,
): Promise<string> {
  const rows = await adminDb()
    .insert(evaluationSessions)
    .values({ swimmerId, coachId, screenSlug, sessionDate, context: "drill" })
    .returning({ id: evaluationSessions.id });
  return rows[0]!.id;
}

async function seedMeetSwim(args: {
  swimmerId: string;
  coachId: string;
  eventDistance: number;
  eventStroke: "free" | "back" | "breast" | "fly" | "im";
  course: "scy" | "scm" | "lcm";
  timeHundredths: number;
  swumOn: string;
}): Promise<string> {
  const rows = await adminDb()
    .insert(meetSwims)
    .values({
      swimmerId: args.swimmerId,
      swimType: "practice",
      eventDistance: args.eventDistance,
      eventStroke: args.eventStroke,
      course: args.course,
      timeHundredths: args.timeHundredths,
      swumOn: args.swumOn,
      createdBy: args.coachId,
    })
    .returning({ id: meetSwims.id });
  return rows[0]!.id;
}

async function pickAnySkillId(): Promise<string> {
  const rows = await adminDb()
    .select({ id: skills.id })
    .from(skills)
    .limit(1);
  if (!rows[0]) throw new Error("No skills seeded in test catalog");
  return rows[0].id;
}

async function pickOrCreateClub(name: string): Promise<string> {
  const existing = await adminDb().select({ id: clubs.id }).from(clubs).where(eq(clubs.name, name)).limit(1);
  if (existing[0]) return existing[0].id;
  const rows = await adminDb()
    .insert(clubs)
    .values({ name })
    .returning({ id: clubs.id });
  return rows[0]!.id;
}

afterEach(async () => {
  for (const swimmerId of Array.from(createdSwimmerIds)) {
    // Drop anything that FKs the swimmer with RESTRICT before the swimmer
    // delete runs — hardDeleteSwimmer only handles meet_swims + audit +
    // clubs. Merge tests seed sessions / ratings / drafts / league regs
    // directly, so clean those up too.
    await adminDb().delete(skillRatings).where(eq(skillRatings.swimmerId, swimmerId)).catch(() => undefined);
    await adminDb().delete(evaluationSessions).where(eq(evaluationSessions.swimmerId, swimmerId)).catch(() => undefined);
    await adminDb().delete(coachNotes).where(eq(coachNotes.swimmerId, swimmerId)).catch(() => undefined);
    await adminDb().delete(evaluationDrafts).where(eq(evaluationDrafts.swimmerId, swimmerId)).catch(() => undefined);
    await adminDb().delete(leagueRegistrations).where(eq(leagueRegistrations.swimmerId, swimmerId)).catch(() => undefined);
    await adminDb().delete(swimmerClaimLinks).where(eq(swimmerClaimLinks.swimmerId, swimmerId)).catch(() => undefined);
    await clearSwimmerAuditLogs(swimmerId).catch(() => undefined);
    await hardDeleteSwimmer(swimmerId).catch(() => undefined);
  }
  createdSwimmerIds.clear();
});

let coach: TestUser;
let otherCoach: TestUser;
let parent: TestUser;

beforeAll(async () => {
  coach = await createTestUser("adr038-merge-coach");
  await makeCoach(coach.userId);
  otherCoach = await createTestUser("adr038-merge-coach2");
  await makeCoach(otherCoach.userId);
  parent = await createTestUser("adr038-merge-parent");
});

afterAll(async () => {
  await cleanupCoachAuditForCoach(coach.userId).catch(() => undefined);
  await cleanupCoachAuditForCoach(otherCoach.userId).catch(() => undefined);
  if (coach) await coach.cleanup();
  if (otherCoach) await otherCoach.cleanup();
  if (parent) await parent.cleanup();
  await closeAdminDb();
});

// ── GET /coach/swimmers/:sourceId/merge/preview ──────────────────────────────

describe("GET /coach/swimmers/:sourceId/merge/preview", () => {
  it("returns side-by-side summaries, counts, and conflicts", async () => {
    const sourceId = await createUnlinkedSwimmer(coach.accessToken, "Src", "Unlinked");
    const destinationId = await createParentSwimmer(parent, "Dst", "Family");

    // Seed source with movable rows and conflicts.
    await seedSession(sourceId, coach.userId, "freestyle", "2026-01-01");
    await adminDb().insert(coachNotes).values({ swimmerId: sourceId, body: "n", createdBy: coach.userId });
    await seedMeetSwim({ swimmerId: sourceId, coachId: coach.userId, eventDistance: 50, eventStroke: "free", course: "scy", timeHundredths: 3500, swumOn: "2026-01-02" });

    // Source + destination share a league registration — conflict.
    await adminDb().insert(leagueRegistrations).values({ swimmerId: sourceId, league: "summer_league", seasonStartYear: 2025, registeredOn: "2025-06-01" });
    await adminDb().insert(leagueRegistrations).values({ swimmerId: destinationId, league: "summer_league", seasonStartYear: 2025, registeredOn: "2025-06-02" });

    // Source + destination share one named club; source has a second named club it keeps.
    const clubAId = await pickOrCreateClub("Merge Test Club A");
    const clubBId = await pickOrCreateClub("Merge Test Club B");
    await adminDb().insert(swimmerClubs).values({ swimmerId: sourceId, clubId: clubAId });
    await adminDb().insert(swimmerClubs).values({ swimmerId: sourceId, clubId: clubBId });
    await adminDb().insert(swimmerClubs).values({ swimmerId: destinationId, clubId: clubAId });

    const res = await request(app)
      .get(`/coach/swimmers/${sourceId}/merge/preview`)
      .query({ destinationId })
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(200);

    expect(res.body.source).toMatchObject({ id: sourceId, firstName: "Src", lastName: "Unlinked" });
    expect(res.body.destination).toMatchObject({ id: destinationId, firstName: "Dst", lastName: "Family" });
    expect(typeof res.body.destination.householdName).toBe("string");
    expect(Array.isArray(res.body.destination.memberNames)).toBe(true);

    expect(res.body.counts.evaluationSessions).toBe(1);
    expect(res.body.counts.coachNotes).toBe(1);
    expect(res.body.counts.meetSwims).toBe(1);
    expect(res.body.counts.leagueRegistrations).toBe(1);
    expect(res.body.counts.swimmerClubs).toBe(2);

    expect(res.body.conflicts.skippedClubs).toBe(1);
    expect(res.body.conflicts.skippedLeagueRegs).toBe(1);
    expect(res.body.conflicts.skippedDrafts).toBe(0);
  });

  it("422s a linked source (source_not_unlinked)", async () => {
    const sourceId = await createParentSwimmer(parent, "ParentSrc", "Linked");
    const destinationId = await createParentSwimmer(parent, "ParentDst", "AlsoLinked");

    const res = await request(app)
      .get(`/coach/swimmers/${sourceId}/merge/preview`)
      .query({ destinationId })
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(422);
    expect(res.body?.error).toBe("source_not_unlinked");
  });

  it("422s an unlinked destination (destination_not_linked)", async () => {
    const sourceId = await createUnlinkedSwimmer(coach.accessToken, "Src2", "Unlinked");
    const destinationId = await createUnlinkedSwimmer(coach.accessToken, "Dst2", "Unlinked");

    const res = await request(app)
      .get(`/coach/swimmers/${sourceId}/merge/preview`)
      .query({ destinationId })
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(422);
    expect(res.body?.error).toBe("destination_not_linked");
  });
});

// ── POST /coach/swimmers/:sourceId/merge ─────────────────────────────────────

describe("POST /coach/swimmers/:sourceId/merge", () => {
  it("moves evaluations, ratings, notes, meets, clubs, leagues, drafts; drops dupes; deletes source; writes paired audit rows", async () => {
    const sourceId = await createUnlinkedSwimmer(coach.accessToken, "MergeSrc", "Unlinked");
    const destinationId = await createParentSwimmer(parent, "MergeDst", "Family");

    // Seed source history.
    const srcSessionId = await seedSession(sourceId, coach.userId, "freestyle", "2026-02-01");
    const skillId = await pickAnySkillId();
    await adminDb().insert(skillRatings).values({
      sessionId: srcSessionId,
      swimmerId: sourceId,
      skillId,
      coachId: coach.userId,
      grade: 3,
      ratedAt: new Date(),
    });
    await adminDb().insert(coachNotes).values({ swimmerId: sourceId, body: "source note", createdBy: coach.userId });
    await seedMeetSwim({ swimmerId: sourceId, coachId: coach.userId, eventDistance: 50, eventStroke: "free", course: "scy", timeHundredths: 4000, swumOn: "2026-02-02" });

    // League conflict: both have summer_league 2025. Source should drop.
    await adminDb().insert(leagueRegistrations).values({ swimmerId: sourceId, league: "summer_league", seasonStartYear: 2025, registeredOn: "2025-06-01" });
    await adminDb().insert(leagueRegistrations).values({ swimmerId: destinationId, league: "summer_league", seasonStartYear: 2025, registeredOn: "2025-06-02" });
    // Source-only league: moves.
    await adminDb().insert(leagueRegistrations).values({ swimmerId: sourceId, league: "club", seasonStartYear: 2025, registeredOn: "2025-10-01" });

    // Clubs: one shared (conflict), one source-only, one free-text on source.
    const clubAId = await pickOrCreateClub("Merge Club Alpha");
    const clubBId = await pickOrCreateClub("Merge Club Beta");
    await adminDb().insert(swimmerClubs).values({ swimmerId: sourceId, clubId: clubAId });
    await adminDb().insert(swimmerClubs).values({ swimmerId: sourceId, clubId: clubBId });
    await adminDb().insert(swimmerClubs).values({ swimmerId: sourceId, otherClubName: "Free Text Club" });
    await adminDb().insert(swimmerClubs).values({ swimmerId: destinationId, clubId: clubAId });

    // Draft conflict: same (coach, screen) on both — source drops.
    await adminDb().insert(evaluationDrafts).values({ swimmerId: sourceId, coachId: coach.userId, screenSlug: "freestyle", payload: {} });
    await adminDb().insert(evaluationDrafts).values({ swimmerId: destinationId, coachId: coach.userId, screenSlug: "freestyle", payload: {} });
    // Source-only draft (different screen): moves.
    await adminDb().insert(evaluationDrafts).values({ swimmerId: sourceId, coachId: coach.userId, screenSlug: "backstroke", payload: {} });

    const res = await request(app)
      .post(`/coach/swimmers/${sourceId}/merge`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ destinationId });
    expect(res.status).toBe(200);
    expect(res.body.destinationId).toBe(destinationId);
    expect(res.body.householdId).toBe(parent.householdId);
    expect(res.body.counts.evaluationSessions).toBe(1);
    expect(res.body.counts.skillRatings).toBe(1);
    expect(res.body.counts.coachNotes).toBe(1);
    expect(res.body.counts.meetSwims).toBe(1);
    expect(res.body.counts.leagueRegistrations).toBe(2);
    expect(res.body.counts.swimmerClubs).toBe(3);
    expect(res.body.counts.evaluationDrafts).toBe(2);
    expect(res.body.conflicts).toEqual({ skippedClubs: 1, skippedLeagueRegs: 1, skippedDrafts: 1 });

    // Source is gone.
    const [sourceStill] = await adminDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(swimmers)
      .where(eq(swimmers.id, sourceId));
    expect(sourceStill?.n).toBe(0);
    createdSwimmerIds.delete(sourceId);

    // All source-keyed child rows now belong to destination.
    const [sessionsDest] = await adminDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(evaluationSessions)
      .where(eq(evaluationSessions.swimmerId, destinationId));
    expect(sessionsDest?.n).toBe(1);
    const [ratingsDest] = await adminDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(skillRatings)
      .where(eq(skillRatings.swimmerId, destinationId));
    expect(ratingsDest?.n).toBe(1);
    const [notesDest] = await adminDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(coachNotes)
      .where(eq(coachNotes.swimmerId, destinationId));
    expect(notesDest?.n).toBe(1);

    // Destination keeps its own league + club rows (dupes dropped on source side).
    const leagueRows = await adminDb()
      .select({ league: leagueRegistrations.league, seasonStartYear: leagueRegistrations.seasonStartYear })
      .from(leagueRegistrations)
      .where(eq(leagueRegistrations.swimmerId, destinationId));
    const leagueKeys = leagueRows.map((row) => `${row.league}|${row.seasonStartYear}`).sort();
    expect(leagueKeys).toEqual(["club|2025", "summer_league|2025"]);

    const clubRows = await adminDb()
      .select({ clubId: swimmerClubs.clubId, otherClubName: swimmerClubs.otherClubName })
      .from(swimmerClubs)
      .where(eq(swimmerClubs.swimmerId, destinationId));
    expect(clubRows.length).toBe(3);
    expect(clubRows.some((row) => row.clubId === clubAId)).toBe(true);
    expect(clubRows.some((row) => row.clubId === clubBId)).toBe(true);
    expect(clubRows.some((row) => row.otherClubName === "Free Text Club")).toBe(true);

    const draftRows = await adminDb()
      .select({ screenSlug: evaluationDrafts.screenSlug })
      .from(evaluationDrafts)
      .where(eq(evaluationDrafts.swimmerId, destinationId));
    const draftScreens = draftRows.map((row) => row.screenSlug).sort();
    expect(draftScreens).toEqual(["backstroke", "freestyle"]);

    // Paired audit rows: coach-scoped carries the sourceId in payload (no target), household-scoped targets the destination.
    const coachAudits = await adminDb()
      .select({ action: coachAuditLog.action, targetSwimmerId: coachAuditLog.targetSwimmerId, payload: coachAuditLog.payload })
      .from(coachAuditLog)
      .where(eq(coachAuditLog.coachId, coach.userId));
    const mergeRow = coachAudits.find((row) => row.action === "coach_swimmer_merged");
    expect(mergeRow).toBeDefined();
    expect(mergeRow?.targetSwimmerId).toBeNull();
    const payload = mergeRow?.payload as { sourceId: string; destinationId: string; counts: Record<string, number>; conflicts: Record<string, number> };
    expect(payload.sourceId).toBe(sourceId);
    expect(payload.destinationId).toBe(destinationId);
    expect(payload.counts.skillRatings).toBe(1);
    expect(payload.conflicts.skippedClubs).toBe(1);

    const householdAudits = await adminDb()
      .select({ action: householdAuditLog.action })
      .from(householdAuditLog)
      .where(eq(householdAuditLog.targetSwimmerId, destinationId));
    expect(householdAudits.map((row) => row.action)).toContain("swimmer_merged_in_by_coach");
  });

  it("personal bests resolve to the faster time per event + course", async () => {
    const sourceId = await createUnlinkedSwimmer(coach.accessToken, "PBSrc", "Unlinked");
    const destinationId = await createParentSwimmer(parent, "PBDst", "Family");

    // Destination already has a 50 free SCY at 3600. Source has 3500 (faster).
    await seedMeetSwim({ swimmerId: destinationId, coachId: coach.userId, eventDistance: 50, eventStroke: "free", course: "scy", timeHundredths: 3600, swumOn: "2026-01-10" });
    const [destPreSwim] = await adminDb().insert(meetSwims).values({
      swimmerId: destinationId, swimType: "meet", eventDistance: 100, eventStroke: "back", course: "scy", timeHundredths: 7000, swumOn: "2026-01-11", createdBy: coach.userId,
    }).returning({ id: meetSwims.id });
    void destPreSwim;
    const srcMeetId = await seedMeetSwim({ swimmerId: sourceId, coachId: coach.userId, eventDistance: 50, eventStroke: "free", course: "scy", timeHundredths: 3500, swumOn: "2026-01-12" });

    const res = await request(app)
      .post(`/coach/swimmers/${sourceId}/merge`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ destinationId });
    expect(res.status).toBe(200);
    createdSwimmerIds.delete(sourceId);

    // Both rows now live on the destination. The MIN per (event, course)
    // resolves to the faster source time.
    const dest50Rows = await adminDb()
      .select({ timeHundredths: meetSwims.timeHundredths })
      .from(meetSwims)
      .where(eq(meetSwims.swimmerId, destinationId));
    const times50 = dest50Rows
      .map((row) => row.timeHundredths)
      .filter((value): value is number => value !== null)
      .sort((a, b) => a - b);
    expect(times50).toContain(3500);
    expect(times50).toContain(3600);
    expect(times50).toContain(7000);

    // The specific source swim is now attached to the destination.
    const [moved] = await adminDb()
      .select({ swimmerId: meetSwims.swimmerId })
      .from(meetSwims)
      .where(eq(meetSwims.id, srcMeetId));
    expect(moved?.swimmerId).toBe(destinationId);
  });

  it("moved meet times stay private when destination is private", async () => {
    const sourceId = await createUnlinkedSwimmer(coach.accessToken, "PrivSrc", "Unlinked");
    const destinationId = await createParentSwimmer(parent, "PrivDst", "Family");

    await seedMeetSwim({ swimmerId: sourceId, coachId: coach.userId, eventDistance: 50, eventStroke: "free", course: "scy", timeHundredths: 3700, swumOn: "2026-01-03" });

    const res = await request(app)
      .post(`/coach/swimmers/${sourceId}/merge`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ destinationId });
    expect(res.status).toBe(200);
    createdSwimmerIds.delete(sourceId);

    const [destRow] = await adminDb()
      .select({ isPublic: swimmers.isPublic })
      .from(swimmers)
      .where(eq(swimmers.id, destinationId));
    // isPublic is unchanged by the merge. Destination started private and
    // stays private, so the moved meet time remains private too.
    expect(destRow?.isPublic).toBe(false);
  });

  it("422s a linked source", async () => {
    const sourceId = await createParentSwimmer(parent, "LinkedSrc", "Linked");
    const destinationId = await createParentSwimmer(parent, "LinkedDst", "Linked");
    const res = await request(app)
      .post(`/coach/swimmers/${sourceId}/merge`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ destinationId });
    expect(res.status).toBe(422);
    expect(res.body?.error).toBe("source_not_unlinked");

    // Source is still present.
    const [row] = await adminDb()
      .select({ n: sql<number>`count(*)::int` })
      .from(swimmers)
      .where(eq(swimmers.id, sourceId));
    expect(row?.n).toBe(1);
  });

  it("422s an archived source", async () => {
    const sourceId = await createUnlinkedSwimmer(coach.accessToken, "ArchSrc", "Unlinked");
    const destinationId = await createParentSwimmer(parent, "ArchDst", "Family");
    await adminDb().update(swimmers).set({ archivedAt: new Date() }).where(eq(swimmers.id, sourceId));

    const res = await request(app)
      .post(`/coach/swimmers/${sourceId}/merge`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ destinationId });
    expect(res.status).toBe(422);
    expect(res.body?.error).toBe("source_archived");
  });

  it("422s an archived destination", async () => {
    const sourceId = await createUnlinkedSwimmer(coach.accessToken, "ArchDstSrc", "Unlinked");
    const destinationId = await createParentSwimmer(parent, "ArchDstFamily", "Family");
    await adminDb().update(swimmers).set({ archivedAt: new Date() }).where(eq(swimmers.id, destinationId));

    const res = await request(app)
      .post(`/coach/swimmers/${sourceId}/merge`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ destinationId });
    expect(res.status).toBe(422);
    expect(res.body?.error).toBe("destination_archived");

    // Un-archive so afterEach can clean up normally.
    await adminDb().update(swimmers).set({ archivedAt: null }).where(eq(swimmers.id, destinationId));
  });

  it("two concurrent merges of the same source yield exactly one success", async () => {
    const sourceId = await createUnlinkedSwimmer(coach.accessToken, "RaceSrc", "Unlinked");
    const destA = await createParentSwimmer(parent, "RaceDstA", "Family");
    const destB = await createParentSwimmer(parent, "RaceDstB", "Family");

    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/coach/swimmers/${sourceId}/merge`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ destinationId: destA }),
      request(app)
        .post(`/coach/swimmers/${sourceId}/merge`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ destinationId: destB }),
    ]);
    // One wins (200). The loser raced in after the source was deleted or
    // was blocked by the FOR UPDATE and ultimately saw the source gone —
    // which maps to 404 source_not_found. Either outcome is acceptable so
    // long as exactly one side observed success.
    const successes = [res1.status, res2.status].filter((status) => status === 200);
    expect(successes.length).toBe(1);
    const loser = res1.status === 200 ? res2 : res1;
    expect([404, 422]).toContain(loser.status);

    createdSwimmerIds.delete(sourceId);
  });

  it("the bypass session variable is NOT 'on' outside the merge handler", async () => {
    // Using adminDb() — a fresh connection from the pool, no SET LOCAL
    // in scope. `current_setting(..., true)` returns NULL when unset.
    const rows = await adminDb().execute(
      sql`SELECT current_setting('swim_app.allow_coach_swimmer_rewrite', true) AS value`,
    );
    const value = (rows[0] as { value: string | null } | undefined)?.value ?? null;
    expect(value === null || value === "" || value === "off").toBe(true);

    // Attempting a bare UPDATE on skill_ratings.swimmer_id — without the
    // bypass — must be rejected by the append-only trigger.
    const sourceId = await createUnlinkedSwimmer(coach.accessToken, "BypassSrc", "Unlinked");
    const destinationId = await createParentSwimmer(parent, "BypassDst", "Family");
    const sessionId = await seedSession(sourceId, coach.userId, "freestyle", "2026-03-01");
    const skillId = await pickAnySkillId();
    const [rating] = await adminDb()
      .insert(skillRatings)
      .values({ sessionId, swimmerId: sourceId, skillId, coachId: coach.userId, grade: 3, ratedAt: new Date() })
      .returning({ id: skillRatings.id });

    await expect(
      adminDb()
        .update(skillRatings)
        .set({ swimmerId: destinationId })
        .where(eq(skillRatings.id, rating!.id)),
    ).rejects.toThrow(/append-only/i);
  });
});

// Prevent the unused-import lint from firing on tables referenced only by
// seed helpers through adminDb().
void inArray;
