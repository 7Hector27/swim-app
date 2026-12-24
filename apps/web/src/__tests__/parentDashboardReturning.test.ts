import { describe, expect, it } from "vitest";

import type {
  ParentSwimmer,
  ParentSwimmerSummary,
  UpcomingLesson,
} from "@swim-app/shared";

import {
  buildReturningHeroCopy,
  pronounsFor,
  selectReturningState,
  type FeaturedReturningSwimmer,
} from "../content/ParentDashboardContent/returningState";

function makeSwimmer(overrides: Partial<ParentSwimmer> = {}): ParentSwimmer {
  return {
    id: "00000000-0000-0000-0000-000000000001",
    firstName: "Morgan",
    lastName: "Lee",
    birthDate: "2015-04-01",
    sex: "female",
    isPublic: false,
    createdAt: "2024-01-01T00:00:00Z",
    updatedAt: "2024-01-01T00:00:00Z",
    clubs: [],
    currentLeagues: [],
    ...overrides,
  };
}

function makeSummary(
  overrides: Partial<ParentSwimmerSummary> = {},
): ParentSwimmerSummary {
  return {
    swimmerId: "00000000-0000-0000-0000-000000000001",
    nextLesson: null,
    lastEvaluatedOn: null,
    bestEvent: null,
    onLeaderboards: false,
    lastCompletedLesson: null,
    recentlyMasteredSkill: null,
    nextSkill: null,
    skillsRated: null,
    ...overrides,
  };
}

function makeFeatured(
  overrides: Partial<FeaturedReturningSwimmer> = {},
): FeaturedReturningSwimmer {
  return {
    swimmerId: "00000000-0000-0000-0000-000000000001",
    firstName: "Aldito",
    pronoun: "he",
    pronounPossessive: "his",
    lastCompletedAtIso: "2026-12-17T20:00:00Z",
    recentlyMasteredSkillName: "back float",
    nextSkillName: "flutter kick",
    skillsRated: { rated: 7, total: 12 },
    bookHref: "/dashboard/book?swimmer=00000000-0000-0000-0000-000000000001",
    ...overrides,
  };
}

// Minimal UpcomingLesson stub — the selector only reads .length.
const UPCOMING: UpcomingLesson[] = [];
const upcoming = (count: number): UpcomingLesson[] =>
  Array.from({ length: count }, () => ({}) as unknown as UpcomingLesson);

describe("selectReturningState", () => {
  it("returns normal when the household has upcoming lessons", () => {
    const swimmer = makeSwimmer();
    const summaries = new Map([
      [
        swimmer.id,
        makeSummary({ lastCompletedLesson: { startsAt: "2026-12-17T20:00:00Z" } }),
      ],
    ]);
    expect(selectReturningState([swimmer], summaries, upcoming(1))).toEqual({
      kind: "normal",
    });
  });

  it("returns normal when no swimmer has a completed lesson", () => {
    const swimmer = makeSwimmer();
    const summaries = new Map([[swimmer.id, makeSummary()]]);
    expect(selectReturningState([swimmer], summaries, UPCOMING)).toEqual({
      kind: "normal",
    });
  });

  it("returns returning and features the swimmer with the newest completed lesson", () => {
    const alice = makeSwimmer({ id: "aaa", firstName: "Alice", sex: "female" });
    const bob = makeSwimmer({ id: "bbb", firstName: "Bob", sex: "male" });
    const summaries = new Map<string, ParentSwimmerSummary>([
      [
        alice.id,
        makeSummary({
          swimmerId: alice.id,
          lastCompletedLesson: { startsAt: "2026-12-10T20:00:00Z" },
        }),
      ],
      [
        bob.id,
        makeSummary({
          swimmerId: bob.id,
          lastCompletedLesson: { startsAt: "2026-12-17T20:00:00Z" },
          recentlyMasteredSkill: { skillName: "back float", masteredOn: "2026-12-17" },
          nextSkill: { skillName: "flutter kick" },
          skillsRated: { rated: 7, total: 12 },
        }),
      ],
    ]);
    const result = selectReturningState([alice, bob], summaries, UPCOMING);
    expect(result.kind).toBe("returning");
    if (result.kind !== "returning") return;
    expect(result.featured.swimmerId).toBe(bob.id);
    expect(result.featured.firstName).toBe("Bob");
    expect(result.featured.pronoun).toBe("he");
    expect(result.featured.pronounPossessive).toBe("his");
    expect(result.featured.recentlyMasteredSkillName).toBe("back float");
    expect(result.featured.nextSkillName).toBe("flutter kick");
    expect(result.featured.skillsRated).toEqual({ rated: 7, total: 12 });
    expect(result.featured.bookHref).toBe(`/dashboard/book?swimmer=${bob.id}`);
  });

  it("breaks ties by swimmer id so render order stays stable", () => {
    const alice = makeSwimmer({ id: "aaa", firstName: "Alice" });
    const bob = makeSwimmer({ id: "bbb", firstName: "Bob" });
    const tiedIso = "2026-12-17T20:00:00Z";
    const summaries = new Map<string, ParentSwimmerSummary>([
      [
        alice.id,
        makeSummary({
          swimmerId: alice.id,
          lastCompletedLesson: { startsAt: tiedIso },
        }),
      ],
      [
        bob.id,
        makeSummary({
          swimmerId: bob.id,
          lastCompletedLesson: { startsAt: tiedIso },
        }),
      ],
    ]);
    const forward = selectReturningState([alice, bob], summaries, UPCOMING);
    const reverse = selectReturningState([bob, alice], summaries, UPCOMING);
    expect(forward.kind).toBe("returning");
    expect(reverse.kind).toBe("returning");
    if (forward.kind !== "returning" || reverse.kind !== "returning") return;
    expect(forward.featured.swimmerId).toBe(alice.id);
    expect(reverse.featured.swimmerId).toBe(alice.id);
  });

  it("surfaces null mastered / next-skill fields to the client fallback branch", () => {
    const swimmer = makeSwimmer({ sex: "female" });
    const summaries = new Map([
      [
        swimmer.id,
        makeSummary({
          lastCompletedLesson: { startsAt: "2026-12-17T20:00:00Z" },
          recentlyMasteredSkill: null,
          nextSkill: null,
          skillsRated: null,
        }),
      ],
    ]);
    const result = selectReturningState([swimmer], summaries, UPCOMING);
    expect(result.kind).toBe("returning");
    if (result.kind !== "returning") return;
    expect(result.featured.recentlyMasteredSkillName).toBeNull();
    expect(result.featured.nextSkillName).toBeNull();
    expect(result.featured.skillsRated).toBeNull();
  });
});

