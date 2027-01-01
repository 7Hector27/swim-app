import { describe, expect, it } from "vitest";

import { rankCoachingPriorities } from "../lib/coachingPriorities";

describe("rankCoachingPriorities", () => {
  const nameBySlug = new Map([
    ["catch", "Catch"],
    ["kick", "Kick"],
  ]);
  const sortOrder = { catch: 1, kick: 1 };

  it("gives the same order however the grades arrive", () => {
    const slugsFor = (grades: Record<string, 1>) =>
      rankCoachingPriorities({ grades, graph: {}, sortOrder, nameBySlug }).map(
        (priority) => priority.targetSlug,
      );
    expect(slugsFor({ kick: 1, catch: 1 })).toEqual(["catch", "kick"]);
    expect(slugsFor({ catch: 1, kick: 1 })).toEqual(["catch", "kick"]);
  });

  it("leaves out an archived skill, which has no name", () => {
    const priorities = rankCoachingPriorities({
      grades: { "old-skill": 1, kick: 2 },
      graph: {},
      sortOrder,
      nameBySlug,
    });
    expect(priorities.map((priority) => priority.targetName)).toEqual(["Kick"]);
  });
});
