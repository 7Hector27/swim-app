import { describe, expect, it } from "vitest";

import { labelSkills } from "../lib/skillLabels";

describe("labelSkills", () => {
  it("adds the stroke only to names that repeat", () => {
    const labels = labelSkills([
      { id: "1", name: "Breakout", stroke: "free" },
      { id: "2", name: "Breakout", stroke: "fly" },
      { id: "3", name: "Body roll", stroke: "free" },
      { id: "4", name: "Reaction", stroke: null },
      { id: "5", name: "Reaction", stroke: null },
    ]);
    expect([...labels.values()]).toEqual([
      "Breakout (Freestyle)",
      "Breakout (Butterfly)",
      "Body roll",
      "Reaction",
      "Reaction",
    ]);
  });
});
