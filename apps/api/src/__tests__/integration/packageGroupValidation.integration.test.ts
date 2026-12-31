// POST /payments/checkout-session package validation — the swimmerCount
// on a package purchase must equal the household's effective usual
// group size. See docs/plans/pricing-update.md and
// packages/shared/src/lib/pricing.ts for effectiveUsualGroupSize.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import pino from "pino";
import { eq, sql } from "drizzle-orm";
import type Stripe from "stripe";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  hardDeleteSwimmer,
  type TestUser,
} from "./helpers";
import { households, swimmers } from "../../db/schema";
import {
  __setStripeClientForTests,
  type StripeAdapter,
} from "../../services/stripe";

const app = createApp(pino({ level: "silent" }));

// Minimal Stripe stub: only checkout.sessions.create is exercised, and
// just enough to let the route reach `res.status(201).json(...)`.
function makeStubStripe(): StripeAdapter {
  let counter = 0;
  const createStub = vi.fn((async () => {
    counter += 1;
    const id = `cs_test_pkg_${counter}_${Math.random().toString(36).slice(2, 8)}`;
    return {
      id,
      url: `https://checkout.stripe.test/${id}`,
      amount_total: 0,
      metadata: {},
    } as unknown as Stripe.Response<Stripe.Checkout.Session>;
  }) as StripeAdapter["checkout"]["sessions"]["create"]);
  const retrieveStub = vi.fn((async () => {
    throw new Error("stub: retrieve not expected in validation tests");
  }) as StripeAdapter["checkout"]["sessions"]["retrieve"]);
  const constructEventStub = vi.fn(() => {
    throw new Error("stub: constructEvent not expected in validation tests");
  }) as unknown as StripeAdapter["webhooks"]["constructEvent"];
  const refundsCreateStub = vi.fn((async () => {
    throw new Error("stub: refunds.create not expected in validation tests");
  }) as StripeAdapter["refunds"]["create"]);
  return {
    checkout: { sessions: { create: createStub, retrieve: retrieveStub, list: vi.fn(), expire: vi.fn() } },
    webhooks: { constructEvent: constructEventStub },
    refunds: { create: refundsCreateStub },
  };
}

interface InsertActiveSwimmerOpts {
  householdId: string;
  firstName: string;
  consentBy: string;
}

async function insertActiveSwimmer(opts: InsertActiveSwimmerOpts): Promise<string> {
  const rows = await adminDb()
    .insert(swimmers)
    .values({
      firstName: opts.firstName,
      lastName: "TestSwim",
      birthDate: "2015-06-01",
      sex: "female",
      isPublic: false,
      householdId: opts.householdId,
    })
    .returning({ id: swimmers.id });
  return rows[0]!.id;
}

async function patchHouseholdFlags(
  householdId: string,
  flags: Partial<{
    usualGroupSize: number | null;
    alwaysChargeOneKidRate: boolean;
    allowFourKidLessons: boolean;
  }>,
): Promise<void> {
  await adminDb().update(households).set(flags).where(eq(households.id, householdId));
}

let owner: TestUser;
const trackedSwimmerIds: string[] = [];

beforeAll(async () => {
  owner = await createTestUser("pkg-group-validation");
  __setStripeClientForTests(makeStubStripe());
});

beforeEach(async () => {
  // Wipe per-test state so each case can set its own swimmer count +
  // flag combo without bleed-through. Swimmers are the only thing we
  // seed; the ledger stays untouched by these checks.
  for (const id of trackedSwimmerIds.splice(0)) {
    await hardDeleteSwimmer(id);
  }
  await patchHouseholdFlags(owner.householdId, {
    usualGroupSize: null,
    alwaysChargeOneKidRate: false,
    allowFourKidLessons: false,
  });
});

