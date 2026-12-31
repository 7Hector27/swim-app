// Parent-facing balance endpoints (ADR 036 Phase 5).

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { sql } from "drizzle-orm";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  createTestUserInHousehold,
  clearHouseholdBalanceForTest,
  seedHouseholdBalanceForTest,
  type TestUser,
} from "./helpers";
import { householdBalanceLedger } from "../../db/schema";
import { approximatePrivateHours } from "@swim-app/shared";

const app = createApp(pino({ level: "silent" }));

let owner: TestUser;
let manager: TestUser;
let viewer: TestUser;

beforeAll(async () => {
  owner = await createTestUser("balance-endpoints-owner");
  manager = await createTestUserInHousehold(
    "balance-endpoints-manager",
    owner.householdId,
    "manager",
  );
  viewer = await createTestUserInHousehold(
    "balance-endpoints-viewer",
    owner.householdId,
    "viewer",
  );
});

afterAll(async () => {
  await adminDb().transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL session_replication_role = replica`);
    await tx.execute(
      sql`DELETE FROM household_balance_ledger WHERE household_id = ${owner.householdId}::uuid`,
    );
  });
  await viewer.cleanup();
  await manager.cleanup();
  await owner.cleanup();
  await closeAdminDb();
});

describe("household roles", () => {
  it.each(["/me/balance", "/me/balance/history"])("refuses a viewer on %s", async (path) => {
    const res = await request(app).get(path).set("Authorization", `Bearer ${viewer.accessToken}`);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "Forbidden" });
  });

  it("refuses a viewer who tries to start a payment", async () => {
    const res = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${viewer.accessToken}`)
      .send({ kind: "topup", lessonTopup: { durationMinutes: 30, swimmerCount: 1, quantity: 1 } });
    expect(res.status).toBe(403);
  });

  it("leaves the balance out of a viewer's deletion preview", async () => {
    await seedHouseholdBalanceForTest({
      householdId: owner.householdId,
      actorId: owner.userId,
      amountCents: 1_000,
    });
    const res = await request(app)
      .post("/me/deletion/preview")
      .set("Authorization", `Bearer ${viewer.accessToken}`)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.callerRole).toBe("viewer");
    expect(res.body.balanceCents).toBeNull();
    expect(res.body.cashOutPreview).toBeNull();
    await clearHouseholdBalanceForTest(owner.householdId);
  });

  it.each(["/me/balance", "/me/balance/history"])("allows a manager on %s", async (path) => {
    const res = await request(app)
      .get(path)
      .set("Authorization", `Bearer ${manager.accessToken}`);
    expect(res.status).toBe(200);
  });
});

describe("GET /me/balance", () => {
  it("returns the household's balance in cents + an approximate private-hours derivation", async () => {
    await seedHouseholdBalanceForTest({
      householdId: owner.householdId,
      actorId: owner.userId,
      amountCents: 24_000, // $240 → 2 hr at private rate
    });

    const res = await request(app)
      .get("/me/balance")
      .set("Authorization", `Bearer ${owner.accessToken}`);
    expect(res.status).toBe(200);
    expect(res.body.balanceCents).toBe(24_000);
    expect(res.body.approximatePrivateHours).toBe(approximatePrivateHours(24_000));
  });

  it("returns 401 without a bearer token", async () => {
    const res = await request(app).get("/me/balance");
    expect(res.status).toBe(401);
  });
});

