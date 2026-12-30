// Skill classification for the coach swimmer page: which skills slipped, which
// are waiting on something underneath, and which are holding.
//
// Everything here works from data the caller passes in (ratings, the built-on
// graph, sort order). No skill slug, group or level name is hard-coded, so a
// new skill tree needs no change. History belongs to a skill slug: a skill that
// is split gets new slugs, so the new skills start with no sessions while the
// old one keeps its own.

import { z } from "zod";

import {
  SkillGradeSchema,
  findDeepestLowFoundation,
  latestEffectiveRatings,
  weakerSideGrade,
  type BuiltOnGraph,
  type GradeMap,
  type RatingRecord,
  type SkillGrade,
  type SortOrderMap,
} from "./dependencyMap";

// "Developing or lower" on the 1 to 5 rating scale. findDeepestLowFoundation
// uses the same cut-off for a low skill.
export const LOW_LEVEL_MAX = 2;

// How many rated sessions in a row a low skill needs before it is holding.
export const HOLDING_MIN_SESSIONS = 2;

// How long a slip stays listed, counted from the day of the drop.
export const SLIP_WINDOW_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export const RatingContextSchema = z.enum(["drill", "practice", "race"]);
export type RatingContext = z.infer<typeof RatingContextSchema>;

// Against the last rating in the same context. "new" means the skill had never
// been rated in that context before.
export const SkillChangeSchema = z.enum(["up", "slipped", "same", "new"]);
export type SkillChange = z.infer<typeof SkillChangeSchema>;

export type SessionRatingRecord = RatingRecord & {
  sessionId: string;
  sessionDate: string;
  context: RatingContext;
};

export const SkillSessionSchema = z.object({
  sessionId: z.string().uuid(),
  sessionDate: z.string().date(),
  context: RatingContextSchema,
  // The skill's grade after this session. Per-side skills use the weaker side,
  // carrying the other side forward when only one was rated.
  grade: SkillGradeSchema,
  change: SkillChangeSchema,
  // The grade this one was compared with. Null when change is "new".
  previousGrade: SkillGradeSchema,
  previousSessionDate: z.string().date().nullable(),
});
export type SkillSession = z.infer<typeof SkillSessionSchema>;

export const SkillStatusSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("slipped"),
    // The level to get back to.
    fromGrade: SkillGradeSchema,
    // Where the latest drop landed.
    toGrade: SkillGradeSchema,
    // The latest rating in this context. Above toGrade once partly recovered.
    nowGrade: SkillGradeSchema,
    // The lowest it went. Below nowGrade once partly recovered.
    lowestGrade: SkillGradeSchema,
    context: RatingContextSchema,
    fromDate: z.string().date(),
    toDate: z.string().date(),
    // When it reached nowGrade, not when nowGrade was last rated again.
    nowDate: z.string().date(),
  }),
  z.object({
    kind: z.literal("waiting"),
    foundationSlug: z.string(),
    foundationGrade: SkillGradeSchema,
  }),
  z.object({
    kind: z.literal("holding"),
    sessionsInRow: z.number().int().positive(),
  }),
]);
export type SkillStatus = z.infer<typeof SkillStatusSchema>;
export type SlippedStatus = Extract<SkillStatus, { kind: "slipped" }>;

// Position on the scale. Not legal and no concept both sit below level 1.
// Null (never rated) has no position.
export function gradeRank(grade: SkillGrade | undefined): number | null {
  if (grade === null || grade === undefined) return null;
  if (grade === "not_legal" || grade === "no_concept") return 0;
  return grade;
}

// Whether a grade counts toward "N skills rated". No concept is left out, the
// same way group averages leave it out.
export function isRatedGrade(grade: SkillGrade | undefined): boolean {
  return grade !== null && grade !== undefined && grade !== "no_concept";
}

export function isLowGrade(grade: SkillGrade | undefined): boolean {
  const rank = gradeRank(grade);
  return rank !== null && rank <= LOW_LEVEL_MAX;
}

export function compareGrades(from: SkillGrade, to: SkillGrade): SkillChange {
  const fromRank = gradeRank(from);
  const toRank = gradeRank(to);
  if (fromRank === null || toRank === null) return "new";
  if (toRank > fromRank) return "up";
  if (toRank < fromRank) return "slipped";
  return "same";
}

