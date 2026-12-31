import { describe, expect, it } from "vitest";

import { parseMovedFrom } from "@/content/ParentDashboardContent/helpers";

describe("parseMovedFrom", () => {
  it("keeps a real date", () => {
    expect(parseMovedFrom("2027-01-04T17:00:00.000Z")).toBe("2027-01-04T17:00:00.000Z");
  });

  it.each([undefined, "", "garbage", ["2027-01-04T17:00:00.000Z", "x"]])("drops %j", (rawValue) => {
    expect(parseMovedFrom(rawValue)).toBeUndefined();
  });
});