describe("GET /me/balance/history", () => {
  it("returns reverse-chronological entries with displayType + running balance", async () => {
    // Fresh state: wipe + seed three distinct entries.
    await adminDb().transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL session_replication_role = replica`);
      await tx.execute(
        sql`DELETE FROM household_balance_ledger WHERE household_id = ${owner.householdId}::uuid`,
      );
    });

    // seed +$100, then charge -$60, then refund +$60 (lesson_id required).
    await seedHouseholdBalanceForTest({
      householdId: owner.householdId,
      actorId: owner.userId,
      amountCents: 10_000,
    });

    const res = await request(app)
      .get("/me/balance/history")
      .set("Authorization", `Bearer ${owner.accessToken}`);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.entries)).toBe(true);
    expect(res.body.entries.length).toBeGreaterThanOrEqual(1);
    // Newest row first.
    const newest = res.body.entries[0];
    expect(newest.entryType).toBe("coach_adjustment");
    expect(newest.amountCents).toBe(10_000);
    expect(newest.displayType).toMatch(/Jason adjusted/);
    // Running balance after this row == 10_000.
    expect(newest.runningBalanceCents).toBe(10_000);
    expect(res.body.nextCursor).toBeNull();
  });

  it("paginates via opaque cursor when more than 20 rows exist", async () => {
    // ADR 036 Phase 8 Part B Stop 3 piece 5: page size is 20, sized
    // to the balance-history UI's "Load more" button. Seed 25 rows →
    // expect 20 on page 1 + 5 on page 2.
    await adminDb().transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL session_replication_role = replica`);
      await tx.execute(
        sql`DELETE FROM household_balance_ledger WHERE household_id = ${owner.householdId}::uuid`,
      );
    });

    for (let i = 0; i < 25; i++) {
      await adminDb().insert(householdBalanceLedger).values({
        householdId: owner.householdId,
        actorId: owner.userId,
        entryType: "coach_adjustment",
        amountCents: 100,
        reason: `seed-${i}`,
      });
    }

    const page1 = await request(app)
      .get("/me/balance/history")
      .set("Authorization", `Bearer ${owner.accessToken}`);
    expect(page1.status).toBe(200);
    expect(page1.body.entries).toHaveLength(20);
    expect(page1.body.nextCursor).not.toBeNull();

    const page2 = await request(app)
      .get(`/me/balance/history?cursor=${encodeURIComponent(page1.body.nextCursor)}`)
      .set("Authorization", `Bearer ${owner.accessToken}`);
    expect(page2.status).toBe(200);
    expect(page2.body.entries).toHaveLength(5);
    expect(page2.body.nextCursor).toBeNull();
    // No overlap between pages — ids are distinct.
    const idsP1 = new Set(page1.body.entries.map((row: { id: string }) => row.id));
    for (const row of page2.body.entries as Array<{ id: string }>) {
      expect(idsP1.has(row.id)).toBe(false);
    }
  });

  it("keeps every row and the right balances when a page ends inside a same-moment group", async () => {
    await clearHouseholdBalanceForTest(owner.householdId);
    // One insert, so all 25 rows share a timestamp down to the microsecond.
    await adminDb()
      .insert(householdBalanceLedger)
      .values(
        Array.from({ length: 25 }, (_, index) => ({
          householdId: owner.householdId,
          actorId: owner.userId,
          entryType: "coach_adjustment" as const,
          amountCents: 100 + index,
          reason: `group-${index}`,
        })),
      );
    const loadPage = async (query: string) =>
      (
        await request(app)
          .get(`/me/balance/history${query}`)
          .set("Authorization", `Bearer ${owner.accessToken}`)
      ).body as {
        entries: Array<{ id: string; amountCents: number; runningBalanceCents: number }>;
        nextCursor: string | null;
      };
    const first = await loadPage("");
    const second = await loadPage(`?cursor=${first.nextCursor}`);
    const entries = [...first.entries, ...second.entries];
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(25);
    expect(second.nextCursor).toBeNull();
    let expectedBalance = entries.reduce((sum, entry) => sum + entry.amountCents, 0);
    for (const entry of entries) {
      expect(entry.runningBalanceCents).toBe(expectedBalance);
      expectedBalance -= entry.amountCents;
    }
  });

  it("filters on the server and refuses a damaged cursor", async () => {
    const get = (query: string) =>
      request(app)
        .get(`/me/balance/history?${query}`)
        .set("Authorization", `Bearer ${owner.accessToken}`);
    const lessons = await get("filter=lessons");
    expect(lessons.status).toBe(200);
    expect(lessons.body.entries).toHaveLength(0);
    const adjustments = await get("filter=adjustments");
    expect(adjustments.body.entries).toHaveLength(20);
    expect((await get("cursor=garbage")).status).toBe(422);
    expect((await get("filter=other")).status).toBe(422);
    // A well-formed id that isn't one of this family's rows finds nothing.
    const unknown = await get("cursor=11111111-1111-4111-8111-111111111111");
    expect(unknown.body.entries).toHaveLength(0);
  });
});