afterAll(async () => {
  __setStripeClientForTests(undefined);
  for (const id of trackedSwimmerIds.splice(0)) {
    await hardDeleteSwimmer(id);
  }
  await adminDb().transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL session_replication_role = replica`);
    await tx.execute(
      sql`DELETE FROM household_balance_ledger WHERE household_id = ${owner.householdId}::uuid`,
    );
  });
  await owner.cleanup();
  await closeAdminDb();
});

describe("POST /payments/checkout-session — package group validation", () => {
  it("accepts a package at the effective group size when only the default cap applies", async () => {
    // Three active swimmers, no flags → effective = 3.
    for (const name of ["Alice", "Bea", "Cam"]) {
      const id = await insertActiveSwimmer({
        householdId: owner.householdId,
        firstName: name,
        consentBy: owner.userId,
      });
      trackedSwimmerIds.push(id);
    }

    const ok = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .set("Content-Type", "application/json")
      .send({ kind: "package", packageTier: "cannonball", swimmerCount: 3 });
    expect(ok.status).toBe(201);
  });

  it("4-swimmer family without allow_four_kid_lessons can still buy the 3-kid package (default caps at 3)", async () => {
    for (const name of ["A", "B", "C", "D"]) {
      const id = await insertActiveSwimmer({
        householdId: owner.householdId,
        firstName: name,
        consentBy: owner.userId,
      });
      trackedSwimmerIds.push(id);
    }

    // 3-kid package → effective group is 3 (capped). Accepted.
    const atCap = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .set("Content-Type", "application/json")
      .send({ kind: "package", packageTier: "cannonball", swimmerCount: 3 });
    expect(atCap.status).toBe(201);

    // 4-kid package → rejected with the dedicated 4-kid gate, which
    // runs before the general group-mismatch check so the UI can show
    // the "ask your coach" copy instead of a generic mismatch toast.
    const overCap = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .set("Content-Type", "application/json")
      .send({ kind: "package", packageTier: "cannonball", swimmerCount: 4 });
    expect(overCap.status).toBe(422);
    expect(overCap.body.error).toBe("four_kid_lessons_not_allowed");
  });

  it("4-swimmer family WITH allow_four_kid_lessons can buy the 4-kid package", async () => {
    for (const name of ["A", "B", "C", "D"]) {
      const id = await insertActiveSwimmer({
        householdId: owner.householdId,
        firstName: name,
        consentBy: owner.userId,
      });
      trackedSwimmerIds.push(id);
    }
    await patchHouseholdFlags(owner.householdId, { allowFourKidLessons: true });

    const res = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .set("Content-Type", "application/json")
      .send({ kind: "package", packageTier: "cannonball", swimmerCount: 4 });
    expect(res.status).toBe(201);
  });

  it("always_charge_one_kid_rate collapses the effective group to 1 (3-swimmer family)", async () => {
    for (const name of ["A", "B", "C"]) {
      const id = await insertActiveSwimmer({
        householdId: owner.householdId,
        firstName: name,
        consentBy: owner.userId,
      });
      trackedSwimmerIds.push(id);
    }
    await patchHouseholdFlags(owner.householdId, { alwaysChargeOneKidRate: true });

    // Private package (swimmerCount=1) is the only valid shape now.
    const privatePkg = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .set("Content-Type", "application/json")
      .send({ kind: "package", packageTier: "cannonball", swimmerCount: 1 });
    expect(privatePkg.status).toBe(201);

    // The 3-kid package no longer matches — effective is 1.
    const threeKid = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .set("Content-Type", "application/json")
      .send({ kind: "package", packageTier: "cannonball", swimmerCount: 3 });
    expect(threeKid.status).toBe(422);
    expect(threeKid.body.expectedSwimmerCount).toBe(1);
  });

  it("honors a coach-set usual_group_size override above the active-swimmer default", async () => {
    // Only one active swimmer, but the coach set usual_group_size = 2
    // (e.g. the kid regularly lessons with a friend from another family).
    const id = await insertActiveSwimmer({
      householdId: owner.householdId,
      firstName: "Solo",
      consentBy: owner.userId,
    });
    trackedSwimmerIds.push(id);
    await patchHouseholdFlags(owner.householdId, { usualGroupSize: 2 });

    const semi = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .set("Content-Type", "application/json")
      .send({ kind: "package", packageTier: "cannonball", swimmerCount: 2 });
    expect(semi.status).toBe(201);

    const privateMismatch = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .set("Content-Type", "application/json")
      .send({ kind: "package", packageTier: "cannonball", swimmerCount: 1 });
    expect(privateMismatch.status).toBe(422);
    expect(privateMismatch.body.expectedSwimmerCount).toBe(2);
  });

  it("top-ups are unrestricted — a family can top up at any swimmer count", async () => {
    // One active swimmer, default flags → effective group = 1. Still
    // allow the parent to top up at 2-kid pricing (useful for an
    // ad-hoc family lesson).
    const id = await insertActiveSwimmer({
      householdId: owner.householdId,
      firstName: "Solo",
      consentBy: owner.userId,
    });
    trackedSwimmerIds.push(id);

    const res = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .set("Content-Type", "application/json")
      .send({
        kind: "topup",
        lessonTopup: { durationMinutes: 30, swimmerCount: 2, quantity: 1 },
      });
    expect(res.status).toBe(201);
  });
});
