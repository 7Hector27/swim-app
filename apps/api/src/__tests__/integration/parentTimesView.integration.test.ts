// Tests for GET /swimmers/:id/times-view (parent route). Mirrors the
// coach-side times-view integration coverage, with two extra guards:
// parents only see swimmers in their own household (404 otherwise), and
// the response never carries birthDate.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import request from "supertest";
import pino from "pino";
import { randomUUID } from "node:crypto";
import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  createTestUserInHousehold,
  hardDeleteSwimmer,
  usaStandardSetIdForTests,
} from "./helpers";
import type { TestUser } from "./helpers";
import {
  meetSwims,
  meets,
  profiles,
  standardCuts,
  standardSetAgeGroups,
  standardSetLevels,
  swimmers,
} from "../../db/schema";

const logger = pino({ level: "silent" });
const app = createApp(logger);

let owner: TestUser;
let viewer: TestUser;
let otherHousehold: TestUser;
let swimmerId: string;
let meetId: string;

// Shadow-insert rollback: the test seeds its own 50 Free cuts over
// whatever the dev / CI DB already has. Each shadowed row is captured on
// insert and restored on teardown.
interface SavedCutRow {
  standardSetId: string;
  standardLevelId: string;
  ageGroupId: string;
  eventDistance: number;
  eventStroke: "free" | "back" | "breast" | "fly" | "im";
  course: "scy" | "scm" | "lcm";
  sex: "female" | "male";
  cutTimeHundredths: number;
}
const removedCuts: SavedCutRow[] = [];
const insertedCutIds = new Set<string>();

beforeAll(async () => {
  owner = await createTestUser("parent-times-view-owner");
  viewer = await createTestUserInHousehold(
    "parent-times-view-viewer",
    owner.householdId,
    "viewer",
  );
  otherHousehold = await createTestUser("parent-times-view-other");

  // Girls 10 & under today — same birthdate shape as the coach test.
  const swimmerRows = await adminDb()
    .insert(swimmers)
    .values({
      firstName: "Lily",
      lastName: "Marsh",
      birthDate: "2016-02-01",
      sex: "female",
      isPublic: false,
      householdId: owner.householdId,
    })
    .returning({ id: swimmers.id });
  swimmerId = swimmerRows[0]!.id;

  // Seed USA Swimming 50 Free girls 10-under cuts (B..AAAA, arithmetic
  // ladder). Captures any pre-existing rows for restore on teardown.
  const usaSetId = await usaStandardSetIdForTests();
  const [levels, groups] = await Promise.all([
    adminDb()
      .select({ id: standardSetLevels.id, name: standardSetLevels.name })
      .from(standardSetLevels)
      .where(eq(standardSetLevels.standardSetId, usaSetId)),
    adminDb()
      .select({ id: standardSetAgeGroups.id, key: standardSetAgeGroups.key })
      .from(standardSetAgeGroups)
      .where(eq(standardSetAgeGroups.standardSetId, usaSetId)),
  ]);
  const ageGroup = groups.find((group) => group.key === "10-under");
  if (!ageGroup) throw new Error("10-under age group not seeded");

  const times: Record<string, number> = {
    B: 3600,
    BB: 3400,
    A: 3200,
    AA: 3000,
    AAA: 2800,
    AAAA: 2600,
  };
  for (const level of levels) {
    const t = times[level.name];
    if (t === undefined) continue;
    const match = and(
      eq(standardCuts.standardSetId, usaSetId),
      eq(standardCuts.standardLevelId, level.id),
      eq(standardCuts.ageGroupId, ageGroup.id),
      eq(standardCuts.eventDistance, 50),
      eq(standardCuts.eventStroke, "free"),
      eq(standardCuts.course, "scy"),
      eq(standardCuts.sex, "female"),
    );
    const existing = await adminDb()
      .select({
        standardSetId: standardCuts.standardSetId,
        standardLevelId: standardCuts.standardLevelId,
        ageGroupId: standardCuts.ageGroupId,
        eventDistance: standardCuts.eventDistance,
        eventStroke: standardCuts.eventStroke,
        course: standardCuts.course,
        sex: standardCuts.sex,
        cutTimeHundredths: standardCuts.cutTimeHundredths,
      })
      .from(standardCuts)
      .where(match);
    for (const row of existing) removedCuts.push(row);
    await adminDb().delete(standardCuts).where(match);
    const inserted = await adminDb()
      .insert(standardCuts)
      .values({
        standardSetId: usaSetId,
        standardLevelId: level.id,
        ageGroupId: ageGroup.id,
        eventDistance: 50,
        eventStroke: "free",
        course: "scy",
        sex: "female",
        cutTimeHundredths: t,
      })
      .returning({ id: standardCuts.id });
    if (inserted[0]) insertedCutIds.add(inserted[0].id);
  }

  meetId = randomUUID();
  await adminDb().insert(meets).values({
    id: meetId,
    name: "Winter Invite",
    startDate: "2026-12-06",
    endDate: "2026-12-06",
    course: "scy",
    standardSetId: usaSetId,
    createdBy: owner.userId,
  });

  // Three meet swims — slowest first so the PB walk sees a progression.
  await adminDb().insert(meetSwims).values([
    {
      swimmerId,
      meetId,
      swimType: "meet",
      eventDistance: 50,
      eventStroke: "free",
      course: "scy",
      swumOn: "2026-12-06",
      timeHundredths: 3680,
      createdBy: owner.userId,
    },
    {
      swimmerId,
      meetId,
      swimType: "meet",
      eventDistance: 50,
      eventStroke: "free",
      course: "scy",
      swumOn: "2026-12-06",
      timeHundredths: 3500,
      createdBy: owner.userId,
    },
    {
      swimmerId,
      meetId,
      swimType: "meet",
      eventDistance: 50,
      eventStroke: "free",
      course: "scy",
      swumOn: "2026-12-06",
      timeHundredths: 3412,
      createdBy: owner.userId,
    },
  ]);
});

