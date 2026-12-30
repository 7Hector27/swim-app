// Parents must never receive coach notes, rating notes or fault tags. This
// seeds one of each with a recognisable text, then reads every endpoint a
// parent can call for their swimmer and looks for those texts.
//
// A new parent-facing GET route belongs in PARENT_PATHS. A new coach-only
// swimmer endpoint belongs in COACH_ONLY_PATHS.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import pino from "pino";
import request from "supertest";

import { createApp } from "../../app";
import { createCalendarToken } from "../../lib/calendarToken";
import {
  bookingBatches,
  coachAuditLog,
  coachNotes,
  evaluationSessions,
  lessonSwimmers,
  lessons,
  meets,
  profiles,
  ratingFaultTags,
  skillRatings,
  skills,
  swimmerClaimLinks,
  swimmers,
} from "../../db/schema";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  hardDeleteSwimmer,
  pickActiveSharedLocationIds,
  usaStandardSetIdForTests,
  type TestUser,
} from "./helpers";

const app = createApp(pino({ level: "silent" }));

const COACH_NOTE = "PRIVATE-COACH-NOTE";
const RATING_NOTE = "PRIVATE-RATING-NOTE";
const FAULT_TAG = "PRIVATE-FAULT-TAG";
const PRIVATE_TEXTS = [COACH_NOTE, RATING_NOTE, FAULT_TAG];

// Filled in once the ids exist.
const PARENT_PATHS = [
  "/swimmers/me",
  "/swimmers/me/summary",
  "/swimmers/:swimmerId",
  "/swimmers/:swimmerId/progress",
  "/swimmers/:swimmerId/score-history",
  "/swimmers/:swimmerId/golf-score",
  "/swimmers/:swimmerId/personal-bests",
  "/swimmers/:swimmerId/times-view",
  "/lessons",
  "/lessons/:lessonId",
  "/lessons/:lessonId/calendar.ics",
  "/lessons/batch/:batchId",
  "/calendar/:calendarToken.ics",
  "/claim/:claimToken",
  "/me",
  "/parent/categories",
  "/households/mine",
  "/households/mine/invites",
  "/households/me/home-pools",
  "/me/balance",
  "/me/balance/history",
  "/leaderboard/club",
  "/leaderboard/isl",
  "/leaderboard/master",
  "/leaderboard/summary",
];

const COACH_ONLY_PATHS = [
  "/coach/swimmers/:swimmerId",
  "/coach/swimmers/:swimmerId/timeline",
  "/coach/swimmers/:swimmerId/skill-insights",
  "/coach/swimmers/:swimmerId/achievements",
  "/coach/swimmers/:swimmerId/evaluations",
  "/coach/swimmers/:swimmerId/drafts",
  "/coach/swimmers/:swimmerId/progress",
  "/coach/swimmers/:swimmerId/skills/:skillId/ratings",
  "/coach/lessons/:lessonId",
  "/coach/lessons/:lessonId/notes",
  "/coach/sessions/:sessionId",
  "/coach/evaluations-to-finish",
];

let coach: TestUser;
let parent: TestUser;
let swimmerId: string;
let lessonId: string;
let sessionId: string;
let meetId: string;
let skillId: string;
let batchId: string;
let calendarToken: string;
// Claim links only exist for swimmers with no family, so this one is separate.
let unlinkedSwimmerId: string;
let claimToken: string;

// Recent, so it stays inside the windows some endpoints look at (fault trends
// cover the last 90 days).
const EVALUATED_AT = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
const EVALUATION_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles",
}).format(EVALUATED_AT);

function fillPath(path: string): string {
  return path
    .replace(":swimmerId", swimmerId)
    .replace(":lessonId", lessonId)
    .replace(":sessionId", sessionId)
    .replace(":skillId", skillId)
    .replace(":batchId", batchId)
    .replace(":calendarToken", calendarToken)
    .replace(":claimToken", claimToken);
}

function getAs(user: TestUser, path: string) {
  return request(app).get(fillPath(path)).set("Authorization", `Bearer ${user.accessToken}`);
}

