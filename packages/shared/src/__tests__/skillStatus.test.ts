import { describe, expect, it } from "vitest";
import {
  buildSkillSessions,
  classifySkill,
  compareGrades,
  findWaitingFoundation,
  skillPace,
  type RatingContext,
  type SessionRatingRecord,
  type SkillSession,
} from "../lib/skillStatus";
import type { BuiltOnGraph, GradeMap, SkillGrade } from "../lib/dependencyMap";

interface RatingOptions {
  slug?: string;
  context?: RatingContext;
  side?: "left" | "right";
  sessionId?: string;
  voided?: boolean;
  superseded?: boolean;
}

const TODAY = "2026-12-30";

function rate(day: number, grade: SkillGrade, options: RatingOptions = {}): SessionRatingRecord {
  const sessionDate = `2026-12-${String(day).padStart(2, "0")}`;
  const context = options.context ?? "practice";
  return {
    skillSlug: options.slug ?? "skill",
    side: options.side ?? null,
    grade: typeof grade === "number" ? grade : grade === "not_legal" ? 1 : null,
    notLegal: grade === "not_legal",
    noConcept: grade === "no_concept",
    ratedAt: `${sessionDate}T18:00:00.000Z`,
    voidedAt: options.voided ? "2026-12-30T00:00:00.000Z" : null,
    supersededAt: options.superseded ? "2026-12-30T00:00:00.000Z" : null,
    sessionId: options.sessionId ?? `${sessionDate}-${context}`,
    sessionDate,
    context,
  };
}

function sessionsOf(...ratings: SessionRatingRecord[]): SkillSession[] {
  return buildSkillSessions(ratings)["skill"] ?? [];
}

function statusOf(
  ratings: SessionRatingRecord[],
  otherGrades: GradeMap = {},
  graph: BuiltOnGraph = {},
  today = TODAY,
) {
  const sessions = sessionsOf(...ratings);
  const current = sessions[sessions.length - 1]?.grade ?? null;
  return classifySkill("skill", sessions, { ...otherGrades, skill: current }, graph, today);
}

describe("compareGrades", () => {
  it("puts not legal and no concept below level 1", () => {
    expect(compareGrades("not_legal", 1)).toBe("up");
    expect(compareGrades(1, "no_concept")).toBe("slipped");
    expect(compareGrades("no_concept", "not_legal")).toBe("same");
  });
});

describe("buildSkillSessions", () => {
  it("returns sessions oldest first, whatever order the ratings come in", () => {
    const sessions = sessionsOf(rate(16, 3), rate(10, 1), rate(12, 2));
    expect(sessions.map((session) => session.grade)).toEqual([1, 2, 3]);
  });

  it("goes by the evaluation date, not by when it was typed in", () => {
    const enteredLate = { ...rate(8, 1), ratedAt: "2026-12-20T18:00:00.000Z" };
    const sessions = sessionsOf(rate(17, 3), enteredLate);
    expect(sessions.map((session) => session.grade)).toEqual([1, 3]);
    expect(sessions[1]?.change).toBe("up");
  });

  it("takes the later entry when two evaluations share a date", () => {
    const evening = {
      ...rate(16, 4, { sessionId: "evening" }),
      ratedAt: "2026-12-17T03:00:00.000Z",
    };
    const earlier = {
      ...rate(16, 2, { sessionId: "afternoon" }),
      ratedAt: "2026-12-17T01:00:00.000Z",
    };
    expect(sessionsOf(evening, earlier).map((session) => session.grade)).toEqual([2, 4]);
  });

  it("skips voided and superseded ratings", () => {
    const sessions = sessionsOf(
      rate(10, 2),
      rate(12, 5, { voided: true }),
      rate(14, 1, { superseded: true }),
      rate(14, 3),
    );
    expect(sessions.map((session) => session.grade)).toEqual([2, 3]);
  });

  it("compares only with the last session in the same context", () => {
    const sessions = sessionsOf(
      rate(10, 4, { context: "drill" }),
      rate(12, 2, { context: "race" }),
      rate(14, 3, { context: "drill" }),
    );
    expect(sessions.map((session) => session.change)).toEqual(["new", "new", "slipped"]);
    expect(sessions[2]).toMatchObject({ previousGrade: 4, previousSessionDate: "2026-12-10" });
  });

  it("uses the weaker side", () => {
    const sessions = sessionsOf(rate(10, 4, { side: "left" }), rate(10, 2, { side: "right" }));
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.grade).toBe(2);
  });

  it("carries the other side forward when only one side is rated", () => {
    const sessions = sessionsOf(
      rate(10, 4, { side: "left" }),
      rate(10, 2, { side: "right" }),
      rate(12, 3, { side: "left" }),
    );
    expect(sessions[1]).toMatchObject({ grade: 2, change: "same" });
  });

  it("keeps each skill's history apart, so a split skill starts fresh", () => {
    const bySkill = buildSkillSessions([
      rate(10, 3, { slug: "old-skill" }),
      rate(12, 2, { slug: "new-half" }),
    ]);
    expect(bySkill["old-skill"]).toHaveLength(1);
    expect(bySkill["new-half"]).toMatchObject([{ grade: 2, change: "new" }]);
  });
});

