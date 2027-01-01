// Stripe integration tests (ADR 036 Phase 3).
//
// Stripe is mocked at the service boundary (__setStripeClientForTests). We
// never call stripe.com — the stub implements the two methods the service
// touches (`checkout.sessions.create`, `checkout.sessions.retrieve`) and
// the one webhook verifier (`webhooks.constructEvent`). The tests exercise
// the real DB + the real Express app + the real pricing module; only the
// Stripe boundary is replaced.
//
// Each scenario maps to a Stripe-side risk ADR 036 §3 commits to defending:
//
//   1. Signature failure → 400, no ledger insert, no stripe_events row.
//   2. Browser cannot pass an amount — Zod `.strict()` rejects unknown
//      keys on POST /payments/checkout-session.
//   3. Browser cannot pass a household id — the id used by the webhook
//      path comes from the auth session, never the body.
//   4. Replay of the same stripe_event_id → one credit (Layer 1 dedup).
//   5. A different event for the same checkout_session_id → still one
//      credit (Layer 2 DB-level UNIQUE on
//      balance_ledger_stripe_session_uq).
//   6. Metadata-tampered amount → 200 but no credit, warn logged.
//   7. The success redirect route does not exist at /webhooks/stripe —
//      the only path that writes to the ledger is the signed webhook,
//      and a request without a signature is rejected.

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, sql } from "drizzle-orm";
import type Stripe from "stripe";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  type TestUser,
} from "./helpers";
import {
  coachNotifications,
  householdAuditLog,
  householdBalanceLedger,
  lessonEmailOutbox,
  profiles,
  stripeEvents,
} from "../../db/schema";
import { priceForLesson, packagePrice } from "@swim-app/shared";
import {
  __setStripeClientForTests,
  type StripeAdapter,
} from "../../services/stripe";
import {
  __resetSenderTransportForTests,
  __setSenderTransportForTests,
} from "../../services/emails/sender";
import type {
  EmailTransport,
  TransportResult,
  TransportSendOptions,
} from "../../services/emails/transport";

// ── Stripe test double ───────────────────────────────────────────────────────
// setup.ts seeds STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET so env.stripe
// is non-null when createApp() parses env at import-chain time. The real
// Stripe client never runs — __setStripeClientForTests injects the stub.

// Minimal state the stub carries between create/retrieve calls. Each test
// seeds a session via the `seedSession` helper so the webhook handler's
// retrieve() returns the exact amount/metadata the test needs to exercise.
interface SeededSession {
  id: string;
  amount_total: number;
  metadata: Record<string, string>;
  payment_intent: string | { id: string; payment_method: { type: string } } | null;
  // "paid" is the only value that credits; the webhook skips crediting
  // on anything else. Default to "paid" at seed time so the many
  // happy-path tests don't repeat it.
  payment_status?: Stripe.Checkout.Session.PaymentStatus;
}

const seededSessions = new Map<string, SeededSession>();

function seedSession(session: SeededSession): void {
  seededSessions.set(session.id, session);
}

function clearSeededSessions(): void {
  seededSessions.clear();
}

type ConstructEventFn = StripeAdapter["webhooks"]["constructEvent"];
type RetrieveFn = StripeAdapter["checkout"]["sessions"]["retrieve"];
type CreateFn = StripeAdapter["checkout"]["sessions"]["create"];

// Build a Stripe.Event body shape the webhook handler consumes. Real Stripe
// signs the exact bytes; our stub just parses the JSON body and treats the
// signature as a shared secret marker — verifier below matches
// `sig === "sig:<eventId>"` and rejects everything else.
function jsonBody(obj: unknown): string {
  return JSON.stringify(obj);
}

function constructEvent(rawBody: string | Buffer, signature: unknown): Stripe.Event {
  const parsed = JSON.parse(typeof rawBody === "string" ? rawBody : rawBody.toString("utf8"));
  // Signature contract for the stub: `sig:<eventId>`. Anything else throws
  // — the real Stripe SDK throws here too on invalid signatures.
  if (typeof signature !== "string" || signature !== `sig:${parsed.id}`) {
    throw new Error("stub: signature mismatch");
  }
  return parsed as Stripe.Event;
}

