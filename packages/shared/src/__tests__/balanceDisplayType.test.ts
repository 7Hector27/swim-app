import { describe, expect, it } from "vitest";

import { balanceDisplayType } from "../lib/balanceDisplayType";
import { BalanceEntryTypeSchema } from "../schemas/payments";

describe("balanceDisplayType", () => {
  it("returns a non-empty label for every BalanceEntryType", () => {
    for (const entryType of BalanceEntryTypeSchema.options) {
      const label = balanceDisplayType({ entryType, reason: null });
      expect(label, `missing label for ${entryType}`).toBeTruthy();
      // The label must never leak the raw DB enum value — those read
      // like `cash_refund` / `balance_writeoff` and would surface in the
      // parent-facing history otherwise.
      expect(label).not.toBe(entryType);
    }
  });

  it("appends the reason for coach adjustments when present", () => {
    expect(
      balanceDisplayType({ entryType: "coach_adjustment", reason: "late cancel" }),
    ).toBe("Jason adjusted · late cancel");
    expect(
      balanceDisplayType({ entryType: "coach_adjustment", reason: null }),
    ).toBe("Jason adjusted");
  });

  it("labels cash_refund and balance_writeoff in plain language", () => {
    expect(balanceDisplayType({ entryType: "cash_refund", reason: null })).toBe(
      "Refunded to your card",
    );
    expect(
      balanceDisplayType({ entryType: "balance_writeoff", reason: null }),
    ).toBe("Unused bonus credit forfeited");
  });

  it("appends swimmer names and LA lesson time to lesson-tied entries", () => {
    // Dec 16, 2026 at 00:30 UTC → 4:30 PM PST on Dec 15, then Dec 16 PST
    // in the LA calendar below. Pick a clearly-afternoon-LA timestamp so
    // the AM/PM assertion isn't ambiguous.
    const startsAt = "2026-12-17T00:30:00.000Z"; // 4:30 PM PST on Dec 16
    expect(
      balanceDisplayType({
        entryType: "lesson_charge",
        reason: null,
        lessonStartsAt: startsAt,
        lessonSwimmerNames: "Lily, Aldito",
      }),
    ).toBe("Lesson · Lily, Aldito · Dec 16, 4:30 PM");
    expect(
      balanceDisplayType({
        entryType: "refund_to_balance",
        reason: null,
        lessonStartsAt: startsAt,
        lessonSwimmerNames: "Lily",
      }),
    ).toBe("Refund · Lily · Dec 16, 4:30 PM");
    expect(
      balanceDisplayType({
        entryType: "free_lesson",
        reason: null,
        lessonStartsAt: startsAt,
        lessonSwimmerNames: "Aldito",
      }),
    ).toBe("Free lesson · Aldito · Dec 16, 4:30 PM");
  });

  it("falls back to the base label when the lesson can't be joined", () => {
    // Deleted or anonymized lesson: the row has no metadata, so the
    // enhanced label gracefully degrades to the plain word.
    expect(
      balanceDisplayType({
        entryType: "lesson_charge",
        reason: null,
        lessonStartsAt: null,
        lessonSwimmerNames: null,
      }),
    ).toBe("Lesson");
    expect(
      balanceDisplayType({
        entryType: "refund_to_balance",
        reason: null,
        lessonStartsAt: null,
        lessonSwimmerNames: null,
      }),
    ).toBe("Refund");
  });
});