describe("classifySkill: slipped", () => {
  it("flags a drop in the same context", () => {
    expect(statusOf([rate(15, 3), rate(16, 2)])).toEqual({
      kind: "slipped",
      fromGrade: 3,
      toGrade: 2,
      nowGrade: 2,
      lowestGrade: 2,
      context: "practice",
      fromDate: "2026-12-15",
      toDate: "2026-12-16",
      nowDate: "2026-12-16",
    });
  });

  it("does not flag a lower grade in a different context", () => {
    expect(statusOf([rate(15, 5, { context: "drill" }), rate(16, 3, { context: "race" })])).toBeNull();
  });

  it("clears once a later session recovers", () => {
    expect(statusOf([rate(14, 4), rate(15, 3), rate(16, 4)])).toBeNull();
    expect(statusOf([rate(14, 3), rate(15, 2), rate(16, 5)])).toBeNull();
  });

  it("stays when the lower level is rated again", () => {
    expect(statusOf([rate(14, 3), rate(15, 2), rate(16, 2), rate(18, 2)])).toMatchObject({
      kind: "slipped",
      fromGrade: 3,
      toGrade: 2,
      fromDate: "2026-12-14",
      toDate: "2026-12-15",
    });
  });

  it("stays while only part of the way back", () => {
    expect(statusOf([rate(14, 4), rate(15, 2), rate(16, 3)])).toMatchObject({
      kind: "slipped",
      fromGrade: 4,
      toGrade: 2,
      nowGrade: 3,
    });
  });

  it("dates the level it is at now, not the dip or a repeat of the same level", () => {
    const status = statusOf([rate(10, 3), rate(12, 1), rate(14, 2), rate(16, 2)]);
    expect(status).toMatchObject({
      lowestGrade: 1,
      toDate: "2026-12-12",
      nowGrade: 2,
      nowDate: "2026-12-14",
    });
  });

  it("remembers the lowest level across a second drop", () => {
    const status = statusOf([rate(10, 5), rate(12, 1), rate(14, 4), rate(16, 3)]);
    expect(status).toMatchObject({ fromGrade: 5, toGrade: 3, nowGrade: 3, lowestGrade: 1 });
  });

  it("needs the level before the first of two drops", () => {
    const drops = [rate(10, 4), rate(12, 3), rate(14, 2)];
    expect(statusOf(drops)).toMatchObject({
      fromGrade: 4,
      toGrade: 2,
      fromDate: "2026-12-10",
      toDate: "2026-12-14",
    });
    expect(statusOf([...drops, rate(16, 3)])?.kind).toBe("slipped");
    expect(statusOf([...drops, rate(16, 4)])).toBeNull();
  });

  it("ages out 30 days after the drop, even if the lower level was rated since", () => {
    const ratings = [rate(1, 4), rate(2, 3), rate(20, 3)];
    expect(statusOf(ratings, {}, {}, "2027-01-01")?.kind).toBe("slipped");
    expect(statusOf(ratings, {}, {}, "2027-01-02")).toBeNull();
  });

  it("starts fresh when a new drop comes after the old slip has expired", () => {
    const later = (sessionDate: string, grade: SkillGrade) => ({
      ...rate(1, grade),
      sessionDate,
      sessionId: sessionDate,
      ratedAt: `${sessionDate}T18:00:00.000Z`,
    });
    const ratings = [rate(1, 5), rate(2, 3), rate(20, 3), later("2027-02-10", 2)];
    expect(statusOf(ratings, {}, {}, "2027-02-11")).toMatchObject({
      kind: "slipped",
      fromGrade: 3,
      lowestGrade: 2,
      fromDate: "2026-12-20",
      toDate: "2027-02-10",
    });
    // Back at 3, the level of the new slip, not at 5.
    const recovered = [...ratings, later("2027-02-12", 3)];
    expect(statusOf(recovered, {}, {}, "2027-02-13")).toBeNull();
  });

  it("falls through to holding once a low skill's slip is too old", () => {
    const ratings = [rate(1, 3), rate(2, 2), rate(20, 2)];
    expect(statusOf(ratings, {}, {}, "2027-01-02")).toEqual({ kind: "holding", sessionsInRow: 2 });
  });

  it("is not cleared by a rating in another context", () => {
    const status = statusOf([rate(14, 4), rate(15, 3), rate(16, 5, { context: "drill" })]);
    expect(status).toMatchObject({ kind: "slipped", context: "practice" });
  });

  it("follows slips in two contexts apart, naming the newest drop", () => {
    const drill = { context: "drill" } as const;
    const both = [rate(10, 5, drill), rate(11, 4), rate(12, 3), rate(14, 4, drill)];
    expect(statusOf(both)).toMatchObject({ context: "drill", fromGrade: 5, toGrade: 4 });

    const drillRecovered = [...both, rate(16, 5, drill)];
    expect(statusOf(drillRecovered)).toMatchObject({ context: "practice", fromGrade: 4, toGrade: 3 });
    expect(statusOf([...drillRecovered, rate(18, 4)])).toBeNull();
  });

  it("comes before waiting and holding", () => {
    const status = statusOf([rate(15, 2), rate(16, 1)], { base: 1 }, { skill: ["base"] });
    expect(status?.kind).toBe("slipped");
  });
});

