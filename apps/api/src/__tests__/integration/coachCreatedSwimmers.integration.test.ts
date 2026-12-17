// ADR 038 Phase 1 — schema-level constraints and the coach-swimmer rewrite
// bypass trigger. No routes or UI exist yet; these tests hit the DB directly
// through adminDb() to prove the invariants that Phase 2+ will depend on.

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  hardDeleteSwimmer,
  type TestUser,
} from "./helpers";
import {
  evaluationSessions,
  profiles,
  skillRatings,
  skills,
  swimmers,
} from "../../db/schema";

type RawPgError = {
  code?: string;
  constraint_name?: string;
  message?: string;
};

function toPgError(error: unknown): RawPgError {
  return error as RawPgError;
}

// Shared coach — all tests need one profile with role=coach to populate
// coach_created_by. Parent provides a linked household so we have both an
// unlinked and a linked swimmer to compare under the trigger bypass test.
let coach: TestUser;
let parent: TestUser;
let skillId: string;

const createdSwimmerIds = new Set<string>();

async function insertUnlinkedSwimmer(overrides: Partial<{
  firstName: string;
  lastName: string;
  isPublic: boolean;
  publicConsentBy: string | null;
  publicConsentAt: Date | null;
}> = {}): Promise<string> {
  const rows = await adminDb()
    .insert(swimmers)
    .values({
      firstName: overrides.firstName ?? "Unlinked",
      lastName: overrides.lastName ?? "McCoachcreated",
      birthDate: "2015-01-01",
      sex: "female",
      isPublic: overrides.isPublic ?? false,
      householdId: null,
      coachCreatedBy: coach.userId,
      ...(overrides.publicConsentBy !== undefined && { publicConsentBy: overrides.publicConsentBy }),
      ...(overrides.publicConsentAt !== undefined && { publicConsentAt: overrides.publicConsentAt }),
    })
    .returning({ id: swimmers.id });
  const id = rows[0]!.id;
  createdSwimmerIds.add(id);
  return id;
}

async function insertLinkedSwimmer(householdId: string): Promise<string> {
  const rows = await adminDb()
    .insert(swimmers)
    .values({
      firstName: "Linked",
      lastName: "Family",
      birthDate: "2015-01-01",
      sex: "female",
      isPublic: false,
      householdId,
    })
    .returning({ id: swimmers.id });
  const id = rows[0]!.id;
  createdSwimmerIds.add(id);
  return id;
}

beforeAll(async () => {
  coach = await createTestUser("adr038-coach");
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, coach.userId));
  parent = await createTestUser("adr038-parent");

  // Pick any real skill id — the skills catalog is seeded globally.
  const skillRows = await adminDb().select({ id: skills.id }).from(skills).limit(1);
  skillId = skillRows[0]!.id;
});

afterEach(async () => {
  for (const id of createdSwimmerIds) {
    await hardDeleteSwimmer(id).catch(() => {
      /* ignore — already gone */
    });
  }
  createdSwimmerIds.clear();
});

afterAll(async () => {
  if (parent) await parent.cleanup();
  if (coach) await coach.cleanup();
  await closeAdminDb();
});

describe("ADR 038 Phase 1 — schema constraints", () => {
  it("rejects an unlinked swimmer with is_public = true", async () => {
    // Even with full consent fields the DB refuses, because the extended
    // public_consent_required check now also requires household_id IS NOT NULL.
    let caught: RawPgError | null = null;
    try {
      await adminDb()
        .insert(swimmers)
        .values({
          firstName: "PublicAttempt",
          lastName: "Unlinked",
          birthDate: "2015-01-01",
          sex: "female",
          isPublic: true,
          publicConsentAt: new Date(),
          publicConsentBy: coach.userId,
          householdId: null,
          coachCreatedBy: coach.userId,
        });
    } catch (err) {
      caught = toPgError(err);
    }

    expect(caught).not.toBeNull();
    // 23514 = check_violation.
    expect(caught?.code).toBe("23514");
    expect(caught?.constraint_name).toBe("public_consent_required");
  });

  it("rejects making an existing unlinked swimmer public via UPDATE", async () => {
    const unlinkedId = await insertUnlinkedSwimmer();

    let caught: RawPgError | null = null;
    try {
      await adminDb()
        .update(swimmers)
        .set({ isPublic: true, publicConsentAt: new Date(), publicConsentBy: coach.userId })
        .where(eq(swimmers.id, unlinkedId));
    } catch (err) {
      caught = toPgError(err);
    }

    expect(caught?.code).toBe("23514");
    expect(caught?.constraint_name).toBe("public_consent_required");
  });

  it("rejects a swimmer with neither household nor creator", async () => {
    let caught: RawPgError | null = null;
    try {
      await adminDb()
        .insert(swimmers)
        .values({
          firstName: "Orphan",
          lastName: "Nobody",
          birthDate: "2015-01-01",
          sex: "female",
          isPublic: false,
          householdId: null,
          coachCreatedBy: null,
        });
    } catch (err) {
      caught = toPgError(err);
    }

    expect(caught?.code).toBe("23514");
    expect(caught?.constraint_name).toBe("household_or_creator_required");
  });

  it("accepts a coach-created unlinked swimmer when only coach_created_by is set", async () => {
    const id = await insertUnlinkedSwimmer();
    const rows = await adminDb()
      .select({
        id: swimmers.id,
        householdId: swimmers.householdId,
        coachCreatedBy: swimmers.coachCreatedBy,
        isPublic: swimmers.isPublic,
      })
      .from(swimmers)
      .where(eq(swimmers.id, id));

    expect(rows[0]?.householdId).toBeNull();
    expect(rows[0]?.coachCreatedBy).toBe(coach.userId);
    expect(rows[0]?.isPublic).toBe(false);
  });
});

