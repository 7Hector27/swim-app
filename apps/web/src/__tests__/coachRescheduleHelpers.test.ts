import { describe, expect, it } from "vitest";

import {
  joinNames,
  moveErrorCopy,
  priceChangeCents,
  priceChangeLabel,
} from "../content/CoachRescheduleContent/helpers";

describe("priceChangeCents", () => {
  it("scales the amount already charged, not today's rate", () => {
    // $50 for 30 minutes is below the current card on purpose.
    expect(priceChangeCents({ chargeAmountCents: 5000, currentMinutes: 30, newMinutes: 60 })).toBe(5000);
    expect(priceChangeCents({ chargeAmountCents: 12000, currentMinutes: 60, newMinutes: 45 })).toBe(-3000);
  });

  it("keeps free lessons free", () => {
    expect(priceChangeCents({ chargeAmountCents: null, currentMinutes: 30, newMinutes: 60 })).toBe(0);
  });
});

describe("priceChangeLabel", () => {
  it("names the direction", () => {
    expect(priceChangeLabel(0)).toBe("No change");
    expect(priceChangeLabel(3000)).toBe("$30.00 more");
    expect(priceChangeLabel(-3000)).toBe("$30.00 less");
  });
});

describe("moveErrorCopy", () => {
  it("speaks to the coach", () => {
    const message = "shared copy";
    expect(moveErrorCopy({ code: "insufficient_balance", message, isCustom: false })).toContain(
      "The family's balance",
    );
    expect(moveErrorCopy({ code: "slot_unavailable", message, isCustom: true })).toContain(
      "You have another lesson then",
    );
    expect(moveErrorCopy({ code: "start_in_past", message, isCustom: true })).toContain(
      "already passed",
    );
    expect(moveErrorCopy({ code: "slot_unavailable", message, isCustom: false })).toBe(message);
  });
});

describe("joinNames", () => {
  it("reads as a sentence", () => {
    expect(joinNames(["Timmy"])).toBe("Timmy");
    expect(joinNames(["Timmy", "Ana"])).toBe("Timmy and Ana");
  });
});
