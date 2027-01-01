import { describe, it, expect } from "vitest";

import { formatSignedDollars } from "@/components/BalanceHistory";
import { formatBalanceCoverage } from "@/lib/formatBalanceCoverage";
import { formatDollars } from "@/lib/formatDollars";

describe("formatDollars", () => {
  it("formats zero as $0.00", () => {
    expect(formatDollars(0)).toBe("$0.00");
  });

  it("pads the cents portion to two digits", () => {
    expect(formatDollars(5)).toBe("$0.05");
    expect(formatDollars(60)).toBe("$0.60");
    expect(formatDollars(600)).toBe("$6.00");
  });

  it("thousand-separates the dollars portion", () => {
    expect(formatDollars(120_000)).toBe("$1,200.00");
    expect(formatDollars(1_234_567)).toBe("$12,345.67");
  });

  it("prefixes a minus sign on negative amounts", () => {
    expect(formatDollars(-6_000)).toBe("-$60.00");
  });
});

describe("formatSignedDollars", () => {
  it("prefixes + on positive amounts (money arriving)", () => {
    expect(formatSignedDollars(10_800)).toBe("+$108.00");
  });

  it("formats negative amounts with a U+2212 minus (not a hyphen)", () => {
    expect(formatSignedDollars(-6_000)).toBe("\u2212$60.00");
  });

  it("renders zero without a sign", () => {
    expect(formatSignedDollars(0)).toBe("$0.00");
  });

  it("makes a package_purchase look like money arriving (positive, +)", () => {
    // Regression guard: a package_purchase row's amount_cents is positive
    // (the balance credit), so the history row shows +$X.XX — never -$X.XX.
    const packagePurchaseCents = 10_800;
    expect(formatSignedDollars(packagePurchaseCents).startsWith("+$")).toBe(true);
  });
});

describe("formatBalanceCoverage", () => {
  it.each([0, 500, 5_999])("says %i cents is not enough for a lesson", (balanceCents) => {
    expect(formatBalanceCoverage(balanceCents, 0)).toBe("Not quite enough for a 30-minute lesson");
  });

  it.each([6_000, 11_999])("says %i cents is enough for one more lesson", (balanceCents) => {
    expect(formatBalanceCoverage(balanceCents, 0.5)).toBe("Enough for 1 more 30-minute lesson");
  });

  it("uses singular 'hour' at exactly 1", () => {
    expect(formatBalanceCoverage(12_000, 1)).toBe("About 1 hour of one-on-one lessons");
  });

  it("shows halves with one decimal", () => {
    expect(formatBalanceCoverage(68_400, 5.5)).toBe("About 5.5 hours of one-on-one lessons");
  });
});
