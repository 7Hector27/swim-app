import { describe, expect, it } from "vitest";

import { nextRadioIndex } from "@/lib/radioGroupKeys";

describe("nextRadioIndex", () => {
  it.each([
    ["ArrowRight", 0, 1],
    ["ArrowDown", 2, 0],
    ["ArrowLeft", 0, 2],
    ["ArrowUp", 2, 1],
    ["Home", 2, 0],
    ["End", 0, 2],
  ])("%s from %i goes to %i", (key, currentIndex, expected) => {
    expect(nextRadioIndex(key, currentIndex, [false, false, false])).toBe(expected);
  });

  it("skips disabled choices and stays put when only one is left", () => {
    expect(nextRadioIndex("ArrowRight", 2, [true, false, false])).toBe(1);
    expect(nextRadioIndex("Home", 2, [true, true, false])).toBe(2);
    expect(nextRadioIndex("ArrowLeft", 2, [true, true, false])).toBe(2);
  });

  it("ignores other keys", () => {
    expect(nextRadioIndex("Tab", 0, [false, false])).toBeNull();
  });
});
