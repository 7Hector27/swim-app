// Integration test for the one-default-at-a-time constraint on named pools.
//
// Migration 0094 creates a partial unique index:
//   CREATE UNIQUE INDEX lesson_locations_one_default_named
//   ON lesson_locations (is_default)
//   WHERE is_default = true AND household_id IS NULL;
//
// This test proves the index actually fires — i.e. trying to mark a second
// named pool as the default while another named pool already carries
// is_default=true blows up with a unique_violation. The constraint is the
// backstop for the `setDefaultPoolAction` server action, which flips the
// previous default off and the new one on inside a transaction; a bug
// there would leave two rows with is_default=true and only the DB can
// catch it.
//
// Home pools (household-scoped) are explicitly out of scope — they don't
// participate in the partial index.

import { afterAll, afterEach, describe, expect, it } from "vitest";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { adminDb, closeAdminDb } from "./helpers";
import { lessonLocations } from "../../db/schema";

const createdIds = new Set<string>();

afterEach(async () => {
  if (createdIds.size > 0) {
    await adminDb()
      .delete(lessonLocations)
      .where(inArray(lessonLocations.id, [...createdIds]));
    createdIds.clear();
  }
});

afterAll(async () => {
  await closeAdminDb();
});

async function captureCurrentDefault(): Promise<string | null> {
  const rows = await adminDb()
    .select({ id: lessonLocations.id })
    .from(lessonLocations)
    .where(
      and(
        eq(lessonLocations.isDefault, true),
        isNull(lessonLocations.householdId),
      ),
    )
    .limit(1);
  return rows[0]?.id ?? null;
}

async function insertNamedPool(
  name: string,
  isDefault: boolean,
): Promise<string> {
  const rows = await adminDb()
    .insert(lessonLocations)
    .values({
      name,
      address: "1 Test Lane",
      city: "Irvine",
      state: "CA",
      zip: "92602",
      isActive: true,
      isDefault,
    })
    .returning({ id: lessonLocations.id });
  const id = rows[0]!.id;
  createdIds.add(id);
  return id;
}

describe("lesson_locations — one-default-at-a-time constraint on named pools", () => {
  it("rejects a second named pool with is_default=true while another already carries it", async () => {
    // The seed catalog already carries one default (Swallows Park). Capture
    // its id so the test narrates what it's up against, and seed a second
    // named pool as a non-default sibling for completeness.
    const existingDefaultId = await captureCurrentDefault();
    expect(existingDefaultId).not.toBeNull();

    await insertNamedPool("Second Non-Default Pool", false);

    // Try to mark the newly inserted non-default pool as the default
    // WITHOUT first clearing the existing one. The partial unique index
    // must fire.
    await expect(
      insertNamedPool("Third Default-Attempt Pool", true),
    ).rejects.toThrow(/duplicate key|unique/i);
  });

  it("allows a home pool (household_id IS NOT NULL) to carry is_default=true alongside a named default", async () => {
    // Home pools sit outside the partial index. Prove the index's WHERE
    // clause actually scopes to household_id IS NULL by inserting a
    // household-scoped row with is_default=true while the seeded named
    // default is still present.
    const householdRows = await adminDb().execute<{ id: string }>(
      sql`SELECT id FROM households LIMIT 1`,
    );

    if (householdRows.length === 0) {
      // No households in the test DB — skip. The previous test still
      // proves the constraint exists.
      return;
    }

    const homeRows = await adminDb()
      .insert(lessonLocations)
      .values({
        name: "Home default that must not collide",
        address: "1 Home Lane",
        city: "Irvine",
        state: "CA",
        zip: "92602",
        isActive: true,
        isDefault: true,
        householdId: householdRows[0]!.id,
      })
      .returning({ id: lessonLocations.id });
    createdIds.add(homeRows[0]!.id);
    // No throw — the partial index excluded this row because household_id
    // IS NOT NULL.
    expect(homeRows).toHaveLength(1);
  });
});