function makeStubStripe(): StripeAdapter {
  const constructEventStub = vi.fn(((rawBody, sig) =>
    constructEvent(rawBody as string | Buffer, sig)) as ConstructEventFn);
  const retrieveStub = vi.fn((async (id) => {
    const session = seededSessions.get(id as string);
    if (!session) throw new Error(`stub: session ${String(id)} not seeded`);
    return {
      id: session.id,
      amount_total: session.amount_total,
      metadata: session.metadata,
      payment_intent: session.payment_intent,
      payment_status: session.payment_status ?? "paid",
      // Fields the service reads but doesn't branch on; empty values keep
      // the types happy.
      currency: "usd",
      object: "checkout.session",
    } as unknown as Stripe.Response<Stripe.Checkout.Session>;
  }) as RetrieveFn);

  // Each checkout.sessions.create call returns a deterministic id derived
  // from the amount + metadata so tests can look it up by shape later. The
  // route uses the id + url only.
  let counter = 0;
  const createStub = vi.fn((async (params) => {
    counter += 1;
    const id = `cs_test_stub_${counter}_${Math.random().toString(36).slice(2, 8)}`;
    return {
      id,
      url: `https://checkout.stripe.test/${id}`,
      amount_total: params?.line_items?.[0]?.price_data?.unit_amount ?? 0,
      metadata: (params?.metadata ?? {}) as Record<string, string>,
    } as unknown as Stripe.Response<Stripe.Checkout.Session>;
  }) as CreateFn);

  // ADR 036 Phase 8 Part B — the StripeAdapter grew a `refunds.create`
  // surface for the cash-out drain. Checkout tests don't exercise it;
  // a vi.fn stub keeps the type happy.
  const refundsCreateStub = vi.fn((async () => {
    throw new Error("stub: refunds.create not expected in webhook tests");
  }) as StripeAdapter["refunds"]["create"]);

  return {
    checkout: { sessions: { create: createStub, retrieve: retrieveStub, list: vi.fn(), expire: vi.fn() } },
    webhooks: { constructEvent: constructEventStub },
    refunds: { create: refundsCreateStub },
  };
}

// ── App ──────────────────────────────────────────────────────────────────────

const app = createApp(pino({ level: "silent" }));
let owner: TestUser;

