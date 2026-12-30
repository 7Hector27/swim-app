import { asc, eq, inArray, isNull } from "drizzle-orm";
import {
  PROGRESS_GROUP_LABELS,
  SCREEN_SLUGS,
  buildSkillSessions,
  calculateBilateralBreathingGrade,
  calculateStartGrade,
  classifySkill,
  collapseSides,
  compareGrades,
  gradeRank,
  headPositionFromGrades,
  isRatedGrade,
  labelSkills,
  latestEffectiveRatings,
  orderByEvaluationDate,
  todayLA,
  uniqueScreenSkillSlugs,
  type BuiltOnGraph,
  type GradeMap,
  type MeasurementUnit,
  type ScreenSlug,
  type SessionRatingRecord,
  type SkillGrade,
  type SkillInsightEvaluation,
  type SkillInsightGroup,
  type SkillInsightLevel,
  type SkillInsightSession,
  type SkillInsightSkill,
  type SkillInsightStart,
  type SkillInsightsResponse,
  type SortOrderMap,
  type StartGradeResult,
  type Stroke,
} from "@swim-app/shared";

import { db } from "../db/client";
import {
  evaluationSessions,
  ratingFaultTags,
  ratingScaleLevels,
  skillDependencies,
  skillLevelDescriptors,
  skillRatings,
  skills,
} from "../db/schema";
import { rankCoachingPriorities } from "./coachingPriorities";
import { MEASUREMENT_DIRECTION } from "./scoreHistory";
import { computeSeasonSummary } from "./seasonSummary";

const MAX_LEVEL = 5;

export interface InsightCatalogSkill {
  id: string;
  slug: string;
  name: string;
  stroke: Stroke | null;
  type: "rubric" | "measured" | "score" | "composite" | "rollup";
  parentSkillId: string | null;
  ratedPerSide: boolean;
  sortOrder: number;
}

export type InsightRating = SessionRatingRecord & {
  id: string;
  // The rating this one corrected, if any.
  supersedesRatingId: string | null;
  screenSlug: string;
  coachingPriority: string | null;
  measurementValue: number | null;
  measurementUnit: MeasurementUnit | null;
  capacityValue: number | null;
  capacityUnit: "yards" | "reps" | null;
  note: string | null;
  faultTags: string[];
};

export interface SkillInsightsInput {
  levels: SkillInsightLevel[];
  catalog: InsightCatalogSkill[];
  // Skill slug to the slugs it is built on.
  graph: BuiltOnGraph;
  // Skill slug to level to what that level looks like.
  descriptors: Record<string, Record<number, string>>;
  ratings: InsightRating[];
  // Los Angeles date for the season and slip windows. Defaults to today.
  todayLAIso?: string;
}

// Array.prototype.findLast, which the project's TypeScript target doesn't have.
function findLast<Item>(items: Item[], matches: (item: Item) => boolean): Item | undefined {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (matches(items[index]!)) return items[index];
  }
  return undefined;
}

function isLive(rating: InsightRating): boolean {
  return rating.voidedAt === null && rating.supersededAt === null;
}

function ratingGrade(rating: InsightRating): SkillGrade {
  if (rating.notLegal) return "not_legal";
  if (rating.noConcept) return "no_concept";
  return rating.grade;
}

function startResultGrade(result: StartGradeResult): SkillGrade {
  if (result.status === "graded") return result.grade;
  if (result.status === "in_progress") return null;
  return result.status;
}

// Average of a set of grades. No concept is left out and not legal counts as 0,
// the same rule the parent page's group averages use.
function averageGrades(grades: SkillGrade[]): { average: number | null; ratedCount: number } {
  const counted = grades.filter(isRatedGrade);
  if (counted.length === 0) return { average: null, ratedCount: 0 };
  const sum = counted.reduce<number>((total, grade) => total + (gradeRank(grade) ?? 0), 0);
  return { average: sum / counted.length, ratedCount: counted.length };
}

function losAngelesDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(
    new Date(iso),
  );
}

