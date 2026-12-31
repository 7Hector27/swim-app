import { describe, expect, it } from "vitest";

import { CreateSwimmerBodySchema, UpdateSwimmerBodySchema } from "../schemas/swimmer";

function firstMessage(body: Record<string, unknown>): string | undefined {
  return UpdateSwimmerBodySchema.safeParse(body).error?.issues[0]?.message;
}

describe("swimmer input limits", () => {
  it("allows 50 letters in a name and 100 in a club", () => {
    const result = CreateSwimmerBodySchema.safeParse({
      firstName: "A".repeat(50),
      lastName: "B".repeat(50),
      birthDate: "2016-01-01",
      sex: "female",
      isPublic: false,
      clubs: [{ otherClubName: "C".repeat(100) }],
    });
    expect(result.success).toBe(true);
  });

  it("explains what to fix in plain words", () => {
    expect(firstMessage({ firstName: " " })).toBe("Enter a first name.");
    expect(firstMessage({ lastName: "B".repeat(51) })).toBe("Use 50 characters or fewer.");
    expect(firstMessage({ clubs: [{ otherClubName: "C".repeat(101) }] })).toBe(
      "Use 100 characters or fewer.",
    );
    expect(firstMessage({ birthDate: "" })).toBe("Enter a birth date.");
    expect(firstMessage({ birthDate: "1890-01-01" })).toBe(
      "Enter a birth date within the last 100 years.",
    );
  });
});