// Folds `slug:left` / `slug:right` keys into one entry per skill, using the
// weaker side.
export function collapseSides(grades: GradeMap): GradeMap {
  const collapsed: GradeMap = {};
  for (const [key, grade] of Object.entries(grades)) {
    const separatorIndex = key.lastIndexOf(":");
    if (separatorIndex === -1) {
      collapsed[key] = grade;
      continue;
    }
    const slug = key.slice(0, separatorIndex);
    collapsed[slug] = weakerSideGrade(grades[`${slug}:left`], grades[`${slug}:right`]);
  }
  return collapsed;
}

// One entry per session that rated each skill, oldest first. Voided and
// superseded ratings are dropped, so a session whose ratings of a skill were
// all voided does not count as a rated session for it.
//
// Sessions go by the evaluation's date, not by when it was typed in, so an
// evaluation entered late never passes for the newest one.
export function buildSkillSessions(ratings: SessionRatingRecord[]): Record<string, SkillSession[]> {
  const live = ratings.filter(
    (rating) => rating.voidedAt === null && rating.supersededAt === null,
  );
  const bySkill = new Map<string, SessionRatingRecord[]>();
  for (const rating of live) {
    const existing = bySkill.get(rating.skillSlug);
    if (existing) existing.push(rating);
    else bySkill.set(rating.skillSlug, [rating]);
  }

  const result: Record<string, SkillSession[]> = {};
  for (const [slug, skillRatings] of bySkill) {
    result[slug] = sessionsForSkill(slug, skillRatings);
  }
  return result;
}

// Sorts ratings by evaluation date, then by when they were entered, and rewrites
// ratedAt to match that order. latestEffectiveRatings and calculateStartGrade go
// by ratedAt alone, so give them ratings that went through here.
export function orderByEvaluationDate<Rating extends SessionRatingRecord>(
  ratings: Rating[],
): Rating[] {
  return [...ratings]
    .sort(
      (ratingA, ratingB) =>
        ratingA.sessionDate.localeCompare(ratingB.sessionDate) ||
        Date.parse(ratingA.ratedAt) - Date.parse(ratingB.ratedAt),
    )
    .map((rating, index) => ({
      ...rating,
      ratedAt: new Date(Date.parse(rating.sessionDate) + index).toISOString(),
    }));
}

function sessionsForSkill(slug: string, ratings: SessionRatingRecord[]): SkillSession[] {
  const ordered = orderByEvaluationDate(ratings);
  const ratingsBySession = new Map<string, SessionRatingRecord[]>();
  for (const rating of ordered) {
    const existing = ratingsBySession.get(rating.sessionId);
    if (existing) existing.push(rating);
    else ratingsBySession.set(rating.sessionId, [rating]);
  }

  const sessions: SkillSession[] = [];
  const seenSoFar: SessionRatingRecord[] = [];
  const lastByContext = new Map<RatingContext, SkillSession>();
  for (const sessionRatings of ratingsBySession.values()) {
    seenSoFar.push(...sessionRatings);
    const { sessionId, sessionDate, context } = sessionRatings[0]!;
    const grade = collapseSides(latestEffectiveRatings(seenSoFar))[slug] ?? null;
    const previous = lastByContext.get(context);
    const session: SkillSession = {
      sessionId,
      sessionDate,
      context,
      grade,
      change: previous ? compareGrades(previous.grade, grade) : "new",
      previousGrade: previous?.grade ?? null,
      previousSessionDate: previous?.sessionDate ?? null,
    };
    sessions.push(session);
    lastByContext.set(context, session);
  }
  return sessions;
}

// The deepest skill holding this one back, or null. Both must be low, and the
// one underneath must be at the same level or lower. Skills that were never
// rated don't count.
export function findWaitingFoundation(
  slug: string,
  grades: GradeMap,
  graph: BuiltOnGraph,
  sortOrder?: SortOrderMap,
): string | null {
  const targetRank = gradeRank(grades[slug]);
  if (targetRank === null) return null;
  const chain = findDeepestLowFoundation(slug, grades, graph, sortOrder);
  if (chain === null) return null;

  let foundation: string | null = null;
  const visited = new Set([slug]);
  for (const entry of chain.slice(1)) {
    const rank = gradeRank(grades[entry.slug]);
    if (entry.notAssessed || rank === null || rank > targetRank || visited.has(entry.slug)) break;
    visited.add(entry.slug);
    foundation = entry.slug;
  }
  return foundation;
}