describe("ADR 038 Phase 1 — coach-swimmer rewrite bypass", () => {
  it("rejects swimmer_id rewrite on skill_ratings without the session variable", async () => {
    const sourceId = await insertUnlinkedSwimmer({ firstName: "Source", lastName: "Rewrite" });
    const destinationId = await insertLinkedSwimmer(parent.householdId);

    // Seed a session + rating on the source swimmer so we have something to rewrite.
    const sessionRows = await adminDb()
      .insert(evaluationSessions)
      .values({
        swimmerId: sourceId,
        coachId: coach.userId,
        screenSlug: "freestyle",
        sessionDate: "2026-01-01",
        context: "drill",
      })
      .returning({ id: evaluationSessions.id });
    const sessionId = sessionRows[0]!.id;

    await adminDb()
      .insert(skillRatings)
      .values({
        sessionId,
        swimmerId: sourceId,
        skillId,
        coachId: coach.userId,
        grade: 3,
        ratedAt: new Date(),
      });

    // Without SET LOCAL, the append-only trigger must reject the swimmer_id update.
    let caught: RawPgError | null = null;
    try {
      await adminDb()
        .update(skillRatings)
        .set({ swimmerId: destinationId })
        .where(eq(skillRatings.swimmerId, sourceId));
    } catch (err) {
      caught = toPgError(err);
    }

    expect(caught).not.toBeNull();
    expect(caught?.message).toContain("append-only");

    // Cleanup: hardDeleteSwimmer deletes meetSwims / clubs / audit; the DB
    // schema here uses ON DELETE RESTRICT for skill_ratings -> swimmers, so
    // clear ratings + sessions first.
    await adminDb().delete(skillRatings).where(eq(skillRatings.swimmerId, sourceId));
    await adminDb().delete(evaluationSessions).where(eq(evaluationSessions.id, sessionId));
  });

  it("allows swimmer_id rewrite only when the source is unlinked AND the setting is on", async () => {
    const sourceId = await insertUnlinkedSwimmer({ firstName: "Source2", lastName: "Rewrite" });
    const destinationId = await insertLinkedSwimmer(parent.householdId);

    const sessionRows = await adminDb()
      .insert(evaluationSessions)
      .values({
        swimmerId: sourceId,
        coachId: coach.userId,
        screenSlug: "freestyle",
        sessionDate: "2026-01-02",
        context: "drill",
      })
      .returning({ id: evaluationSessions.id });
    const sessionId = sessionRows[0]!.id;

    const ratingRows = await adminDb()
      .insert(skillRatings)
      .values({
        sessionId,
        swimmerId: sourceId,
        skillId,
        coachId: coach.userId,
        grade: 3,
        ratedAt: new Date(),
      })
      .returning({ id: skillRatings.id });
    const ratingId = ratingRows[0]!.id;

    // Inside a transaction that sets the session variable, both the rating
    // and the session may be moved to the destination.
    await adminDb().transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL swim_app.allow_coach_swimmer_rewrite = 'on'`);
      await tx
        .update(skillRatings)
        .set({ swimmerId: destinationId })
        .where(eq(skillRatings.id, ratingId));
      await tx
        .update(evaluationSessions)
        .set({ swimmerId: destinationId })
        .where(eq(evaluationSessions.id, sessionId));
    });

    const movedRating = await adminDb()
      .select({ swimmerId: skillRatings.swimmerId })
      .from(skillRatings)
      .where(eq(skillRatings.id, ratingId));
    expect(movedRating[0]?.swimmerId).toBe(destinationId);

    const movedSession = await adminDb()
      .select({ swimmerId: evaluationSessions.swimmerId })
      .from(evaluationSessions)
      .where(eq(evaluationSessions.id, sessionId));
    expect(movedSession[0]?.swimmerId).toBe(destinationId);

    // Cleanup on the destination.
    await adminDb().delete(skillRatings).where(eq(skillRatings.id, ratingId));
    await adminDb().delete(evaluationSessions).where(eq(evaluationSessions.id, sessionId));
  });

  it("rejects swimmer_id rewrite when the source is already linked, even with the setting on", async () => {
    // Two linked swimmers (both households belong to the same parent user in
    // this test fixture, but the point is that OLD.swimmer_id is linked).
    const sourceLinkedId = await insertLinkedSwimmer(parent.householdId);
    const destinationId = await insertLinkedSwimmer(parent.householdId);

    const sessionRows = await adminDb()
      .insert(evaluationSessions)
      .values({
        swimmerId: sourceLinkedId,
        coachId: coach.userId,
        screenSlug: "freestyle",
        sessionDate: "2026-01-03",
        context: "drill",
      })
      .returning({ id: evaluationSessions.id });
    const sessionId = sessionRows[0]!.id;

    const ratingRows = await adminDb()
      .insert(skillRatings)
      .values({
        sessionId,
        swimmerId: sourceLinkedId,
        skillId,
        coachId: coach.userId,
        grade: 3,
        ratedAt: new Date(),
      })
      .returning({ id: skillRatings.id });
    const ratingId = ratingRows[0]!.id;

    let caught: RawPgError | null = null;
    try {
      await adminDb().transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL swim_app.allow_coach_swimmer_rewrite = 'on'`);
        await tx
          .update(skillRatings)
          .set({ swimmerId: destinationId })
          .where(eq(skillRatings.id, ratingId));
      });
    } catch (err) {
      caught = toPgError(err);
    }

    expect(caught).not.toBeNull();
    expect(caught?.message).toContain("only permitted when the source swimmer is unlinked");

    await adminDb().delete(skillRatings).where(eq(skillRatings.id, ratingId));
    await adminDb().delete(evaluationSessions).where(eq(evaluationSessions.id, sessionId));
  });

  it("the setting does not leak across transactions", async () => {
    // Run the merge-like transaction once, then confirm that a fresh query
    // in a new transaction is back under the strict append-only rule.
    const unlinkedId = await insertUnlinkedSwimmer({ firstName: "Leak", lastName: "Check" });
    const destinationId = await insertLinkedSwimmer(parent.householdId);

    const sessionRows = await adminDb()
      .insert(evaluationSessions)
      .values({
        swimmerId: unlinkedId,
        coachId: coach.userId,
        screenSlug: "freestyle",
        sessionDate: "2026-01-04",
        context: "drill",
      })
      .returning({ id: evaluationSessions.id });
    const sessionId = sessionRows[0]!.id;

    const ratingRows = await adminDb()
      .insert(skillRatings)
      .values({
        sessionId,
        swimmerId: unlinkedId,
        skillId,
        coachId: coach.userId,
        grade: 4,
        ratedAt: new Date(),
      })
      .returning({ id: skillRatings.id });
    const ratingId = ratingRows[0]!.id;

    // Transaction 1 — bypass on, legal move.
    await adminDb().transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL swim_app.allow_coach_swimmer_rewrite = 'on'`);
      await tx
        .update(skillRatings)
        .set({ swimmerId: destinationId })
        .where(eq(skillRatings.id, ratingId));
    });

    // Transaction 2 — no bypass. The rating now lives on the destination
    // (linked). Trying to rewrite swimmer_id again is rejected by the default
    // append-only rule, even if we somehow pointed at another swimmer.
    let caught: RawPgError | null = null;
    try {
      await adminDb()
        .update(skillRatings)
        .set({ swimmerId: unlinkedId })
        .where(eq(skillRatings.id, ratingId));
    } catch (err) {
      caught = toPgError(err);
    }

    expect(caught).not.toBeNull();
    expect(caught?.message).toContain("append-only");

    await adminDb().delete(skillRatings).where(eq(skillRatings.id, ratingId));
    await adminDb().delete(evaluationSessions).where(eq(evaluationSessions.id, sessionId));
  });
});
