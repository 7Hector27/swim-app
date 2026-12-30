// GET /coach/swimmers/:id/skill-insights against the test stack.

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import pino from "pino";
import request from "supertest";
import { SkillInsightsResponseSchema, type SkillInsightsResponse } from "@swim-app/shared";

import { createApp } from "../../app";
import syncCatalogFn from "../../db/scripts/syncCatalogFn";
import { evaluationSessions, profiles, skillRatings, skills, swimmers } from "../../db/schema";
import { adminDb, closeAdminDb, createTestUser, hardDeleteSwimmer, type TestUser } from "./helpers";

const app = createApp(pino({ level: "silent" }));

let coach: TestUser;
let parent: TestUser;
let swimmerId: string;
let coreStabilityId: string;

async function rateCoreStability(sessionDate: string, grade: number): Promise<string> {
  const response = await request(app)
    .post(`/coach/swimmers/${swimmerId}/sessions`)
    .set("Authorization", `Bearer ${coach.accessToken}`)
    .send({
      screenSlug: "fundamentals",
      breathingPattern: null,
      sessionDate,
      context: "practice",
      coachingPriority: "Hold the line",
      ratings: [
        {
          skillId: coreStabilityId,
          grade,
          notLegal: false,
          noConcept: false,
          side: null,
          capacityValue: null,
          capacityUnit: null,
          measurementValue: null,
          measurementUnit: null,
          note: "Coach-only rating note",
          faultTags: [],
          ratedAt: `${sessionDate}T18:00:00.000Z`,
        },
      ],
    });
  if (response.status !== 201) throw new Error(JSON.stringify(response.body));
  return (response.body as { ratingIds: string[] }).ratingIds[0]!;
}

// Recent, because slips age out after 30 days.
function daysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function getInsights(user: TestUser, id = swimmerId) {
  return request(app)
    .get(`/coach/swimmers/${id}/skill-insights`)
    .set("Authorization", `Bearer ${user.accessToken}`);
}

beforeAll(async () => {
  await syncCatalogFn(adminDb());
  [coach, parent] = await Promise.all([
    createTestUser("skill-insights-coach"),
    createTestUser("skill-insights-parent"),
  ]);
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, coach.userId));
  const [skill] = await adminDb()
    .select({ id: skills.id })
    .from(skills)
    .where(eq(skills.slug, "core-stability"));
  coreStabilityId = skill!.id;
  const [swimmer] = await adminDb()
    .insert(swimmers)
    .values({
      firstName: "Insight",
      lastName: "Testswimmer",
      birthDate: "2018-01-01",
      sex: "female",
      isPublic: false,
      householdId: parent.householdId,
    })
    .returning({ id: swimmers.id });
  swimmerId = swimmer!.id;
});

afterAll(async () => {
  await adminDb().delete(skillRatings).where(eq(skillRatings.swimmerId, swimmerId));
  await adminDb().delete(evaluationSessions).where(eq(evaluationSessions.swimmerId, swimmerId));
  await hardDeleteSwimmer(swimmerId);
  await Promise.all([coach.cleanup(), parent.cleanup()]);
  await closeAdminDb();
});

describe("GET /coach/swimmers/:id/skill-insights", () => {
  it("reports a slip, then drops it when the rating is voided", async () => {
    await rateCoreStability(daysAgo(4), 3);
    const secondRatingId = await rateCoreStability(daysAgo(3), 2);

    const before = await getInsights(coach);
    expect(before.status).toBe(200);
    const slipped = SkillInsightsResponseSchema.parse(before.body);
    expect(slipped.levels).toHaveLength(5);
    expect(coreStability(slipped).status).toMatchObject({
      kind: "slipped",
      fromGrade: 3,
      toGrade: 2,
    });

    const voided = await request(app)
      .patch(`/coach/ratings/${secondRatingId}/void`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ reason: "Wrong swimmer" });
    expect(voided.status).toBeLessThan(300);

    const after = SkillInsightsResponseSchema.parse((await getInsights(coach)).body);
    expect(coreStability(after)).toMatchObject({ currentGrade: 3, status: null });
    expect(after.evaluations).toHaveLength(1);
  });

  it("refuses the swimmer's own parent", async () => {
    const response = await getInsights(parent);
    expect(response.status).toBe(403);
    expect(JSON.stringify(response.body)).not.toContain("Coach-only rating note");
  });

  it("refuses a caller who isn't signed in", async () => {
    const response = await request(app).get(`/coach/swimmers/${swimmerId}/skill-insights`);
    expect(response.status).toBe(401);
  });

  it("returns 404 for an unknown swimmer", async () => {
    expect((await getInsights(coach, randomUUID())).status).toBe(404);
  });
});

function coreStability(insights: SkillInsightsResponse) {
  const skill = insights.skills.find((entry) => entry.slug === "core-stability");
  if (!skill) throw new Error("core-stability missing");
  return skill;
}