// How many of the latest sessions in a row left the skill low.
export function lowSessionsInRow(sessions: SkillSession[]): number {
  let count = 0;
  for (let index = sessions.length - 1; index >= 0; index -= 1) {
    if (!isLowGrade(sessions[index]!.grade)) break;
    count += 1;
  }
  return count;
}

// The slip still open on this skill, or null. A slip starts when a rating is
// lower than the last one in the same context. It stays open until a later
// rating in that context is back at the level it dropped from. A further drop
// keeps that level and restarts the window. Once the window has passed the slip
// is over, so a later drop starts a new one from its own level and date. With
// slips open in two contexts, the newest drop wins. `today` is a Los Angeles date.
export function findOpenSlip(sessions: SkillSession[], today: string): SlippedStatus | null {
  const isExpired = (slip: SlippedStatus, date: string) =>
    Date.parse(date) - Date.parse(slip.toDate) > SLIP_WINDOW_DAYS * DAY_MS;
  const openByContext = new Map<RatingContext, SlippedStatus>();
  for (const session of sessions) {
    const { context, grade } = session;
    const previous = openByContext.get(context);
    const open = previous && !isExpired(previous, session.sessionDate) ? previous : undefined;
    if (session.change === "slipped" && session.previousSessionDate !== null) {
      // Deleted first so the newest drop is always last in the map.
      openByContext.delete(context);
      openByContext.set(context, {
        kind: "slipped",
        fromGrade: open?.fromGrade ?? session.previousGrade,
        toGrade: grade,
        nowGrade: grade,
        lowestGrade:
          open && compareGrades(open.lowestGrade, grade) === "up" ? open.lowestGrade : grade,
        context,
        fromDate: open?.fromDate ?? session.previousSessionDate,
        toDate: session.sessionDate,
        nowDate: session.sessionDate,
      });
    } else if (open && compareGrades(open.fromGrade, grade) === "slipped") {
      const isRepeat = compareGrades(open.nowGrade, grade) === "same";
      openByContext.set(context, {
        ...open,
        nowGrade: grade,
        nowDate: isRepeat ? open.nowDate : session.sessionDate,
      });
    } else {
      openByContext.delete(context);
    }
  }
  const recent = [...openByContext.values()].filter((slip) => !isExpired(slip, today));
  return recent[recent.length - 1] ?? null;
}

// A skill has one status at most, checked in this order: slipped, waiting,
// holding. `grades` holds the current grade of every rated skill, including
// overall skills worked out from others. `today` is a Los Angeles date.
export function classifySkill(
  slug: string,
  sessions: SkillSession[],
  grades: GradeMap,
  graph: BuiltOnGraph,
  today: string,
  sortOrder?: SortOrderMap,
): SkillStatus | null {
  if (sessions.length === 0) return null;

  const slip = findOpenSlip(sessions, today);
  if (slip !== null) return slip;

  const foundationSlug = findWaitingFoundation(slug, grades, graph, sortOrder);
  if (foundationSlug !== null) {
    return { kind: "waiting", foundationSlug, foundationGrade: grades[foundationSlug] ?? null };
  }

  const sessionsInRow = lowSessionsInRow(sessions);
  if (sessionsInRow >= HOLDING_MIN_SESSIONS) return { kind: "holding", sessionsInRow };
  return null;
}

export interface SkillPace {
  levelsGained: number;
  levelsPerEvaluation: number;
  sessionCount: number;
}

// Levels gained per rated evaluation after the first. Null until there are two.
export function skillPace(sessions: SkillSession[]): SkillPace | null {
  const first = gradeRank(sessions[0]?.grade);
  const latest = gradeRank(sessions[sessions.length - 1]?.grade);
  if (sessions.length < 2 || first === null || latest === null) return null;
  const levelsGained = latest - first;
  return {
    levelsGained,
    levelsPerEvaluation: levelsGained / (sessions.length - 1),
    sessionCount: sessions.length,
  };
}
