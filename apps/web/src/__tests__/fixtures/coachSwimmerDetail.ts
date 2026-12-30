import type { CoachSwimmerDetail } from "@swim-app/shared";

export function makeCoachSwimmerDetail(
  overrides: Partial<CoachSwimmerDetail> = {},
): CoachSwimmerDetail {
  return {
    id: "00000000-0000-0000-aaaa-000000000001",
    firstName: "Alex",
    lastName: "Smith",
    age: 12,
    sex: "male",
    isPublic: false,
    birthDate: "2013-01-01",
    birthMonthYear: "2013-01",
    householdId: "00000000-0000-0000-0000-000000000ff0",
    householdName: "Smith",
    currentLeagues: [],
    clubs: [],
    members: [],
    memberNames: [],
    lastLesson: null,
    nextLesson: null,
    homePool: null,
    lastEvaluatedAt: null,
    lessonStats: { completedCount: 0, firstLessonAt: null },
    recentBests: null,
    createdAt: "2024-01-01T00:00:00Z",
    updatedAt: "2024-01-01T00:00:00Z",
    ...overrides,
  };
}