// The Evaluations tab counts sessions whose change is "slipped". Overview lists
// skills whose status is. This walks every history of four ratings.
describe("slipped sessions and open slips agree", () => {
  const options = ([1, 2, 3] as const).flatMap((grade) =>
    (["drill", "practice"] as const).map((context) => ({ grade, context })),
  );
  const histories = options.flatMap((first) =>
    options.flatMap((second) =>
      options.flatMap((third) => options.map((fourth) => [first, second, third, fourth])),
    ),
  );
  const checked = histories.map((history) => {
    const ratings = history.map(({ grade, context }, index) => rate(10 + index, grade, { context }));
    return { sessions: sessionsOf(...ratings), status: statusOf(ratings) };
  });

  it("gives every recent drop that hasn't recovered a slipped status", () => {
    const unrecovered = checked.filter(({ sessions }) =>
      sessions.some(
        (session, index) =>
          session.change === "slipped" &&
          !sessions
            .slice(index + 1)
            .some(
              (later) =>
                later.context === session.context &&
                Number(later.grade) >= Number(session.previousGrade),
            ),
      ),
    );
    expect(unrecovered.length).toBeGreaterThan(0);
    expect(unrecovered.filter(({ status }) => status?.kind !== "slipped")).toEqual([]);
  });

  it("only calls a skill slipped when one of its sessions counted the drop", () => {
    const slipped = checked.flatMap(({ sessions, status }) =>
      status?.kind === "slipped" ? [{ sessions, status }] : [],
    );
    expect(slipped.length).toBeGreaterThan(0);
    for (const { sessions, status } of slipped) {
      const drop = sessions.find((session) => session.sessionDate === status.toDate);
      expect(drop).toMatchObject({ change: "slipped", context: status.context });
    }
  });
});