afterAll(async () => {
  await adminDb().delete(meetSwims).where(eq(meetSwims.swimmerId, swimmerId));
  await adminDb().delete(meets).where(eq(meets.id, meetId));
  if (insertedCutIds.size > 0) {
    await adminDb()
      .delete(standardCuts)
      .where(inArray(standardCuts.id, [...insertedCutIds]));
  }
  if (removedCuts.length > 0) {
    await adminDb().insert(standardCuts).values(removedCuts);
  }
  await hardDeleteSwimmer(swimmerId);
  await viewer.cleanup();
  await otherHousehold.cleanup();
  await owner.cleanup();
  await closeAdminDb();
});

describe("GET /swimmers/:id/times-view", () => {
  it("owner gets 200 with per-course event cards, chart cut lines, and never leaks birthDate", async () => {
    const res = await request(app)
      .get(`/swimmers/${swimmerId}/times-view`)
      .set("Authorization", `Bearer ${owner.accessToken}`);
    expect(res.status).toBe(200);

    // No birthDate anywhere in the response.
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("birthDate");
    expect(serialized).not.toContain("2016-02-01");

    const body = res.body as {
      swimmer: { firstName: string; lastName: string; ageTodayLabel: string | null };
      defaultCourse: string;
      courses: Array<{
        course: string;
        events: Array<{
          eventDistance: number;
          eventStroke: string;
          bestTimeHundredths: number | null;
          perSet: Array<{
            setKind: "levels" | "qualifying";
            hasCut: boolean;
            chartCutLines: Array<{ levelName: string; cutHundredths: number; cutString: string }>;
          }>;
          history: Array<{ isPb: boolean }>;
        }>;
      }>;
    };
    expect(body.swimmer.firstName).toBe("Lily");
    expect(body.swimmer.lastName).toBe("Marsh");
    expect(body.swimmer.ageTodayLabel).toBe("Girls 10 & under");
    expect(body.defaultCourse).toBe("scy");

    const scy = body.courses.find((course) => course.course === "scy");
    expect(scy).toBeDefined();
    const fiftyFree = scy!.events.find(
      (event) => event.eventDistance === 50 && event.eventStroke === "free",
    );
    expect(fiftyFree).toBeDefined();
    expect(fiftyFree!.bestTimeHundredths).toBe(3412);

    // Chart cut lines: PB 3412 is slower than BB (3400), so reached = B.
    // Lines returned: B (3600, reached), BB (3400, next), A (3200, future).
    const usaChip = fiftyFree!.perSet.find((chip) => chip.setKind === "levels");
    expect(usaChip).toBeDefined();
    expect(usaChip!.chartCutLines.map((line) => line.levelName)).toEqual(["B", "BB", "A"]);
    expect(usaChip!.chartCutLines.map((line) => line.cutHundredths)).toEqual([3600, 3400, 3200]);
    expect(usaChip!.chartCutLines[0]?.cutString).toBe("36.00");
  });

  it("viewer in the same household gets 200", async () => {
    const res = await request(app)
      .get(`/swimmers/${swimmerId}/times-view`)
      .set("Authorization", `Bearer ${viewer.accessToken}`);
    expect(res.status).toBe(200);
  });

  it("parent from another household gets 404 (hides existence of the swimmer)", async () => {
    const res = await request(app)
      .get(`/swimmers/${swimmerId}/times-view`)
      .set("Authorization", `Bearer ${otherHousehold.accessToken}`);
    expect(res.status).toBe(404);
  });

  it("coach token gets 403 (parent-only route)", async () => {
    const coach = await createTestUser("parent-times-view-coach-role");
    await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, coach.userId));
    const res = await request(app)
      .get(`/swimmers/${swimmerId}/times-view`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(403);
    await coach.cleanup();
  });

  it("missing Authorization returns 401", async () => {
    const res = await request(app).get(`/swimmers/${swimmerId}/times-view`);
    expect(res.status).toBe(401);
  });
});