// The newest correction among a session's ratings, with the grade it replaced.
function latestCorrection(
  ratings: InsightRating[],
  ratingById: ReadonlyMap<string, InsightRating>,
): SkillInsightSession["correction"] {
  const corrected = ratings
    .flatMap((rating) => ratingById.get(rating.supersedesRatingId ?? "") ?? [])
    .flatMap((rating) => (rating.supersededAt ? [{ rating, at: rating.supersededAt }] : []))
    .sort((entryA, entryB) => entryA.at.localeCompare(entryB.at));
  const latest = corrected[corrected.length - 1];
  return latest
    ? { correctedOn: losAngelesDate(latest.at), previousGrade: ratingGrade(latest.rating) }
    : null;
}

function sessionDetails(
  ratings: InsightRating[],
  ratingById: ReadonlyMap<string, InsightRating>,
): Omit<SkillInsightSession, keyof ReturnType<typeof buildSkillSessions>[string][number]> {
  const left = ratings.find((rating) => rating.side === "left");
  const right = ratings.find((rating) => rating.side === "right");
  const measured = ratings.find((rating) => rating.measurementValue !== null);
  const capacity = ratings.find((rating) => rating.capacityValue !== null);
  return {
    leftGrade: left ? ratingGrade(left) : null,
    rightGrade: right ? ratingGrade(right) : null,
    measurement:
      measured && measured.measurementValue !== null && measured.measurementUnit !== null
        ? { value: measured.measurementValue, unit: measured.measurementUnit }
        : null,
    capacity:
      capacity && capacity.capacityValue !== null && capacity.capacityUnit !== null
        ? { value: capacity.capacityValue, unit: capacity.capacityUnit }
        : null,
    faultTags: [...new Set(ratings.flatMap((rating) => rating.faultTags))],
    notes: ratings.flatMap((rating) => (rating.note ? [rating.note] : [])),
    correction: latestCorrection(ratings, ratingById),
  };
}

