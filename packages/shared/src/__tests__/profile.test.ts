import { describe, expect, it } from "vitest";

import { PatchMeBodySchema } from "../schemas/profile";

describe("PatchMeBodySchema phone", () => {
  it.each(["5625550100", "(562) 555-0100", "562.555.0100", "+1 562 555 0100", "1-562-555-0100", null])(
    "accepts %j",
    (phone) => {
      expect(PatchMeBodySchema.safeParse({ phone }).success).toBe(true);
    },
  );

  it.each(["not a phone", "555-0100", "25625550100", "5625550100 x12", "562555010012"])(
    "rejects %j with a plain message",
    (phone) => {
      const result = PatchMeBodySchema.safeParse({ phone });
      expect(result.error?.issues[0]?.message).toBe("Enter a 10-digit phone number.");
    },
  );
});

describe("PatchMeBodySchema fullName", () => {
  it("explains a blank name plainly", () => {
    const result = PatchMeBodySchema.safeParse({ fullName: "  " });
    expect(result.error?.issues[0]?.message).toBe("Enter your name.");
  });
});
