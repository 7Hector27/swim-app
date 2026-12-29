// Coach-side household-balance endpoints (ADR 036 Phase 6).

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { eq, sql } from "drizzle-orm";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  seedHouseholdBalanceForTest,
  type TestUser,
} from "./helpers";
import {
  households,
  householdBalanceLedger,
  householdMembers,
  profiles,
  swimmers,
} from "../../db/schema";

const app = createApp(pino({ level: "silent" }));

let coach: TestUser;
let familyA: TestUser;
let familyB: TestUser;
let familyC: TestUser;

// Per-run unique token so we can search-narrow the paged roster endpoint
// down to just this suite's three test households. The test DB lives
// across runs and across test files — without a unique key the three
// seeded households sit somewhere inside hundreds of leftover rows,
// and relying on page order is a flake magnet. Using Date.now plus a
// random tail keeps collisions effectively impossible even when the
// vitest watcher restarts the suite mid-second.
const UNIQUE_SUITE_TOKEN = `cHB-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
const householdNameA = `${UNIQUE_SUITE_TOKEN}-A`;
const householdNameB = `${UNIQUE_SUITE_TOKEN}-B`;
const householdNameC = `${UNIQUE_SUITE_TOKEN}-C`;

beforeAll(async () => {
  coach = await createTestUser("coach-hb-coach");
  familyA = await createTestUser("coach-hb-fam-a");
  familyB = await createTestUser("coach-hb-fam-b");
  familyC = await createTestUser("coach-hb-fam-c");

  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, coach.userId));

  // Rename each household so the roster endpoint's name search returns
  // exactly these three rows — regardless of how many other households
  // the shared test DB carries.
  await adminDb()
    .update(households)
    .set({ name: householdNameA })
    .where(eq(households.id, familyA.householdId));
  await adminDb()
    .update(households)
    .set({ name: householdNameB })
    .where(eq(households.id, familyB.householdId));
  await adminDb()
    .update(households)
    .set({ name: householdNameC })
    .where(eq(households.id, familyC.householdId));

  // Seed distinct balances so the list response is testable.
  await seedHouseholdBalanceForTest({
    householdId: familyA.householdId,
    actorId: familyA.userId,
    amountCents: 24_000,
  });
  await seedHouseholdBalanceForTest({
    householdId: familyB.householdId,
    actorId: familyB.userId,
    amountCents: 100,
  });
  // familyC stays at zero so the "no ledger rows" branch of lastActivityAt
  // is also exercised.
});

afterAll(async () => {
  // Append-only trigger → delete ledger rows under session_replication_role=replica.
  await adminDb().transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL session_replication_role = replica`);
    await tx.execute(sql`DELETE FROM household_balance_ledger WHERE household_id IN (
      ${familyA.householdId}::uuid, ${familyB.householdId}::uuid, ${familyC.householdId}::uuid
    )`);
  });
  await Promise.all([coach.cleanup(), familyA.cleanup(), familyB.cleanup(), familyC.cleanup()]);
  await closeAdminDb();
});

