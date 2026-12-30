import type {
  SkillInsightGroup,
  SkillInsightSession,
  SkillInsightSkill,
  SkillInsightsResponse,
} from "@swim-app/shared";

export const LEVELS = ["Emerging", "Developing", "Competent", "Advanced", "Mastery"].map(
  (label, index) => ({ level: index + 1, label, meaning: `${label} meaning` }),
);

export function sessionIdFor(day: number): string {
  return `00000000-0000-4000-8000-0000000000${String(day).padStart(2, "0")}`;
}

export function makeSession(
  day: number,
  grade: SkillInsightSession["grade"],
  overrides: Partial<SkillInsightSession> = {},
): SkillInsightSession {
  return {
    sessionId: sessionIdFor(day),
    sessionDate: `2026-12-${String(day).padStart(2, "0")}`,
    context: "practice",
    grade,
    change: "new",
    previousGrade: null,
    previousSessionDate: null,
    leftGrade: null,
    rightGrade: null,
    measurement: null,
    capacity: null,
    faultTags: [],
    notes: [],
    correction: null,
    ...overrides,
  };
}

export function makeSkill(
  slug: string,
  name: string,
  sessions: SkillInsightSession[],
  overrides: Partial<SkillInsightSkill> = {},
): SkillInsightSkill {
  return {
    skillId: `10000000-0000-4000-8000-${slug.length.toString().padStart(12, "0")}`,
    slug,
    name,
    parentSlug: null,
    parentName: null,
    isComposite: false,
    ratedPerSide: false,
    groupSlugs: ["fundamentals"],
    currentGrade: sessions[sessions.length - 1]?.grade ?? null,
    sessions,
    status: null,
    waitingOnName: null,
    builtOn: [],
    nextLevel: null,
    measurementDirection: null,
    ...overrides,
  };
}

export function makeGroup(
  slug: string,
  name: string,
  overrides: Partial<SkillInsightGroup> = {},
): SkillInsightGroup {
  return {
    slug,
    name,
    skillSlugs: [],
    ratedCount: 0,
    totalCount: 5,
    average: null,
    firstAverage: null,
    ratedInBoth: null,
    evaluationCount: 0,
    ...overrides,
  };
}

// Three Fundamentals skills over two practices: one slipped, one holding, one
// that moved up.
export function makeInsights(
  overrides: Partial<SkillInsightsResponse> = {},
): SkillInsightsResponse {
  const skills = [
    makeSkill(
      "breath-control",
      "Breath control",
      [
        makeSession(15, 3),
        makeSession(16, 2, {
          change: "slipped",
          previousGrade: 3,
          previousSessionDate: "2026-12-15",
          faultTags: ["Holds breath"],
          notes: ["Eyes down on the push off."],
        }),
      ],
      {
        status: {
          kind: "slipped",
          fromGrade: 3,
          toGrade: 2,
          nowGrade: 2,
          lowestGrade: 2,
          context: "practice",
          fromDate: "2026-12-15",
          toDate: "2026-12-16",
          nowDate: "2026-12-16",
        },
        nextLevel: { level: 3, text: "Calm, steady exhale before every breath." },
      },
    ),
    makeSkill(
      "static-streamline",
      "Static streamline",
      [
        makeSession(15, 2),
        makeSession(16, 2, {
          change: "same",
          previousGrade: 2,
          previousSessionDate: "2026-12-15",
        }),
      ],
      { status: { kind: "holding", sessionsInRow: 2 } },
    ),
    makeSkill("core-stability", "Core stability", [
      makeSession(15, 2),
      makeSession(16, 4, {
        change: "up",
        previousGrade: 2,
        previousSessionDate: "2026-12-15",
      }),
    ]),
  ];
  return {
    levels: LEVELS,
    evaluations: [15, 16].map((day) => ({
      sessionId: sessionIdFor(day),
      sessionDate: `2026-12-${day}`,
      context: "practice" as const,
      groupSlug: "fundamentals",
      groupName: "Fundamentals",
      coachingPriority: day === 16 ? "Static streamline" : null,
    })),
    groups: [
      makeGroup("fundamentals", "Fundamentals", {
        skillSlugs: skills.map((skill) => skill.slug),
        ratedCount: 3,
        totalCount: 3,
        average: 2.7,
        firstAverage: 2.3,
        ratedInBoth: { firstAverage: 2.33, latestAverage: 2.67 },
        evaluationCount: 2,
      }),
      makeGroup("freestyle", "Freestyle"),
    ],
    skills,
    starts: [],
    nextSkillSlugs: ["breath-control", "static-streamline"],
    season: { startDate: "2026-12-15", startDateLabel: "December", skillsMovedUpCount: 1, skillsFirstRatedCount: 2 },
    ratedSkillCount: 3,
    levelCounts: [
      { grade: 2, count: 2 },
      { grade: 4, count: 1 },
    ],
    totalSkillCount: 8,
    ...overrides,
  };
}