describe("pronounsFor", () => {
  it("maps male to he / his", () => {
    expect(pronounsFor("male")).toEqual({ pronoun: "he", pronounPossessive: "his" });
  });

  it("maps female to she / her", () => {
    expect(pronounsFor("female")).toEqual({ pronoun: "she", pronounPossessive: "her" });
  });

  it("falls back to they / their when sex is absent", () => {
    expect(pronounsFor(undefined)).toEqual({ pronoun: "they", pronounPossessive: "their" });
  });
});

describe("buildReturningHeroCopy", () => {
  it("builds the happy-path sentence with capitalized pronoun", () => {
    const copy = buildReturningHeroCopy(makeFeatured());
    expect(copy.headline).toBe("Aldito is on a roll.");
    expect(copy.body).toBe(
      "He just mastered back float. Next up is flutter kick, so book his next lesson while it's fresh.",
    );
  });

  it("uses she / her for a female swimmer", () => {
    const copy = buildReturningHeroCopy(
      makeFeatured({ firstName: "Maya", pronoun: "she", pronounPossessive: "her" }),
    );
    expect(copy.body).toBe(
      "She just mastered back float. Next up is flutter kick, so book her next lesson while it's fresh.",
    );
  });

  it("uses they / their when sex is unknown", () => {
    const copy = buildReturningHeroCopy(
      makeFeatured({ firstName: "Taylor", pronoun: "they", pronounPossessive: "their" }),
    );
    expect(copy.body).toBe(
      "They just mastered back float. Next up is flutter kick, so book their next lesson while it's fresh.",
    );
  });

  it("switches to the fallback when the mastered skill is missing", () => {
    const copy = buildReturningHeroCopy(
      makeFeatured({ recentlyMasteredSkillName: null }),
    );
    expect(copy.headline).toBe("Keep Aldito's progress going.");
    expect(copy.body).toBe(
      "Book the next lesson to keep building on what he learned.",
    );
  });

  it("switches to the fallback when the next skill is missing", () => {
    const copy = buildReturningHeroCopy(makeFeatured({ nextSkillName: null }));
    expect(copy.headline).toBe("Keep Aldito's progress going.");
    expect(copy.body).toBe(
      "Book the next lesson to keep building on what he learned.",
    );
  });

  it("uses the correct pronoun in the fallback body", () => {
    const copy = buildReturningHeroCopy(
      makeFeatured({
        firstName: "Maya",
        pronoun: "she",
        pronounPossessive: "her",
        recentlyMasteredSkillName: null,
      }),
    );
    expect(copy.body).toBe("Book the next lesson to keep building on what she learned.");
  });
});