describe("GET /coach/households/balances", () => {
  it("returns a paged roster with { items, page, pageSize, total, lowBalanceCount } and populated per-household fields", async () => {
    // Search by the per-suite unique token so the response reflects
    // only the three seeded households, regardless of leftover rows in
    // the shared test DB. total + lowBalanceCount are scoped to the
    // same filter now (the summary query shares the search WHERE with
    // the paged select), so we can assert them exactly.
    const res = await request(app)
      .get(
        `/coach/households/balances?search=${encodeURIComponent(UNIQUE_SUITE_TOKEN)}`,
      )
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        page: 1,
        pageSize: 20,
        // Exactly the three seeded households match the token.
        total: 3,
        // familyB ($1) and familyC ($0) fall under the one-lesson
        // threshold; familyA ($240) does not.
        lowBalanceCount: 2,
      }),
    );
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(res.body.items).toHaveLength(3);

    type Row = {
      householdId: string;
      householdName: string;
      balanceCents: number;
      lastActivityAt: string | null;
      activeSwimmerCount: number;
      memberFullNames: string[];
    };
    const rows = res.body.items as Row[];
    const rowA = rows.find((row) => row.householdId === familyA.householdId);
    const rowB = rows.find((row) => row.householdId === familyB.householdId);
    const rowC = rows.find((row) => row.householdId === familyC.householdId);

    expect(rowA).toBeDefined();
    expect(rowA!.householdName).toBe(householdNameA);
    expect(rowA!.balanceCents).toBe(24_000);
    expect(typeof rowA!.lastActivityAt).toBe("string");
    expect(rowA!.activeSwimmerCount).toBe(0);
    expect(Array.isArray(rowA!.memberFullNames)).toBe(true);

    expect(rowB).toBeDefined();
    expect(rowB!.householdName).toBe(householdNameB);
    expect(rowB!.balanceCents).toBe(100);
    expect(typeof rowB!.lastActivityAt).toBe("string");

    // Family C has no ledger rows → balance 0, lastActivityAt null.
    expect(rowC).toBeDefined();
    expect(rowC!.householdName).toBe(householdNameC);
    expect(rowC!.balanceCents).toBe(0);
    expect(rowC!.lastActivityAt).toBeNull();
  });

  it("returns 403 to a non-coach parent caller", async () => {
    const res = await request(app)
      .get("/coach/households/balances")
      .set("Authorization", `Bearer ${familyA.accessToken}`);
    expect(res.status).toBe(403);
  });

  it("never exposes ownerEmail or ownerPhone on list rows", async () => {
    // Owner contact fields are detail-only (surfaced by the summary
    // endpoint). If someone ever widens the list shape to include them
    // every family on the roster would leak contact info in one call.
    await adminDb()
      .update(profiles)
      .set({ fullName: "List Privacy Owner", phone: "(949) 555-0199" })
      .where(eq(profiles.id, familyA.userId));
    try {
      const res = await request(app)
        .get(
          `/coach/households/balances?search=${encodeURIComponent(UNIQUE_SUITE_TOKEN)}`,
        )
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(res.status).toBe(200);
      const items = res.body.items as Array<Record<string, unknown>>;
      expect(items.length).toBeGreaterThan(0);
      for (const row of items) {
        expect(row).not.toHaveProperty("ownerEmail");
        expect(row).not.toHaveProperty("ownerPhone");
      }
    } finally {
      await adminDb()
        .update(profiles)
        .set({ fullName: null, phone: null })
        .where(eq(profiles.id, familyA.userId));
    }
  });
});

