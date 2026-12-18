import { describe, it, expect } from "vitest";
import {
  DISTANCES_BY_COURSE,
  distanceChipsForCourse,
  isValidEventForCourse,
} from "../lib/events";

describe("DISTANCES_BY_COURSE", () => {
  it("SCY free distances use the mile family (500/1000/1650)", () => {
    expect(DISTANCES_BY_COURSE.scy.free).toEqual([25, 50, 100, 200, 500, 1000, 1650]);
  });

  it("SCM free distances use 400/800/1500 and include 100 IM", () => {
    expect(DISTANCES_BY_COURSE.scm.free).toEqual([25, 50, 100, 200, 400, 800, 1500]);
    expect(DISTANCES_BY_COURSE.scm.im).toContain(100);
  });

  it("LCM does not include 100 IM", () => {
    expect(DISTANCES_BY_COURSE.lcm.im).not.toContain(100);
    expect(DISTANCES_BY_COURSE.lcm.im).toEqual([200, 400]);
  });

  it("back/breast/fly are 25/50/100/200 across every course", () => {
    for (const course of ["scy", "scm", "lcm"] as const) {
      expect(DISTANCES_BY_COURSE[course].back).toEqual([25, 50, 100, 200]);
      expect(DISTANCES_BY_COURSE[course].breast).toEqual([25, 50, 100, 200]);
      expect(DISTANCES_BY_COURSE[course].fly).toEqual([25, 50, 100, 200]);
    }
  });
});

describe("isValidEventForCourse", () => {
  it("accepts 500 free in SCY", () => {
    expect(isValidEventForCourse(500, "free", "scy")).toBe(true);
  });
  it("rejects 500 free in LCM (not a metric event)", () => {
    expect(isValidEventForCourse(500, "free", "lcm")).toBe(false);
  });
  it("rejects 100 IM in LCM", () => {
    expect(isValidEventForCourse(100, "im", "lcm")).toBe(false);
  });
  it("accepts 100 IM in SCM and SCY", () => {
    expect(isValidEventForCourse(100, "im", "scm")).toBe(true);
    expect(isValidEventForCourse(100, "im", "scy")).toBe(true);
  });
  it("rejects an unknown stroke", () => {
    expect(isValidEventForCourse(50, "sprint", "scy")).toBe(false);
  });
});

describe("distanceChipsForCourse", () => {
  it("SCY labels 400 as '400 IM' because 400 does not exist in SCY free", () => {
    const chips = distanceChipsForCourse("scy").map((chip) => chip.label);
    expect(chips).toEqual(["25", "50", "100", "200", "400 IM", "500", "1000", "1650"]);
  });

  it("SCM shows 400 unlabeled because it exists in SCM free", () => {
    const chips = distanceChipsForCourse("scm").map((chip) => chip.label);
    expect(chips).toEqual(["25", "50", "100", "200", "400", "800", "1500"]);
  });

  it("LCM distances match SCM shape (no IM-only distances)", () => {
    const chips = distanceChipsForCourse("lcm").map((chip) => chip.label);
    expect(chips).toEqual(["25", "50", "100", "200", "400", "800", "1500"]);
  });

  it("each chip carries its distance and imOnly flag", () => {
    const scyChips = distanceChipsForCourse("scy");
    const four = scyChips.find((chip) => chip.distance === 400);
    expect(four?.imOnly).toBe(true);
    const fifty = scyChips.find((chip) => chip.distance === 50);
    expect(fifty?.imOnly).toBe(false);
  });
});