// Pure: turns the catalog and a swimmer's ratings into everything the coach's
// Overview and Skills tabs show.
export function buildSkillInsights(input: SkillInsightsInput): SkillInsightsResponse {
  const { catalog, graph, descriptors } = input;
  const todayLAIso = input.todayLAIso ?? todayLA();
  const catalogSlugs = new Set(catalog.map((skill) => skill.slug));
  const liveRatings = orderByEvaluationDate(
    input.ratings.filter((rating) => isLive(rating) && catalogSlugs.has(rating.skillSlug)),
  );

  const ratingById = new Map(input.ratings.map((rating) => [rating.id, rating]));

  const evaluationById = new Map<string, SkillInsightEvaluation>();
  for (const rating of liveRatings) {
    if (evaluationById.has(rating.sessionId)) continue;
    evaluationById.set(rating.sessionId, {
      sessionId: rating.sessionId,
      sessionDate: rating.sessionDate,
      context: rating.context,
      groupSlug: rating.screenSlug,
      groupName: PROGRESS_GROUP_LABELS[rating.screenSlug as ScreenSlug] ?? rating.screenSlug,
      coachingPriority: rating.coachingPriority,
    });
  }
  const evaluations = [...evaluationById.values()];
  const evaluationIndex = new Map(
    evaluations.map((evaluation, index) => [evaluation.sessionId, index]),
  );

  const skillTypeBySlug = new Map(catalog.map((skill) => [skill.slug, skill.type]));
  const skillById = new Map(catalog.map((skill) => [skill.id, skill]));
  const labelById = labelSkills(catalog);
  function startOf(skill: InsightCatalogSkill): InsightCatalogSkill | undefined {
    const parent = skill.parentSkillId ? skillById.get(skill.parentSkillId) : undefined;
    return parent?.type === "composite" ? parent : undefined;
  }
  // The name on its own, for when another skill mentions this one. A part of a
  // start is told apart by its start instead of its stroke.
  const nameBySlug = new Map(
    catalog.map((skill) => {
      const start = startOf(skill);
      const label = start ? `${start.name}: ${skill.name}` : labelById.get(skill.id);
      return [skill.slug, label ?? skill.name];
    }),
  );
  const composites = catalog
    .filter((skill) => skill.type === "composite")
    .map((composite) => ({
      composite,
      componentSlugs: catalog
        .filter((skill) => skill.parentSkillId === composite.id)
        .sort((skillA, skillB) => skillA.sortOrder - skillB.sortOrder)
        .map((skill) => skill.slug),
    }))
    .filter((entry) => entry.componentSlugs.length > 0);

  // Every grade known once the evaluation at `lastIndex` was in, including the
  // skills worked out from others (starts and overall skills).
  function gradesAsOf(lastIndex: number): GradeMap {
    const known = liveRatings.filter(
      (rating) => (evaluationIndex.get(rating.sessionId) ?? 0) <= lastIndex,
    );
    const effective = latestEffectiveRatings(known);
    const grades = collapseSides(effective);
    for (const { composite, componentSlugs } of composites) {
      grades[composite.slug] = startResultGrade(calculateStartGrade(componentSlugs, known));
    }
    grades["head-position-overall"] = headPositionFromGrades(grades);
    const left = effective["breathing-timing-free:left"];
    const right = effective["breathing-timing-free:right"];
    grades["free-bilateral-breathing"] = calculateBilateralBreathingGrade(
      typeof left === "number" ? left : null,
      typeof right === "number" ? right : null,
    );
    return grades;
  }

  const currentGrades = gradesAsOf(evaluations.length - 1);
  const sortOrder: SortOrderMap = Object.fromEntries(
    catalog.map((skill) => [skill.slug, skill.sortOrder]),
  );

  const ratingsBySkillSession = new Map<string, InsightRating[]>();
  for (const rating of liveRatings) {
    const key = `${rating.skillSlug}|${rating.sessionId}`;
    const existing = ratingsBySkillSession.get(key);
    if (existing) existing.push(rating);
    else ratingsBySkillSession.set(key, [rating]);
  }

  const sessionsBySlug: Record<string, SkillInsightSession[]> = {};
  for (const [slug, sessions] of Object.entries(buildSkillSessions(liveRatings))) {
    sessionsBySlug[slug] = sessions.map((session) => ({
      ...session,
      ...sessionDetails(
        ratingsBySkillSession.get(`${slug}|${session.sessionId}`) ?? [],
        ratingById,
      ),
    }));
  }
  for (const { composite, componentSlugs } of composites) {
    sessionsBySlug[composite.slug] = compositeSessions(componentSlugs);
  }

  // A start's grade after each evaluation that rated one of its parts, from the
  // first time it could be graded.
  function compositeSessions(componentSlugs: string[]): SkillInsightSession[] {
    const componentSet = new Set(componentSlugs);
    const partRatings = liveRatings.filter((rating) => componentSet.has(rating.skillSlug));
    const sessionIds = [...new Set(partRatings.map((rating) => rating.sessionId))];
    const result: SkillInsightSession[] = [];
    for (const sessionId of sessionIds) {
      const evaluation = evaluationById.get(sessionId)!;
      const lastIndex = evaluationIndex.get(sessionId) ?? 0;
      const known = partRatings.filter(
        (rating) => (evaluationIndex.get(rating.sessionId) ?? 0) <= lastIndex,
      );
      const grade = startResultGrade(calculateStartGrade(componentSlugs, known));
      if (grade === null) continue;
      const previous = result[result.length - 1];
      result.push({
        sessionId,
        sessionDate: evaluation.sessionDate,
        context: evaluation.context,
        grade,
        change: previous ? changeCausedHere(previous.grade, grade) : "new",
        previousGrade: previous?.grade ?? null,
        previousSessionDate: previous?.sessionDate ?? null,
        ...sessionDetails([], ratingById),
      });

      // The start's grade mixes parts from every context, so a drop can come
      // from an earlier evaluation. It counts here only when a part rated here
      // moved the same way.
      function changeCausedHere(before: SkillGrade, after: SkillGrade) {
        const change = compareGrades(before, after);
        const didPartChange = componentSlugs.some((slug) =>
          sessionsBySlug[slug]?.some(
            (session) => session.sessionId === sessionId && session.change === change,
          ),
        );
        return didPartChange ? change : "same";
      }
    }
    return result;
  }

  // Overall skills are left out of groups and counts: their inputs are already
  // there, so they would count the same ability twice.
  const countedSlugs = new Set(
    catalog.filter((skill) => skill.type !== "rollup").map((skill) => skill.slug),
  );
  const groups: SkillInsightGroup[] = SCREEN_SLUGS.map((groupSlug) => {
    const skillSlugs = uniqueScreenSkillSlugs(groupSlug).filter((slug) => countedSlugs.has(slug));
    const { average, ratedCount } = averageGrades(
      skillSlugs.map((slug) => currentGrades[slug] ?? null),
    );
    const sessionIndexes = [
      ...new Set(
        skillSlugs.flatMap((slug) =>
          (sessionsBySlug[slug] ?? []).map((session) => evaluationIndex.get(session.sessionId) ?? 0),
        ),
      ),
    ].sort((indexA, indexB) => indexA - indexB);
    const firstIndex = sessionIndexes[0];
    const firstGrades = firstIndex === undefined ? {} : gradesAsOf(firstIndex);
    return {
      slug: groupSlug,
      name: PROGRESS_GROUP_LABELS[groupSlug],
      skillSlugs,
      ratedCount,
      totalCount: skillSlugs.length,
      average,
      firstAverage: averageGrades(skillSlugs.map((slug) => firstGrades[slug] ?? null)).average,
      ratedInBoth: averagesInBoth(skillSlugs, firstIndex, sessionIndexes.at(-1)),
      evaluationCount: sessionIndexes.length,
    };
  });

  // Skills rated only once would skew this: a low first rating of a new skill
  // looks like a drop.
  function averagesInBoth(
    skillSlugs: string[],
    firstIndex: number | undefined,
    latestIndex: number | undefined,
  ): SkillInsightGroup["ratedInBoth"] {
    if (firstIndex === latestIndex) return null;
    const grades = skillSlugs.flatMap((slug) => {
      const gradeAt = (index: number | undefined) =>
        (sessionsBySlug[slug] ?? []).find(
          (session) => evaluationIndex.get(session.sessionId) === index,
        )?.grade ?? null;
      const first = gradeAt(firstIndex);
      const latest = gradeAt(latestIndex);
      return isRatedGrade(first) && isRatedGrade(latest) ? [{ first, latest }] : [];
    });
    const firstAverage = averageGrades(grades.map((skill) => skill.first)).average;
    const latestAverage = averageGrades(grades.map((skill) => skill.latest)).average;
    return firstAverage === null || latestAverage === null ? null : { firstAverage, latestAverage };
  }

  const groupedSlugs = new Set(groups.flatMap((group) => group.skillSlugs));

  const insightSkills: SkillInsightSkill[] = catalog
    .filter(
      (skill) =>
        skill.type !== "rollup" && (groupedSlugs.has(skill.slug) || skill.parentSkillId !== null),
    )
    .map((skill) => {
      const isComposite = skill.type === "composite";
      const sessions = sessionsBySlug[skill.slug] ?? [];
      const currentGrade = currentGrades[skill.slug] ?? null;
      const status = isComposite
        ? null
        : classifySkill(skill.slug, sessions, currentGrades, graph, todayLAIso, sortOrder);
      const parent = skill.parentSkillId ? skillById.get(skill.parentSkillId) : undefined;
      const nextLevel = (gradeRank(currentGrade) ?? 0) + 1;
      const nextText = descriptors[skill.slug]?.[nextLevel];
      const latestMeasured = findLast(sessions, (session) => session.measurement !== null);
      return {
        skillId: skill.id,
        slug: skill.slug,
        // A part of a start is listed with parentName, so its plain name is enough.
        name: startOf(skill) ? skill.name : (labelById.get(skill.id) ?? skill.name),
        parentSlug: parent?.slug ?? null,
        parentName: parent?.name ?? null,
        isComposite,
        ratedPerSide: skill.ratedPerSide,
        groupSlugs: groups
          .filter((group) => group.skillSlugs.includes(skill.slug))
          .map((group) => group.slug),
        currentGrade,
        sessions,
        status,
        waitingOnName:
          status?.kind === "waiting"
            ? (nameBySlug.get(status.foundationSlug) ?? status.foundationSlug)
            : null,
        builtOn: (graph[skill.slug] ?? []).map((slug) => ({
          slug,
          name: nameBySlug.get(slug) ?? slug,
          grade: currentGrades[slug] ?? null,
        })),
        nextLevel:
          nextLevel <= MAX_LEVEL && nextText !== undefined
            ? { level: nextLevel, text: nextText }
            : null,
        measurementDirection: latestMeasured?.measurement
          ? MEASUREMENT_DIRECTION[latestMeasured.measurement.unit]
          : null,
      };
    });

  const starts: SkillInsightStart[] = composites.map(({ composite, componentSlugs }) => {
    const componentSet = new Set(componentSlugs);
    const partRatings = liveRatings.filter((rating) => componentSet.has(rating.skillSlug));
    const grade = calculateStartGrade(componentSlugs, partRatings);
    return {
      slug: composite.slug,
      name: composite.name,
      grade,
      average:
        grade.status === "graded"
          ? averageGrades(componentSlugs.map((slug) => currentGrades[slug] ?? null)).average
          : null,
      componentSlugs,
      lastRatedOn: partRatings[partRatings.length - 1]?.sessionDate ?? null,
    };
  });

  const listedSlugs = new Set(insightSkills.map((skill) => skill.slug));
  const nextSkillSlugs = rankCoachingPriorities({
    grades: currentGrades,
    graph,
    sortOrder,
    nameBySlug,
  })
    .map((priority) => priority.targetSlug)
    .filter((slug) => listedSlugs.has(slug) && skillTypeBySlug.get(slug) !== "composite");

  const lastIndexByDate = new Map(
    evaluations.map((evaluation, index) => [evaluation.sessionDate, index]),
  );
  const season = computeSeasonSummary({
    sortedDates: [...lastIndexByDate.keys()],
    collapsedByDate: new Map(
      [...lastIndexByDate].map(([date, lastIndex]) => [date, gradesAsOf(lastIndex)]),
    ),
    countingSlugs: groupedSlugs,
    todayLAIso,
  });

  const ratedGrades = [...groupedSlugs]
    .map((slug) => currentGrades[slug] ?? null)
    .filter(isRatedGrade);
  const levelCounts = [...new Set(ratedGrades)]
    .sort((gradeA, gradeB) => (gradeRank(gradeA) ?? 0) - (gradeRank(gradeB) ?? 0))
    .map((grade) => ({ grade, count: ratedGrades.filter((entry) => entry === grade).length }));
  return {
    levels: input.levels,
    evaluations,
    groups,
    skills: insightSkills,
    starts,
    nextSkillSlugs,
    season,
    ratedSkillCount: ratedGrades.length,
    totalSkillCount: groupedSlugs.size,
    levelCounts,
  };
}