async function makeEventId(prefix: string): Promise<string> {
  return `evt_test_${prefix}_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

async function makeSessionId(prefix: string): Promise<string> {
  return `cs_test_${prefix}_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

function completedEvent(args: {
  eventId: string;
  session: SeededSession;
  type?: "checkout.session.completed" | "checkout.session.async_payment_succeeded";
}): Stripe.Event {
  return {
    id: args.eventId,
    type: args.type ?? "checkout.session.completed",
    api_version: "2024-06-20",
    created: Math.floor(Date.now() / 1000),
    data: {
      object: {
        id: args.session.id,
        amount_total: args.session.amount_total,
        metadata: args.session.metadata,
        payment_intent: args.session.payment_intent,
        object: "checkout.session",
      } as unknown as Stripe.Checkout.Session,
    },
    livemode: false,
    pending_webhooks: 0,
    request: { id: null, idempotency_key: null },
    object: "event",
  } as unknown as Stripe.Event;
}

beforeAll(async () => {
  owner = await createTestUser("stripe-owner");
  __setStripeClientForTests(makeStubStripe());
});

afterEach(async () => {
  clearSeededSessions();

  // Clean the ledger + audit + stripe_events for this household between
  // tests so the balance starts at $0 every time. The append-only trigger
  // blocks a plain DELETE, so bypass it with session_replication_role.
  await adminDb().transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL session_replication_role = replica`);
    await tx.execute(
      sql`DELETE FROM household_balance_ledger WHERE household_id = ${owner.householdId}::uuid`,
    );
  });
  await adminDb()
    .delete(householdAuditLog)
    .where(eq(householdAuditLog.householdId, owner.householdId));
  // Phase 7: the webhook now enqueues a `balance_funded` outbox row in
  // the same transaction as the ledger credit. Clear those between
  // tests so the household FK survives teardown.
  await adminDb()
    .delete(lessonEmailOutbox)
    .where(
      and(
        eq(lessonEmailOutbox.householdId, owner.householdId),
        eq(lessonEmailOutbox.event, "balance_funded"),
      ),
    );
  await adminDb().delete(stripeEvents);
});

afterAll(async () => {
  __setStripeClientForTests(undefined);
  await owner.cleanup();
  await closeAdminDb();
});

// ── Tests ────────────────────────────────────────────────────────────────────

describe("POST /webhooks/stripe", () => {
  it("rejects a request with an invalid signature with 400 and writes no ledger row", async () => {
    const sessionId = await makeSessionId("bad-sig");
    const eventId = await makeEventId("bad-sig");
    const session: SeededSession = {
      id: sessionId,
      amount_total: priceForLesson(30, 1),
      metadata: {
        kind: "topup",
        householdId: owner.householdId,
        actorId: owner.userId,
        durationMinutes: "30",
        swimmerCount: "1",
        quantity: "1",
      },
      payment_intent: "pi_test_badsig",
    };
    seedSession(session);
    const event = completedEvent({ eventId, session });

    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Stripe-Signature", "this-is-not-the-right-signature")
      .set("Content-Type", "application/json")
      .send(jsonBody(event));

    expect(res.status).toBe(400);

    const ledgerRows = await adminDb()
      .select({ id: householdBalanceLedger.id })
      .from(householdBalanceLedger)
      .where(eq(householdBalanceLedger.householdId, owner.householdId));
    expect(ledgerRows).toHaveLength(0);

    const eventRows = await adminDb()
      .select({ id: stripeEvents.stripeEventId })
      .from(stripeEvents)
      .where(eq(stripeEvents.stripeEventId, eventId));
    expect(eventRows).toHaveLength(0);
  });

  it("rejects a request with no stripe-signature header with 400 and writes no ledger row", async () => {
    const sessionId = await makeSessionId("missing-sig");
    const eventId = await makeEventId("missing-sig");
    const session: SeededSession = {
      id: sessionId,
      amount_total: priceForLesson(30, 1),
      metadata: {
        kind: "topup",
        householdId: owner.householdId,
        actorId: owner.userId,
        durationMinutes: "30",
        swimmerCount: "1",
        quantity: "1",
      },
      payment_intent: null,
    };
    seedSession(session);
    const event = completedEvent({ eventId, session });

    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Content-Type", "application/json")
      .send(jsonBody(event));

    expect(res.status).toBe(400);

    const ledgerRows = await adminDb()
      .select({ id: householdBalanceLedger.id })
      .from(householdBalanceLedger)
      .where(eq(householdBalanceLedger.householdId, owner.householdId));
    expect(ledgerRows).toHaveLength(0);
  });

  it("credits balance exactly once when the same event id is delivered twice (Layer 1 dedup)", async () => {
    const sessionId = await makeSessionId("replay-same-event");
    const eventId = await makeEventId("replay-same-event");
    const expected = priceForLesson(60, 2);
    const session: SeededSession = {
      id: sessionId,
      amount_total: expected,
      metadata: {
        kind: "topup",
        householdId: owner.householdId,
        actorId: owner.userId,
        durationMinutes: "60",
        swimmerCount: "2",
        quantity: "1",
      },
      payment_intent: "pi_test_replay",
    };
    seedSession(session);
    const event = completedEvent({ eventId, session });

    const first = await request(app)
      .post("/webhooks/stripe")
      .set("Stripe-Signature", `sig:${eventId}`)
      .set("Content-Type", "application/json")
      .send(jsonBody(event));
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ reason: "processed" });

    const second = await request(app)
      .post("/webhooks/stripe")
      .set("Stripe-Signature", `sig:${eventId}`)
      .set("Content-Type", "application/json")
      .send(jsonBody(event));
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ reason: "replay" });

    // Exactly one card_topup ledger row with the expected amount.
    const ledgerRows = await adminDb()
      .select({
        amountCents: householdBalanceLedger.amountCents,
        entryType: householdBalanceLedger.entryType,
      })
      .from(householdBalanceLedger)
      .where(eq(householdBalanceLedger.householdId, owner.householdId));
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]?.entryType).toBe("card_topup");
    expect(ledgerRows[0]?.amountCents).toBe(expected);
  });

  it("credits exactly what a booking was short by, once, with its audit row", async () => {
    const sessionId = await makeSessionId("shortfall");
    const eventId = await makeEventId("shortfall");
    // A $5.00 debt plus one 60-minute lesson for two.
    const expected = priceForLesson(60, 2) + 500;
    const session: SeededSession = {
      id: sessionId,
      amount_total: expected,
      metadata: {
        kind: "shortfall",
        householdId: owner.householdId,
        actorId: owner.userId,
        lessons: "60x2x1",
        balanceCents: "-500",
      },
      payment_intent: "pi_test_shortfall",
    };
    seedSession(session);
    const event = completedEvent({ eventId, session });
    const deliver = () =>
      request(app)
        .post("/webhooks/stripe")
        .set("Stripe-Signature", `sig:${eventId}`)
        .set("Content-Type", "application/json")
        .send(jsonBody(event));

    expect((await deliver()).body).toEqual({ reason: "processed" });
    expect((await deliver()).body).toEqual({ reason: "replay" });

    const ledgerRows = await adminDb()
      .select({
        amountCents: householdBalanceLedger.amountCents,
        entryType: householdBalanceLedger.entryType,
      })
      .from(householdBalanceLedger)
      .where(eq(householdBalanceLedger.householdId, owner.householdId));
    expect(ledgerRows).toEqual([{ amountCents: expected, entryType: "card_topup" }]);

    const auditRows = await adminDb()
      .select({ payload: householdAuditLog.payload })
      .from(householdAuditLog)
      .where(
        and(
          eq(householdAuditLog.householdId, owner.householdId),
          eq(householdAuditLog.action, "balance_card_topup"),
        ),
      );
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]?.payload).toMatchObject({ amountCents: expected, stripeSessionId: sessionId });
  });

  it("credits balance exactly once when a second, different event arrives for the same checkout session id (Layer 2 DB UNIQUE)", async () => {
    const sessionId = await makeSessionId("same-session-diff-event");
    const expected = priceForLesson(45, 1);
    const session: SeededSession = {
      id: sessionId,
      amount_total: expected,
      metadata: {
        kind: "topup",
        householdId: owner.householdId,
        actorId: owner.userId,
        durationMinutes: "45",
        swimmerCount: "1",
        quantity: "1",
      },
      payment_intent: "pi_test_dup_session",
    };
    seedSession(session);

    const firstEventId = await makeEventId("dup-session-a");
    const firstEvent = completedEvent({ eventId: firstEventId, session });
    const first = await request(app)
      .post("/webhooks/stripe")
      .set("Stripe-Signature", `sig:${firstEventId}`)
      .set("Content-Type", "application/json")
      .send(jsonBody(firstEvent));
    expect(first.status).toBe(200);
    expect(first.body.reason).toBe("processed");

    // A second completed event with a brand-new event id (passes Layer 1)
    // but the same checkout session id (Layer 2 catches it).
    const secondEventId = await makeEventId("dup-session-b");
    const secondEvent = completedEvent({ eventId: secondEventId, session });
    const second = await request(app)
      .post("/webhooks/stripe")
      .set("Stripe-Signature", `sig:${secondEventId}`)
      .set("Content-Type", "application/json")
      .send(jsonBody(secondEvent));
    expect(second.status).toBe(200);
    expect(second.body.reason).toBe("already_credited");

    const ledgerRows = await adminDb()
      .select({
        amountCents: householdBalanceLedger.amountCents,
        stripeSession: householdBalanceLedger.stripeCheckoutSessionId,
      })
      .from(householdBalanceLedger)
      .where(
        and(
          eq(householdBalanceLedger.householdId, owner.householdId),
          eq(householdBalanceLedger.entryType, "card_topup"),
        ),
      );
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]?.amountCents).toBe(expected);
    expect(ledgerRows[0]?.stripeSession).toBe(sessionId);
  });

  it("refuses to credit when the webhook amount_total does not match the pricing module (tampered metadata)", async () => {
    const sessionId = await makeSessionId("tampered-amount");
    const eventId = await makeEventId("tampered-amount");
    const expected = priceForLesson(30, 1);
    // Tamper: the metadata says (30 min, 1 swimmer) but amount_total is
    // doubled. Our pricing module says $60; Stripe says $120. Mismatch
    // → no credit.
    const session: SeededSession = {
      id: sessionId,
      amount_total: expected * 2,
      metadata: {
        kind: "topup",
        householdId: owner.householdId,
        actorId: owner.userId,
        durationMinutes: "30",
        swimmerCount: "1",
        quantity: "1",
      },
      payment_intent: "pi_tampered",
    };
    seedSession(session);
    const event = completedEvent({ eventId, session });

    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Stripe-Signature", `sig:${eventId}`)
      .set("Content-Type", "application/json")
      .send(jsonBody(event));
    expect(res.status).toBe(200);
    expect(res.body.reason).toBe("amount_mismatch");

    const ledgerRows = await adminDb()
      .select({ id: householdBalanceLedger.id })
      .from(householdBalanceLedger)
      .where(eq(householdBalanceLedger.householdId, owner.householdId));
    expect(ledgerRows).toHaveLength(0);

    // The stripe_events row stays so we don't retry on replay.
    const eventRows = await adminDb()
      .select({ processedAt: stripeEvents.processedAt })
      .from(stripeEvents)
      .where(eq(stripeEvents.stripeEventId, eventId));
    expect(eventRows).toHaveLength(1);
    expect(eventRows[0]?.processedAt).not.toBeNull();
  });

  it("refuses to credit when metadata.householdId does not match an existing household", async () => {
    // The alert goes to the active coach, so there has to be one.
    const coach = await createTestUser("stripe-uncredited-coach");
    await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, coach.userId));

    const sessionId = await makeSessionId("bad-household");
    const eventId = await makeEventId("bad-household");
    const expected = priceForLesson(30, 1);
    const session: SeededSession = {
      id: sessionId,
      amount_total: expected,
      metadata: {
        kind: "topup",
        // Valid UUID shape, but not a real household.
        householdId: "11111111-1111-1111-1111-111111111111",
        actorId: owner.userId,
        durationMinutes: "30",
        swimmerCount: "1",
        quantity: "1",
      },
      payment_intent: null,
    };
    seedSession(session);
    const event = completedEvent({ eventId, session });

    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Stripe-Signature", `sig:${eventId}`)
      .set("Content-Type", "application/json")
      .send(jsonBody(event));
    expect(res.status).toBe(200);
    expect(res.body.reason).toBe("household_missing");

    // The card was charged, so the coach is told to refund it.
    const alerts = await adminDb()
      .select({ category: coachNotifications.category, payload: coachNotifications.payload })
      .from(coachNotifications)
      .where(eq(coachNotifications.tag, `uncredited-payment:${sessionId}`));
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.category).toBe("cash_refund_needs_manual_handling");
    expect(alerts[0]?.payload).toMatchObject({ jobId: null, amountCents: expected });
    await adminDb()
      .delete(coachNotifications)
      .where(eq(coachNotifications.tag, `uncredited-payment:${sessionId}`));
    await coach.cleanup();

    // Scope to a session-id check — no card_topup or package_purchase
    // row should exist for the bad household. Global ledger emptiness
    // is not a valid assertion here: other integration tests seed
    // charge rows in their own households that persist across files.
    const ledgerRows = await adminDb()
      .select({ id: householdBalanceLedger.id })
      .from(householdBalanceLedger)
      .where(eq(householdBalanceLedger.stripeCheckoutSessionId, sessionId));
    expect(ledgerRows).toHaveLength(0);
  });

  it("refuses to credit when payment_status is 'unpaid' even on a completed event (async-funded method still settling)", async () => {
    const sessionId = await makeSessionId("unpaid");
    const eventId = await makeEventId("unpaid");
    const expected = priceForLesson(30, 1);
    const session: SeededSession = {
      id: sessionId,
      amount_total: expected,
      metadata: {
        kind: "topup",
        householdId: owner.householdId,
        actorId: owner.userId,
        durationMinutes: "30",
        swimmerCount: "1",
        quantity: "1",
      },
      payment_intent: "pi_unpaid",
      payment_status: "unpaid",
    };
    seedSession(session);
    const event = completedEvent({ eventId, session });

    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Stripe-Signature", `sig:${eventId}`)
      .set("Content-Type", "application/json")
      .send(jsonBody(event));
    expect(res.status).toBe(200);
    expect(res.body.reason).toBe("payment_not_paid");

    const ledgerRows = await adminDb()
      .select({ id: householdBalanceLedger.id })
      .from(householdBalanceLedger)
      .where(eq(householdBalanceLedger.householdId, owner.householdId));
    expect(ledgerRows).toHaveLength(0);

    // Event is recorded with processed_at set so Stripe stops retrying
    // this specific event id; the real resettlement arrives as a fresh
    // event with its own id (and the idempotency layers below the
    // payment_status gate will handle any collisions).
    const eventRows = await adminDb()
      .select({ processedAt: stripeEvents.processedAt })
      .from(stripeEvents)
      .where(eq(stripeEvents.stripeEventId, eventId));
    expect(eventRows).toHaveLength(1);
    expect(eventRows[0]?.processedAt).not.toBeNull();
  });

  it("credits a bank payment once when it clears later, and shows a Link payment as Link", async () => {
    const sessionId = await makeSessionId("bank");
    const expected = priceForLesson(30, 1);
    const session: SeededSession = {
      id: sessionId,
      amount_total: expected,
      metadata: {
        kind: "topup",
        householdId: owner.householdId,
        actorId: owner.userId,
        durationMinutes: "30",
        swimmerCount: "1",
        quantity: "1",
      },
      payment_intent: { id: "pi_bank", payment_method: { type: "link" } },
      payment_status: "unpaid",
    };
    const send = async (type: "checkout.session.completed" | "checkout.session.async_payment_succeeded") => {
      const eventId = await makeEventId("bank");
      return request(app)
        .post("/webhooks/stripe")
        .set("Stripe-Signature", `sig:${eventId}`)
        .set("Content-Type", "application/json")
        .send(jsonBody(completedEvent({ eventId, session, type })));
    };

    seedSession(session);
    expect((await send("checkout.session.completed")).body.reason).toBe("payment_not_paid");

    seedSession({ ...session, payment_status: "paid" });
    expect((await send("checkout.session.async_payment_succeeded")).body.reason).toBe("processed");
    expect((await send("checkout.session.async_payment_succeeded")).body.reason).toBe(
      "already_credited",
    );

    const history = await request(app)
      .get("/me/balance/history")
      .set("Authorization", `Bearer ${owner.accessToken}`);
    expect(history.body.entries).toHaveLength(1);
    expect(history.body.entries[0]).toMatchObject({
      entryType: "card_topup",
      amountCents: expected,
      runningBalanceCents: expected,
      paidWithLink: true,
    });
  });

  it("refuses to credit when metadata is missing the discriminator", async () => {
    const sessionId = await makeSessionId("bad-metadata");
    const eventId = await makeEventId("bad-metadata");
    const session: SeededSession = {
      id: sessionId,
      amount_total: 6_000,
      // No `kind` → discriminated-union parse fails.
      metadata: {
        householdId: owner.householdId,
        actorId: owner.userId,
      },
      payment_intent: null,
    };
    seedSession(session);
    const event = completedEvent({ eventId, session });

    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Stripe-Signature", `sig:${eventId}`)
      .set("Content-Type", "application/json")
      .send(jsonBody(event));
    expect(res.status).toBe(200);
    expect(res.body.reason).toBe("metadata_invalid");

    const ledgerRows = await adminDb()
      .select({ id: householdBalanceLedger.id })
      .from(householdBalanceLedger)
      .where(eq(householdBalanceLedger.householdId, owner.householdId));
    expect(ledgerRows).toHaveLength(0);
  });

  it("credits both package_purchase and package_bonus rows atomically on a package checkout event", async () => {
    const sessionId = await makeSessionId("pkg-complete");
    const eventId = await makeEventId("pkg-complete");
    const { priceCents, bonusCents, creditCents } = packagePrice("deep_end", 2);
    const session: SeededSession = {
      id: sessionId,
      amount_total: priceCents,
      metadata: {
        kind: "package",
        householdId: owner.householdId,
        actorId: owner.userId,
        packageTier: "deep_end",
        swimmerCount: "2",
      },
      payment_intent: "pi_pkg",
    };
    seedSession(session);
    const event = completedEvent({ eventId, session });

    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Stripe-Signature", `sig:${eventId}`)
      .set("Content-Type", "application/json")
      .send(jsonBody(event));
    expect(res.status).toBe(200);
    expect(res.body.reason).toBe("processed");

    const rows = await adminDb()
      .select({
        entryType: householdBalanceLedger.entryType,
        amountCents: householdBalanceLedger.amountCents,
        stripeSession: householdBalanceLedger.stripeCheckoutSessionId,
      })
      .from(householdBalanceLedger)
      .where(eq(householdBalanceLedger.householdId, owner.householdId));
    expect(rows).toHaveLength(2);
    const byType = new Map(rows.map((row) => [row.entryType, row.amountCents]));
    expect(byType.get("package_purchase")).toBe(priceCents);
    expect(byType.get("package_bonus")).toBe(bonusCents);
    // The balance should move by the full credit.
    const total = rows.reduce((sum, row) => sum + row.amountCents, 0);
    expect(total).toBe(creditCents);
    // Both rows share the session id.
    expect(rows.every((row) => row.stripeSession === sessionId)).toBe(true);
  });
});

// ── POST /payments/checkout-session guards ──────────────────────────────────

describe("POST /payments/checkout-session", () => {
  it("creates a Stripe session and returns the URL — amount is computed server-side from pricing inputs only", async () => {
    const res = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .set("Content-Type", "application/json")
      .send({
        kind: "topup",
        lessonTopup: { durationMinutes: 60, swimmerCount: 1, quantity: 1 },
      });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty("url");
    expect(res.body).toHaveProperty("sessionId");
    expect(typeof res.body.url).toBe("string");
    expect(res.body.url).toMatch(/^https:\/\/checkout\.stripe\.test\//);
  });

  it("rejects an amount passed in the body — Zod .strict() strips/rejects unknown keys", async () => {
    const res = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .set("Content-Type", "application/json")
      .send({
        kind: "topup",
        lessonTopup: { durationMinutes: 30, swimmerCount: 1, quantity: 1 },
        // Browser tries to override the amount.
        amountCents: 1,
      });

    expect(res.status).toBe(422);
  });

  it("rejects a householdId passed in the body — the auth session is the only source of truth", async () => {
    const res = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .set("Content-Type", "application/json")
      .send({
        kind: "topup",
        lessonTopup: { durationMinutes: 30, swimmerCount: 1, quantity: 1 },
        householdId: "99999999-9999-9999-9999-999999999999",
      });

    expect(res.status).toBe(422);
  });

  it("rejects a packagePrice passed in a package body", async () => {
    const res = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .set("Content-Type", "application/json")
      .send({
        kind: "package",
        packageTier: "cannonball",
        swimmerCount: 1,
        priceCents: 1,
      });

    expect(res.status).toBe(422);
  });

  it("rejects unauthenticated requests with 401", async () => {
    const res = await request(app)
      .post("/payments/checkout-session")
      .set("Content-Type", "application/json")
      .send({
        kind: "topup",
        lessonTopup: { durationMinutes: 30, swimmerCount: 1, quantity: 1 },
      });

    expect(res.status).toBe(401);
  });
});

// ── Multi-lesson top-up (quantity) ──────────────────────────────────────────
// ADR 036 Phase 8 Part B Stop 3 piece 8: lesson top-up accepts a
// quantity 1..20. The amount is computed server-side as
// priceForLesson × quantity, and the webhook re-multiplies from the
// metadata before crediting the ledger — so a caller that forges
// either the Stripe amount_total or the metadata quantity ends up in
// amount_mismatch instead of a free upgrade.

describe("POST /payments/checkout-session — topup quantity", () => {
  it("credits price × quantity on the ledger when the webhook fires for a multi-lesson top-up", async () => {
    const sessionId = await makeSessionId("qty-happy");
    const eventId = await makeEventId("qty-happy");
    const quantity = 3;
    const expected = priceForLesson(60, 1) * quantity;
    const session: SeededSession = {
      id: sessionId,
      amount_total: expected,
      metadata: {
        kind: "topup",
        householdId: owner.householdId,
        actorId: owner.userId,
        durationMinutes: "60",
        swimmerCount: "1",
        quantity: String(quantity),
      },
      payment_intent: "pi_qty_happy",
    };
    seedSession(session);
    const event = completedEvent({ eventId, session });

    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Stripe-Signature", `sig:${eventId}`)
      .set("Content-Type", "application/json")
      .send(jsonBody(event));
    expect(res.status).toBe(200);
    expect(res.body.reason).toBe("processed");

    const ledgerRows = await adminDb()
      .select({ amountCents: householdBalanceLedger.amountCents })
      .from(householdBalanceLedger)
      .where(
        and(
          eq(householdBalanceLedger.stripeCheckoutSessionId, sessionId),
          eq(householdBalanceLedger.entryType, "card_topup"),
        ),
      );
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]?.amountCents).toBe(expected);
  });

  it("rejects a tampered quantity — Stripe charged 1 lesson, metadata claims 3 → amount_mismatch, no credit", async () => {
    const sessionId = await makeSessionId("qty-tamper");
    const eventId = await makeEventId("qty-tamper");
    const session: SeededSession = {
      id: sessionId,
      // Stripe collected the single-lesson price…
      amount_total: priceForLesson(60, 1),
      metadata: {
        kind: "topup",
        householdId: owner.householdId,
        actorId: owner.userId,
        durationMinutes: "60",
        swimmerCount: "1",
        // …but the metadata quantity is inflated. The webhook recomputes
        // priceForLesson × 3 and the mismatch trips the amount-check.
        quantity: "3",
      },
      payment_intent: "pi_qty_tamper",
    };
    seedSession(session);
    const event = completedEvent({ eventId, session });

    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Stripe-Signature", `sig:${eventId}`)
      .set("Content-Type", "application/json")
      .send(jsonBody(event));
    expect(res.status).toBe(200);
    expect(res.body.reason).toBe("amount_mismatch");

    const ledgerRows = await adminDb()
      .select({ id: householdBalanceLedger.id })
      .from(householdBalanceLedger)
      .where(eq(householdBalanceLedger.stripeCheckoutSessionId, sessionId));
    expect(ledgerRows).toHaveLength(0);
  });

  it("rejects quantity outside 1..20 at the request boundary with 422", async () => {
    const tooLow = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .set("Content-Type", "application/json")
      .send({
        kind: "topup",
        lessonTopup: { durationMinutes: 30, swimmerCount: 1, quantity: 0 },
      });
    expect(tooLow.status).toBe(422);

    const tooHigh = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .set("Content-Type", "application/json")
      .send({
        kind: "topup",
        lessonTopup: { durationMinutes: 30, swimmerCount: 1, quantity: 21 },
      });
    expect(tooHigh.status).toBe(422);

    const notAnInt = await request(app)
      .post("/payments/checkout-session")
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .set("Content-Type", "application/json")
      .send({
        kind: "topup",
        lessonTopup: { durationMinutes: 30, swimmerCount: 1, quantity: 1.5 },
      });
    expect(notAnInt.status).toBe(422);
  });
});

// ── Success redirect is cosmetic — not a credit path ────────────────────────

describe("ADR 036 §3: success redirect never credits", () => {
  it("the Stripe success_url contains no server-side credit path — the only crediting path is the signed webhook, and an unsigned request to it 400s", async () => {
    // The /account/balance?topup=success page lives on apps/web, not on
    // the API — the API has no GET /payments/success or similar. Prove
    // the absence: a POST to /webhooks/stripe without a signature is
    // rejected, which is the only API endpoint that could credit.
    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Content-Type", "application/json")
      .send(jsonBody({ id: "evt_unsigned", type: "checkout.session.completed" }));
    expect(res.status).toBe(400);
  });
});

// ── Capturing transport for post-commit sender assertions ──────────────────
//
// The Phase 7 fix queues the sender via queueMicrotask AFTER
// `await db.transaction(...)` resolves. A test that only queries the DB
// won't catch a regression where the queue moves back inside the
// transaction — the row still gets inserted, so the row-existence check
// passes, but the email never ships until cron. Hooking the sender's
// transport lets us assert the sender actually ran right after the
// webhook returned.

interface CapturedSend {
  options: TransportSendOptions;
  at: number;
}

class CaptureTransport implements EmailTransport {
  readonly sends: CapturedSend[] = [];
  async send(opts: TransportSendOptions): Promise<TransportResult> {
    this.sends.push({ options: opts, at: Date.now() });
    return {
      ok: true,
      providerMessageId: `msg-${Math.random().toString(36).slice(2, 10)}`,
      error: null,
      errorMessage: null,
    };
  }
}

async function waitForSend(
  transport: CaptureTransport,
  predicate: (send: CapturedSend) => boolean,
  timeoutMs = 1_000,
): Promise<CapturedSend | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const match = transport.sends.find(predicate);
    if (match) return match;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return null;
}

describe("ADR 036 Phase 7: funds-added email enqueued in the same tx as the credit", () => {
  it("topup → one balance_funded row with the paid amount, zero bonus, and the post-credit balance", async () => {
    const sessionId = await makeSessionId("funded-topup");
    const eventId = await makeEventId("funded-topup");
    const expected = priceForLesson(30, 1);
    const session: SeededSession = {
      id: sessionId,
      amount_total: expected,
      metadata: {
        kind: "topup",
        householdId: owner.householdId,
        actorId: owner.userId,
        durationMinutes: "30",
        swimmerCount: "1",
        quantity: "1",
      },
      payment_intent: "pi_funded_topup",
    };
    seedSession(session);
    const event = completedEvent({ eventId, session });

    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Stripe-Signature", `sig:${eventId}`)
      .set("Content-Type", "application/json")
      .send(jsonBody(event));
    expect(res.status).toBe(200);

    const outboxRows = await adminDb()
      .select({
        id: lessonEmailOutbox.id,
        event: lessonEmailOutbox.event,
        householdId: lessonEmailOutbox.householdId,
        payload: lessonEmailOutbox.payload,
        recipientProfileIds: lessonEmailOutbox.recipientProfileIds,
      })
      .from(lessonEmailOutbox)
      .where(
        and(
          eq(lessonEmailOutbox.event, "balance_funded"),
          eq(lessonEmailOutbox.householdId, owner.householdId),
        ),
      );
    expect(outboxRows).toHaveLength(1);
    const row = outboxRows[0]!;
    expect(row.householdId).toBe(owner.householdId);
    expect(row.recipientProfileIds).toContain(owner.userId);
    const payload = row.payload as {
      type: string;
      amountPaidCents: number;
      bonusCents: number;
      newBalanceCents: number;
    };
    expect(payload.type).toBe("topup");
    expect(payload.amountPaidCents).toBe(expected);
    expect(payload.bonusCents).toBe(0);
    expect(payload.newBalanceCents).toBe(expected);
  });

  it("package → one balance_funded row with paid + bonus + new balance (sum of both ledger rows)", async () => {
    const sessionId = await makeSessionId("funded-package");
    const eventId = await makeEventId("funded-package");
    const { priceCents, bonusCents } = packagePrice("cannonball", 1);
    const session: SeededSession = {
      id: sessionId,
      amount_total: priceCents,
      metadata: {
        kind: "package",
        householdId: owner.householdId,
        actorId: owner.userId,
        packageTier: "cannonball",
        swimmerCount: "1",
      },
      payment_intent: "pi_funded_package",
    };
    seedSession(session);
    const event = completedEvent({ eventId, session });

    const res = await request(app)
      .post("/webhooks/stripe")
      .set("Stripe-Signature", `sig:${eventId}`)
      .set("Content-Type", "application/json")
      .send(jsonBody(event));
    expect(res.status).toBe(200);

    const outboxRows = await adminDb()
      .select({ payload: lessonEmailOutbox.payload })
      .from(lessonEmailOutbox)
      .where(
        and(
          eq(lessonEmailOutbox.event, "balance_funded"),
          eq(lessonEmailOutbox.householdId, owner.householdId),
        ),
      );
    expect(outboxRows).toHaveLength(1);
    const payload = outboxRows[0]!.payload as {
      type: string;
      amountPaidCents: number;
      bonusCents: number;
      newBalanceCents: number;
    };
    expect(payload.type).toBe("package");
    expect(payload.amountPaidCents).toBe(priceCents);
    expect(payload.bonusCents).toBe(bonusCents);
    expect(payload.newBalanceCents).toBe(priceCents + bonusCents);
  });

  it("replay (same event id) credits once AND emails once — no second balance_funded row on the dedup branch", async () => {
    const sessionId = await makeSessionId("funded-replay");
    const eventId = await makeEventId("funded-replay");
    const expected = priceForLesson(30, 1);
    const session: SeededSession = {
      id: sessionId,
      amount_total: expected,
      metadata: {
        kind: "topup",
        householdId: owner.householdId,
        actorId: owner.userId,
        durationMinutes: "30",
        swimmerCount: "1",
        quantity: "1",
      },
      payment_intent: "pi_funded_replay",
    };
    seedSession(session);
    const event = completedEvent({ eventId, session });

    for (let i = 0; i < 2; i++) {
      const res = await request(app)
        .post("/webhooks/stripe")
        .set("Stripe-Signature", `sig:${eventId}`)
        .set("Content-Type", "application/json")
        .send(jsonBody(event));
      expect(res.status).toBe(200);
    }

    const outboxRows = await adminDb()
      .select({ id: lessonEmailOutbox.id })
      .from(lessonEmailOutbox)
      .where(
        and(
          eq(lessonEmailOutbox.event, "balance_funded"),
          eq(lessonEmailOutbox.householdId, owner.householdId),
        ),
      );
    expect(outboxRows).toHaveLength(1);
  });
});

describe("ADR 036 Phase 7: funds-added email ships RIGHT AFTER the webhook (regression)", () => {
  it("the sender fires via a post-commit microtask — not deferred to cron — so Mailpit sees the email on the same tick as the credit", async () => {
    // Hook the sender's transport so we can observe the post-commit kick
    // actually ran. A regression that moves the queueMicrotask back
    // inside db.transaction(...) would still write the outbox row (the
    // row-existence tests above pass), but the sender's SKIP LOCKED
    // claim would skip the uncommitted row and the email would wait
    // for cron. This test fails loudly in that case.
    const transport = new CaptureTransport();
    __setSenderTransportForTests(transport);
    try {
      const sessionId = await makeSessionId("funded-microtask");
      const eventId = await makeEventId("funded-microtask");
      const expected = priceForLesson(30, 1);
      const session: SeededSession = {
        id: sessionId,
        amount_total: expected,
        metadata: {
          kind: "topup",
          householdId: owner.householdId,
          actorId: owner.userId,
          durationMinutes: "30",
          swimmerCount: "1",
          quantity: "1",
        },
        payment_intent: "pi_funded_microtask",
      };
      seedSession(session);
      const event = completedEvent({ eventId, session });

      const res = await request(app)
        .post("/webhooks/stripe")
        .set("Stripe-Signature", `sig:${eventId}`)
        .set("Content-Type", "application/json")
        .send(jsonBody(event));
      expect(res.status).toBe(200);

      // Give the post-commit microtask a short window to finish.
      // Without the fix (sender queued inside the transaction) the send
      // either never happens or picks up a NULL claim — the predicate
      // below never matches and we time out at 1s.
      const match = await waitForSend(transport, (send) =>
        send.options.subject.startsWith("Balance added: "),
      );
      expect(match).not.toBeNull();
      expect(match!.options.subject).toBe(`Balance added: $60.00`);
    } finally {
      __resetSenderTransportForTests();
    }
  });
});
