import { describe, expect, it } from "vitest";
import { HEAD_POSITION_SLUGS, headPositionFromGrades } from "@swim-app/shared";
import * as skillsCatalog from "../db/reference/skillsCatalog";

describe("head position overall", () => {
  it("reads slugs that exist in the skills catalog", () => {
    const catalogText = JSON.stringify(skillsCatalog);
    for (const slug of Object.values(HEAD_POSITION_SLUGS)) {
      expect(catalogText).toContain(`"slug":"${slug}"`);
    }
  });

  it("averages the rated strokes and rounds down", () => {
    expect(
      headPositionFromGrades({ "free-head-position": 4, "back-head-position-stability": 3 }),
    ).toBe(3);
  });

  it("is null until a stroke's head position is rated", () => {
    expect(headPositionFromGrades({ "core-stability": 4 })).toBeNull();
  });
});