beforeAll(async () => {
  [coach, parent] = await Promise.all([
    createTestUser("notes-leak-coach"),
    createTestUser("notes-leak-parent"),
  ]);
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, coach.userId));

  const [swimmer] = await adminDb()
    .insert(swimmers)
    .values({
      householdId: parent.householdId,
      firstName: "Leak",
      lastName: "Testswimmer",
      birthDate: "2016-01-01",
      sex: "female",
      isPublic: true,
      publicConsentAt: new Date(),
      publicConsentBy: parent.userId,
    })
    .returning({ id: swimmers.id });
  swimmerId = swimmer!.id;

  const [locationId] = await pickActiveSharedLocationIds(1);
  const [batch] = await adminDb()
    .insert(bookingBatches)
    .values({ householdId: parent.householdId, createdBy: parent.userId, mode: "manual" })
    .returning({ id: bookingBatches.id });
  batchId = batch!.id;
  const [lesson] = await adminDb()
    .insert(lessons)
    .values({
      householdId: parent.householdId,
      locationId: locationId!,
      startsAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
      durationMinutes: 60,
      type: "private",
      status: "approved",
      approvedAt: new Date(),
      batchId,
    })
    .returning({ id: lessons.id });
  lessonId = lesson!.id;
  calendarToken = createCalendarToken({
    lessonIds: [lessonId],
    expiresAtMs: Date.now() + 24 * 60 * 60 * 1000,
  });
  await adminDb().insert(lessonSwimmers).values({ lessonId, swimmerId });

  const [session] = await adminDb()
    .insert(evaluationSessions)
    .values({
      swimmerId,
      coachId: coach.userId,
      screenSlug: "fundamentals",
      sessionDate: EVALUATION_DATE,
      context: "practice",
      coachingPriority: "Shared focus",
      lessonId,
    })
    .returning({ id: evaluationSessions.id });
  sessionId = session!.id;

  const [skill] = await adminDb()
    .select({ id: skills.id })
    .from(skills)
    .where(eq(skills.slug, "core-stability"));
  skillId = skill!.id;
  const [rating] = await adminDb()
    .insert(skillRatings)
    .values({
      sessionId,
      swimmerId,
      skillId,
      coachId: coach.userId,
      grade: 2,
      note: RATING_NOTE,
      ratedAt: EVALUATED_AT,
    })
    .returning({ id: skillRatings.id });
  await adminDb().insert(ratingFaultTags).values({ ratingId: rating!.id, faultTag: FAULT_TAG });

  await adminDb()
    .insert(coachNotes)
    .values({
      swimmerId,
      sessionId,
      lessonId,
      skillId,
      body: COACH_NOTE,
      createdBy: coach.userId,
    });

  const unlinked = await request(app)
    .post("/coach/swimmers")
    .set("Authorization", `Bearer ${coach.accessToken}`)
    .send({ firstName: "Unlinked", lastName: "Leak", birthDate: "2015-03-03", sex: "female" });
  if (unlinked.status !== 201) throw new Error(JSON.stringify(unlinked.body));
  unlinkedSwimmerId = (unlinked.body as { id: string }).id;
  await adminDb()
    .insert(coachNotes)
    .values({ swimmerId: unlinkedSwimmerId, body: COACH_NOTE, createdBy: coach.userId });
  const claimLink = await request(app)
    .post(`/coach/swimmers/${unlinkedSwimmerId}/claim-link`)
    .set("Authorization", `Bearer ${coach.accessToken}`);
  if (claimLink.status !== 201) throw new Error(JSON.stringify(claimLink.body));
  claimToken = (claimLink.body as { url: string }).url.split("/claim/")[1]!;

  const meet = await request(app)
    .post("/coach/meets")
    .set("Authorization", `Bearer ${coach.accessToken}`)
    .send({
      name: "Notes Leak Meet",
      startDate: "2026-12-05",
      endDate: "2026-12-05",
      course: "scy",
      standardSetIds: [await usaStandardSetIdForTests()],
    });
  if (meet.status !== 201) throw new Error(JSON.stringify(meet.body));
  meetId = (meet.body as { id: string }).id;
  const swim = await request(app)
    .post(`/coach/swimmers/${swimmerId}/meet-swims`)
    .set("Authorization", `Bearer ${coach.accessToken}`)
    .send({
      meetId,
      eventDistance: 50,
      eventStroke: "free",
      course: "scy",
      timeString: "38.52",
      swumOn: "2026-12-05",
      isDq: false,
    });
  if (swim.status !== 201) throw new Error(JSON.stringify(swim.body));
}, 60_000);

