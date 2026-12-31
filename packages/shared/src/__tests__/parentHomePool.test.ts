import { describe, expect, it } from "vitest";

import { CreateParentHomePoolBodySchema, PatchParentHomePoolBodySchema } from "../schemas/booking";

const POOL = {
  name: "Backyard Pool",
  address: "1 Main St",
  city: "Irvine",
  state: "CA",
  zip: "92618",
};

describe("parent home pool input", () => {
  it("trims every field and capitalizes the state", () => {
    const parsed = CreateParentHomePoolBodySchema.parse({
      ...POOL,
      name: "  Backyard Pool ",
      state: "ca",
      zip: " 92618-1234 ",
    });
    expect(parsed).toMatchObject({ name: "Backyard Pool", state: "CA", zip: "92618-1234" });
  });

  it.each([
    ["a name made of spaces", { name: "   " }],
    ["a name over 80 characters", { name: "N".repeat(81) }],
    ["an address over 120 characters", { address: "N".repeat(121) }],
    ["a blank city", { city: " " }],
    ["a state that isn't two letters", { state: "99" }],
    ["a zip that isn't five digits", { zip: "abc" }],
  ])("refuses %s when adding and editing", (_label, change) => {
    expect(CreateParentHomePoolBodySchema.safeParse({ ...POOL, ...change }).success).toBe(false);
    expect(PatchParentHomePoolBodySchema.safeParse(change).success).toBe(false);
  });
});
