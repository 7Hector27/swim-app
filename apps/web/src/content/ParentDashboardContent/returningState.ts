import type {
  ParentSwimmer,
  ParentSwimmerSummary,
  UpcomingLesson,
} from "@swim-app/shared";

// Discriminated state for the parent dashboard hero + Coming Up slot. The
// returning branch fires when the household has at least one completed
// lesson and nothing upcoming (see docs/plans/dashboard-returning.md). All
// other households fall through to "normal" and keep the current dashboard.
export type ReturningDashboardState =
  | { kind: "normal" }
  | { kind: "returning"; featured: FeaturedReturningSwimmer };

// Shape consumed by ReturningFamilyHero. Pronouns and copy inputs are
// resolved up front so the hero component stays a thin presentation layer.
// lastCompletedAtIso is ISO-8601 — the hero formats it into a short LA date
// at render time so the result responds to the swimmer's timezone.
export interface FeaturedReturningSwimmer {
  swimmerId: string;
  firstName: string;
  pronoun: Pronoun;
  pronounPossessive: PronounPossessive;
  lastCompletedAtIso: string;
  recentlyMasteredSkillName: string | null;
  nextSkillName: string | null;
  skillsRated: { rated: number; total: number } | null;
  bookHref: string;
}

export type Pronoun = "he" | "she" | "they";
export type PronounPossessive = "his" | "her" | "their";

// Sex is required on swimmers per packages/shared/src/schemas/swimmer.ts,
// so the "they" branch is a defensive default that only fires if the field
// is ever absent (e.g. a row written before the field was required).
export function pronounsFor(sex: ParentSwimmer["sex"] | undefined): {
  pronoun: Pronoun;
  pronounPossessive: PronounPossessive;
} {
  if (sex === "male") return { pronoun: "he", pronounPossessive: "his" };
  if (sex === "female") return { pronoun: "she", pronounPossessive: "her" };
  return { pronoun: "they", pronounPossessive: "their" };
}

export function selectReturningState(
  swimmers: ParentSwimmer[],
  summariesBySwimmer: Map<string, ParentSwimmerSummary>,
  upcomingLessons: UpcomingLesson[],
): ReturningDashboardState {
  if (upcomingLessons.length > 0) return { kind: "normal" };

  // Pick the swimmer with the most recent completed lesson. Ties resolve by
  // swimmer id so render order stays stable across requests.
  let featuredSwimmer: ParentSwimmer | null = null;
  let featuredSummary: ParentSwimmerSummary | null = null;
  for (const swimmer of swimmers) {
    const summary = summariesBySwimmer.get(swimmer.id);
    if (!summary?.lastCompletedLesson) continue;
    if (
      featuredSummary === null ||
      featuredSwimmer === null ||
      summary.lastCompletedLesson.startsAt >
        featuredSummary.lastCompletedLesson!.startsAt ||
      (summary.lastCompletedLesson.startsAt ===
        featuredSummary.lastCompletedLesson!.startsAt &&
        swimmer.id < featuredSwimmer.id)
    ) {
      featuredSwimmer = swimmer;
      featuredSummary = summary;
    }
  }

  if (featuredSwimmer === null || featuredSummary === null) {
    return { kind: "normal" };
  }
  if (featuredSummary.lastCompletedLesson === null) {
    return { kind: "normal" };
  }

  const { pronoun, pronounPossessive } = pronounsFor(featuredSwimmer.sex);

  return {
    kind: "returning",
    featured: {
      swimmerId: featuredSwimmer.id,
      firstName: featuredSwimmer.firstName,
      pronoun,
      pronounPossessive,
      lastCompletedAtIso: featuredSummary.lastCompletedLesson.startsAt,
      recentlyMasteredSkillName: featuredSummary.recentlyMasteredSkill?.skillName ?? null,
      nextSkillName: featuredSummary.nextSkill?.skillName ?? null,
      skillsRated: featuredSummary.skillsRated,
      bookHref: `/dashboard/book?swimmer=${featuredSwimmer.id}`,
    },
  };
}

// Headline + body resolve to one of two branches:
// - "happy": both a mastered skill (within 30d) and a next skill are present
// - "fallback": either piece is missing — keep the hero on-brand without
//   fabricating momentum the data doesn't support
export interface ReturningHeroCopy {
  headline: string;
  body: string;
}

export function buildReturningHeroCopy(
  featured: FeaturedReturningSwimmer,
): ReturningHeroCopy {
  const { firstName, pronoun, pronounPossessive } = featured;
  const subject = capitalizeFirst(pronoun);

  if (featured.recentlyMasteredSkillName && featured.nextSkillName) {
    return {
      headline: `${firstName} is on a roll.`,
      body: `${subject} just mastered ${featured.recentlyMasteredSkillName}. Next up is ${featured.nextSkillName}, so book ${pronounPossessive} next lesson while it's fresh.`,
    };
  }

  return {
    headline: `Keep ${firstName}'s progress going.`,
    body: `Book the next lesson to keep building on what ${pronoun} learned.`,
  };
}

function capitalizeFirst(word: string): string {
  if (word.length === 0) return word;
  return word[0]!.toUpperCase() + word.slice(1);
}