describe("GET /coach/households/:id/balance", () => {
  it("returns a specific household's balance + approximate hours", async () => {
    const res = await request(app)
      .get(`/coach/households/${familyA.householdId}/balance`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(200);
    expect(res.body.balanceCents).toBe(24_000);
    expect(typeof res.body.approximatePrivateHours).toBe("number");
  });

  it("returns 404 for a non-existent household id", async () => {
    const res = await request(app)
      .get("/coach/households/00000000-0000-0000-0000-000000000000/balance")
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(404);
  });
});

describe("GET /coach/households/:id/balance/history", () => {
  it("returns the household's history rows in reverse-chronological order with displayType + running balance", async () => {
    const res = await request(app)
      .get(`/coach/households/${familyA.householdId}/balance/history`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.entries)).toBe(true);
    expect(res.body.entries.length).toBeGreaterThanOrEqual(1);
    const newest = res.body.entries[0];
    expect(newest.entryType).toBe("coach_adjustment");
    expect(newest.amountCents).toBe(24_000);
    expect(newest.displayType).toMatch(/Jason adjusted/);
    expect(newest.runningBalanceCents).toBe(24_000);
  });

  it("paginates via opaque cursor when more than 10 rows exist", async () => {
    // Fresh state on family B for the pagination branch.
    await adminDb().transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL session_replication_role = replica`);
      await tx.execute(
        sql`DELETE FROM household_balance_ledger WHERE household_id = ${familyB.householdId}::uuid`,
      );
    });
    for (let i = 0; i < 15; i++) {
      await adminDb().insert(householdBalanceLedger).values({
        householdId: familyB.householdId,
        actorId: familyB.userId,
        entryType: "coach_adjustment",
        amountCents: 10,
        reason: `page-seed-${i}`,
      });
    }

    const page1 = await request(app)
      .get(`/coach/households/${familyB.householdId}/balance/history`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(page1.status).toBe(200);
    expect(page1.body.entries).toHaveLength(10);
    expect(page1.body.nextCursor).not.toBeNull();

    const page2 = await request(app)
      .get(
        `/coach/households/${familyB.householdId}/balance/history?cursor=${encodeURIComponent(
          page1.body.nextCursor,
        )}`,
      )
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(page2.status).toBe(200);
    expect(page2.body.entries.length).toBeGreaterThanOrEqual(1);
    expect(page2.body.nextCursor).toBeNull();
  });
});

// Families lane extensions (feat/coach-families): ownerFullName +
// activeSwimmers + lastActivityType on the list response, ownerEmail +
// ownerPhone on the per-id summary response, and empty-member filter.
describe("GET /coach/households/balances — ownerFullName, swimmer chips, activity type", () => {
  it("returns owner full name, active-swimmer first names, and newest ledger entry type per row", async () => {
    // Test users are created via the admin API without full_name
    // metadata, so profiles.full_name defaults to null. Seed it here
    // so ownerFullName is non-null; cleanup in afterAll removes the
    // profile row entirely so no need to clear.
    await adminDb()
      .update(profiles)
      .set({ fullName: "Owner A" })
      .where(eq(profiles.id, familyA.userId));
    // Seed two swimmers on familyA so the chips array is populated.
    // These reference the test user's household; cleanup drops them
    // via the household's cascade in afterAll (owner.cleanup / the
    // test-user helper removes the household row).
    await adminDb()
      .insert(swimmers)
      .values([
        {
          householdId: familyA.householdId,
          firstName: "Aria",
          lastName: "Z",
          birthDate: "2015-01-01",
          sex: "female",
          isPublic: false,
        },
        {
          householdId: familyA.householdId,
          firstName: "Brooks",
          lastName: "Z",
          birthDate: "2017-02-02",
          sex: "male",
          isPublic: false,
        },
      ]);

    const res = await request(app)
      .get(
        `/coach/households/balances?search=${encodeURIComponent(UNIQUE_SUITE_TOKEN)}`,
      )
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(res.status).toBe(200);
    const rowA = (res.body.items as Array<{
      householdId: string;
      ownerFullName: string | null;
      activeSwimmers: Array<{ id: string; firstName: string }>;
      lastActivityType: string | null;
    }>).find((row) => row.householdId === familyA.householdId);
    expect(rowA).toBeDefined();
    expect(rowA!.ownerFullName).not.toBeNull();
    // The adjustment made in beforeAll produced a coach_adjustment row.
    expect(rowA!.lastActivityType).toBe("coach_adjustment");
    const names = rowA!.activeSwimmers.map((swimmer) => swimmer.firstName).sort();
    expect(names).toEqual(["Aria", "Brooks"]);
  });

  it("hides zero-member households from the list", async () => {
    // Create an orphaned household row: no household_members link.
    // Mimics the leftover state the ADR 034 leave path can produce.
    const [orphan] = await adminDb()
      .insert(households)
      .values({ name: `${UNIQUE_SUITE_TOKEN}-orphan` })
      .returning({ id: households.id });
    const orphanId = orphan!.id;
    try {
      const res = await request(app)
        .get(
          `/coach/households/balances?search=${encodeURIComponent(UNIQUE_SUITE_TOKEN)}`,
        )
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(res.status).toBe(200);
      const ids = (res.body.items as Array<{ householdId: string }>).map(
        (row) => row.householdId,
      );
      expect(ids).not.toContain(orphanId);
    } finally {
      await adminDb().delete(households).where(eq(households.id, orphanId));
    }
  });
});

describe("GET /coach/households/:id/summary — owner contact fields", () => {
  it("returns the owner's email and phone alongside the summary row", async () => {
    // The test-user helper creates auth users via the admin API and
    // doesn't populate profiles.full_name (the handle_new_user trigger
    // only sets it when raw_user_meta_data carries one). Seed a name +
    // phone so we have something to assert against; restored after.
    await adminDb()
      .update(profiles)
      .set({ fullName: "Test Owner", phone: "(949) 555-0101" })
      .where(eq(profiles.id, familyA.userId));
    try {
      const res = await request(app)
        .get(`/coach/households/${familyA.householdId}/summary`)
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(res.status).toBe(200);
      expect(res.body.ownerFullName).toBe("Test Owner");
      // email comes from the test-user helper (createTestUser writes a
      // profiles.email mirror from auth.users via the trigger).
      expect(typeof res.body.ownerEmail).toBe("string");
      expect(res.body.ownerPhone).toBe("(949) 555-0101");
    } finally {
      await adminDb()
        .update(profiles)
        .set({ fullName: null, phone: null })
        .where(eq(profiles.id, familyA.userId));
    }
  });

  it("returns 403 to a non-coach parent caller", async () => {
    const res = await request(app)
      .get(`/coach/households/${familyA.householdId}/summary`)
      .set("Authorization", `Bearer ${familyA.accessToken}`);
    expect(res.status).toBe(403);
  });
});

// Reference the member table import so TS doesn't drop it when the
// above two blocks don't touch it directly. The orphan test creates a
// household with no householdMembers row.
void householdMembers;