export async function computeSkillInsights(swimmerId: string): Promise<SkillInsightsResponse> {
  const [levels, catalog, dependencyRows, descriptorRows, ratingRows] = await Promise.all([
    db
      .select({
        level: ratingScaleLevels.level,
        label: ratingScaleLevels.label,
        meaning: ratingScaleLevels.meaning,
      })
      .from(ratingScaleLevels)
      .orderBy(asc(ratingScaleLevels.level)),
    db
      .select({
        id: skills.id,
        slug: skills.slug,
        name: skills.name,
        stroke: skills.stroke,
        type: skills.type,
        parentSkillId: skills.parentSkillId,
        ratedPerSide: skills.ratedPerSide,
        sortOrder: skills.sortOrder,
      })
      .from(skills)
      .where(isNull(skills.archivedAt))
      .orderBy(asc(skills.sortOrder)),
    db
      .select({
        skillId: skillDependencies.skillId,
        dependsOnSkillId: skillDependencies.dependsOnSkillId,
      })
      .from(skillDependencies),
    db
      .select({
        skillId: skillLevelDescriptors.skillId,
        level: skillLevelDescriptors.level,
        text: skillLevelDescriptors.text,
      })
      .from(skillLevelDescriptors),
    // Voided and superseded rows come along so the shared rules drop them, not
    // a second filter here.
    db
      .select({
        id: skillRatings.id,
        skillSlug: skills.slug,
        side: skillRatings.side,
        grade: skillRatings.grade,
        notLegal: skillRatings.notLegal,
        noConcept: skillRatings.noConcept,
        ratedAt: skillRatings.ratedAt,
        voidedAt: skillRatings.voidedAt,
        supersededAt: skillRatings.supersededAt,
        supersedesRatingId: skillRatings.supersedesRatingId,
        note: skillRatings.note,
        measurementValue: skillRatings.measurementValue,
        measurementUnit: skillRatings.measurementUnit,
        capacityValue: skillRatings.capacityValue,
        capacityUnit: skillRatings.capacityUnit,
        sessionId: skillRatings.sessionId,
        sessionDate: evaluationSessions.sessionDate,
        context: evaluationSessions.context,
        screenSlug: evaluationSessions.screenSlug,
        coachingPriority: evaluationSessions.coachingPriority,
      })
      .from(skillRatings)
      .innerJoin(skills, eq(skills.id, skillRatings.skillId))
      .innerJoin(evaluationSessions, eq(evaluationSessions.id, skillRatings.sessionId))
      .where(eq(skillRatings.swimmerId, swimmerId))
      .orderBy(asc(skillRatings.ratedAt), asc(skillRatings.createdAt)),
  ]);

  const tagRows =
    ratingRows.length > 0
      ? await db
          .select({ ratingId: ratingFaultTags.ratingId, faultTag: ratingFaultTags.faultTag })
          .from(ratingFaultTags)
          .where(
            inArray(
              ratingFaultTags.ratingId,
              ratingRows.map((row) => row.id),
            ),
          )
      : [];
  const tagsByRating = new Map<string, string[]>();
  for (const row of tagRows) {
    const existing = tagsByRating.get(row.ratingId);
    if (existing) existing.push(row.faultTag);
    else tagsByRating.set(row.ratingId, [row.faultTag]);
  }

  const slugById = new Map(catalog.map((skill) => [skill.id, skill.slug]));
  const graph: BuiltOnGraph = {};
  for (const row of dependencyRows) {
    const slug = slugById.get(row.skillId);
    const foundationSlug = slugById.get(row.dependsOnSkillId);
    if (slug === undefined || foundationSlug === undefined) continue;
    graph[slug] = [...(graph[slug] ?? []), foundationSlug];
  }
  const descriptors: SkillInsightsInput["descriptors"] = {};
  for (const row of descriptorRows) {
    const slug = slugById.get(row.skillId);
    if (slug === undefined) continue;
    descriptors[slug] = { ...descriptors[slug], [row.level]: row.text };
  }

  return buildSkillInsights({
    levels,
    catalog,
    graph,
    descriptors,
    ratings: ratingRows.map((row) => ({
      id: row.id,
      supersedesRatingId: row.supersedesRatingId,
      skillSlug: row.skillSlug,
      side: row.side,
      grade: row.grade as 1 | 2 | 3 | 4 | 5 | null,
      notLegal: row.notLegal,
      noConcept: row.noConcept,
      ratedAt: row.ratedAt.toISOString(),
      voidedAt: row.voidedAt?.toISOString() ?? null,
      supersededAt: row.supersededAt?.toISOString() ?? null,
      sessionId: row.sessionId,
      sessionDate: row.sessionDate,
      context: row.context,
      screenSlug: row.screenSlug,
      coachingPriority: row.coachingPriority,
      measurementValue: row.measurementValue === null ? null : Number(row.measurementValue),
      measurementUnit: row.measurementUnit,
      capacityValue: row.capacityValue === null ? null : Number(row.capacityValue),
      capacityUnit: row.capacityUnit,
      note: row.note,
      faultTags: tagsByRating.get(row.id) ?? [],
    })),
  });
}
