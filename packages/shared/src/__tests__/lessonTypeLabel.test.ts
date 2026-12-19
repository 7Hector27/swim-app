import { describe, expect, it } from "vitest";

import { lessonTypeLabel } from "../lib/lessonTypeLabel";

// Guards the fix for "a 3-swimmer lesson shows 45 min semi-private".
// Lives in shared because every surface that renders a lesson-type label
// (ledger row, lesson detail, schedule, emails) calls this helper.

describe("lessonTypeLabel", () => {
  it("returns 'private' for 1 swimmer", () => {
    expect(lessonTypeLabel(1)).toBe("private");
  });

  it("returns 'semi-private' for 2 swimmers", () => {
    expect(lessonTypeLabel(2)).toBe("semi-private");
  });

  it("returns '3 swimmers' for 3 swimmers", () => {
    expect(lessonTypeLabel(3)).toBe("3 swimmers");
  });

  it("returns '4 swimmers' for 4 swimmers", () => {
    expect(lessonTypeLabel(4)).toBe("4 swimmers");
  });

  it("falls back to 'private' for zero or negative counts", () => {
    expect(lessonTypeLabel(0)).toBe("private");
    expect(lessonTypeLabel(-1)).toBe("private");
  });
});
