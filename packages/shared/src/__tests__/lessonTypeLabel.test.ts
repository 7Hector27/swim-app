import { describe, expect, it } from "vitest";

import { lessonTypeLabel } from "../lib/lessonTypeLabel";

// Lives in shared because every surface that renders a lesson-type label
// (ledger row, lesson detail, schedule, emails) calls this helper.

describe("lessonTypeLabel", () => {
  it("returns 'private' for 1 swimmer", () => {
    expect(lessonTypeLabel(1)).toBe("private");
  });

  it("returns '2-kid' for 2 swimmers", () => {
    expect(lessonTypeLabel(2)).toBe("2-kid");
  });

  it("returns '3-kid' for 3 swimmers", () => {
    expect(lessonTypeLabel(3)).toBe("3-kid");
  });

  it("returns '4-kid' for 4 swimmers", () => {
    expect(lessonTypeLabel(4)).toBe("4-kid");
  });

  it("falls back to 'private' for zero or negative counts", () => {
    expect(lessonTypeLabel(0)).toBe("private");
    expect(lessonTypeLabel(-1)).toBe("private");
  });
});
