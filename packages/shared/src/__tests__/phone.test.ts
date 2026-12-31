import { describe, expect, it } from "vitest";

import { SignUpBodySchema } from "../schemas/auth";
import { RenameHouseholdBodySchema } from "../schemas/households";

const PHONE = SignUpBodySchema.shape.phone;

describe("signup phone", () => {
  it("accepts ten digits, or blank sent as null", () => {
    expect(PHONE.safeParse("(562) 555-0100").success).toBe(true);
    expect(PHONE.safeParse(null).success).toBe(true);
  });

  it("rejects anything else with the same message as the account page", () => {
    const result = PHONE.safeParse("555-0100");
    expect(result.error?.issues[0]?.message).toBe("Enter a 10-digit phone number.");
  });
});

describe("household name", () => {
  it("rejects a name made only of spaces and trims the rest", () => {
    expect(RenameHouseholdBodySchema.safeParse({ name: "   " }).success).toBe(false);
    expect(RenameHouseholdBodySchema.parse({ name: " Rivera " }).name).toBe("Rivera");
  });
});