afterAll(async () => {
  await adminDb().delete(coachNotes).where(eq(coachNotes.swimmerId, swimmerId));
  await adminDb().delete(skillRatings).where(eq(skillRatings.swimmerId, swimmerId));
  await adminDb().delete(evaluationSessions).where(eq(evaluationSessions.swimmerId, swimmerId));
  await adminDb().delete(lessonSwimmers).where(eq(lessonSwimmers.lessonId, lessonId));
  await adminDb().delete(lessons).where(eq(lessons.id, lessonId));
  await adminDb().delete(bookingBatches).where(eq(bookingBatches.id, batchId));
  await hardDeleteSwimmer(swimmerId);
  if (unlinkedSwimmerId) {
    await adminDb().delete(coachNotes).where(eq(coachNotes.swimmerId, unlinkedSwimmerId));
    await adminDb()
      .delete(swimmerClaimLinks)
      .where(eq(swimmerClaimLinks.swimmerId, unlinkedSwimmerId));
    await adminDb().delete(coachAuditLog).where(eq(coachAuditLog.coachId, coach.userId));
    await hardDeleteSwimmer(unlinkedSwimmerId);
  }
  if (meetId) await adminDb().delete(meets).where(eq(meets.id, meetId));
  await Promise.all([coach.cleanup(), parent.cleanup()]);
  await closeAdminDb();
}, 30_000);

describe("coach-only notes", () => {
  it("reach the coach, so the seeded texts are real", async () => {
    const [timeline, insights] = await Promise.all([
      getAs(coach, "/coach/swimmers/:swimmerId/timeline"),
      getAs(coach, "/coach/swimmers/:swimmerId/skill-insights"),
    ]);
    expect(JSON.stringify(timeline.body)).toContain(COACH_NOTE);
    expect(JSON.stringify(insights.body)).toContain(RATING_NOTE);
    expect(JSON.stringify(insights.body)).toContain(FAULT_TAG);
    // Rating notes stay with evaluations and skills.
    expect(JSON.stringify(timeline.body)).not.toContain(RATING_NOTE);
  });

  it("put a focus on the timeline only while its evaluation still counts", async () => {
    const before = await getAs(coach, "/coach/swimmers/:swimmerId/timeline");
    expect(JSON.stringify(before.body)).toContain("Shared focus");
    await adminDb()
      .update(skillRatings)
      .set({ voidedAt: new Date(), voidReason: "Test", voidBy: coach.userId })
      .where(eq(skillRatings.sessionId, sessionId));
    const after = await getAs(coach, "/coach/swimmers/:swimmerId/timeline");
    await adminDb()
      .update(skillRatings)
      .set({ voidedAt: null, voidReason: null, voidBy: null })
      .where(eq(skillRatings.sessionId, sessionId));
    expect(JSON.stringify(after.body)).not.toContain("Shared focus");
  });

  it.each(PARENT_PATHS)("never appear in GET %s", async (path) => {
    const response = await getAs(parent, path);
    expect(response.status).toBe(200);
    const text = response.text;
    for (const privateText of PRIVATE_TEXTS) expect(text).not.toContain(privateText);
  });

  it.each(COACH_ONLY_PATHS)("GET %s refuses the swimmer's own parent", async (path) => {
    const response = await getAs(parent, path);
    expect(response.status).toBe(403);
    for (const privateText of PRIVATE_TEXTS) expect(response.text).not.toContain(privateText);
  });
});