describe("classifySkill: waiting", () => {
  const graph: BuiltOnGraph = { skill: ["base"], base: ["root"] };

  it("names the skill underneath", () => {
    expect(statusOf([rate(16, 2)], { base: 2 }, graph)).toEqual({
      kind: "waiting",
      foundationSlug: "base",
      foundationGrade: 2,
    });
  });

  it("comes before holding", () => {
    expect(statusOf([rate(15, 2), rate(16, 2)], { base: 1 }, graph)?.kind).toBe("waiting");
  });

  it("names the deepest weak skill", () => {
    expect(findWaitingFoundation("skill", { skill: 2, base: 2, root: 1 }, graph)).toBe("root");
  });

  it("stops before a deeper skill that is stronger than the one waiting", () => {
    expect(findWaitingFoundation("skill", { skill: 1, base: 1, root: 2 }, graph)).toBe("base");
  });

  it("ignores a foundation that is stronger", () => {
    expect(findWaitingFoundation("skill", { skill: 1, base: 2 }, graph)).toBeNull();
  });

  it("ignores a foundation that was never rated", () => {
    expect(findWaitingFoundation("skill", { skill: 2 }, graph)).toBeNull();
  });

  it("ignores skills that are Competent or better", () => {
    expect(findWaitingFoundation("skill", { skill: 3, base: 1 }, graph)).toBeNull();
  });

  it("treats a not legal foundation as weaker", () => {
    expect(findWaitingFoundation("skill", { skill: 1, base: "not_legal" }, graph)).toBe("base");
  });

  it("never names the skill itself when the graph loops", () => {
    const loop: BuiltOnGraph = { skill: ["base"], base: ["skill"] };
    expect(findWaitingFoundation("skill", { skill: 2, base: 2 }, loop)).toBe("base");
  });
});

describe("classifySkill: holding", () => {
  it("needs two low sessions in a row", () => {
    expect(statusOf([rate(16, 2)])).toBeNull();
    expect(statusOf([rate(15, 2), rate(16, 2)])).toEqual({ kind: "holding", sessionsInRow: 2 });
  });

  it("counts sessions in any context", () => {
    const status = statusOf([rate(15, 1, { context: "drill" }), rate(16, 2)]);
    expect(status).toEqual({ kind: "holding", sessionsInRow: 2 });
  });

  it("restarts the count after a stronger session", () => {
    const ratings = [rate(13, 2), rate(14, 3, { context: "drill" }), rate(16, 2)];
    expect(statusOf(ratings)).toBeNull();
  });

  it("counts not legal and no concept as low", () => {
    expect(statusOf([rate(15, "no_concept"), rate(16, "not_legal")])?.kind).toBe("holding");
  });

  it("does not count a voided session", () => {
    expect(statusOf([rate(15, 2, { voided: true }), rate(16, 2)])).toBeNull();
  });
});

describe("skillPace", () => {
  it("divides levels gained by the evaluations after the first", () => {
    const sessions = sessionsOf(rate(1, 1), rate(2, 1), rate(3, 2), rate(4, 2), rate(5, 3), rate(6, 4));
    expect(skillPace(sessions)).toEqual({
      levelsGained: 3,
      levelsPerEvaluation: 0.6,
      sessionCount: 6,
    });
  });

  it("is null with one session", () => {
    expect(skillPace(sessionsOf(rate(1, 2)))).toBeNull();
  });
});
