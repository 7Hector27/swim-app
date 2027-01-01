import { beforeEach, describe, expect, it, vi } from "vitest";
import { bookingShortfallCents } from "@swim-app/shared";

const mocks = vi.hoisted(() => ({
  loadHouseholdPricing: vi.fn(),
  getHouseholdBalance: vi.fn(),
  createSession: vi.fn(),
}));
vi.mock("../../../lib/householdPricing", () => ({
  loadHouseholdPricing: mocks.loadHouseholdPricing,
}));
vi.mock("../../balance", () => ({ getHouseholdBalance: mocks.getHouseholdBalance }));
vi.mock("../client", () => ({
  getStripe: () => ({ checkout: { sessions: { create: mocks.createSession } } }),
}));

import {
  createCheckoutSession,
  FourKidLessonsNotAllowedError,
  NoShortfallError,
} from "../checkout";
import { CheckoutMetadataSchema } from "../metadata";

const HOUSEHOLD_ID = "11111111-1111-4111-8111-111111111111";
const ACTOR_ID = "22222222-2222-4222-8222-222222222222";

function start(swimmerCount: 1 | 2 | 3 | 4, quantity: number) {
  return createCheckoutSession({
    householdId: HOUSEHOLD_ID,
    actorId: ACTOR_ID,
    siteUrl: "https://example.test",
    body: { kind: "shortfall", lessons: [{ durationMinutes: 60, swimmerCount, quantity }] },
  });
}

function chargedCents(): number {
  return mocks.createSession.mock.calls[0]![0].line_items[0].price_data.unit_amount;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadHouseholdPricing.mockResolvedValue({
    alwaysChargeOneKidRate: false,
    allowFourKidLessons: false,
  });
  mocks.getHouseholdBalance.mockResolvedValue(18_000);
  mocks.createSession.mockResolvedValue({ id: "cs_test", url: "https://checkout.test" });
});

describe("adding credit for several lessons", () => {
  it("charges exactly what the balance is missing", async () => {
    await start(1, 4);
    expect(chargedCents()).toBe(30_000);
  });

  it("gives the webhook what it needs to work out the same amount", async () => {
    await start(2, 3);
    const metadata = CheckoutMetadataSchema.parse(mocks.createSession.mock.calls[0]![0].metadata);
    if (metadata.kind !== "shortfall") throw new Error("expected shortfall metadata");
    expect(bookingShortfallCents(metadata.lessons, metadata.balanceCents)).toBe(chargedCents());
  });

  it("prices at the one-kid rate for families on it", async () => {
    mocks.loadHouseholdPricing.mockResolvedValue({
      alwaysChargeOneKidRate: true,
      allowFourKidLessons: false,
    });
    await start(2, 2);
    expect(chargedCents()).toBe(6_000);
  });

  it("opens no payment page when the balance already covers it", async () => {
    await expect(start(1, 1)).rejects.toBeInstanceOf(NoShortfallError);
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("refuses four swimmers for a family without that permission", async () => {
    await expect(start(4, 1)).rejects.toBeInstanceOf(FourKidLessonsNotAllowedError);
  });
});
