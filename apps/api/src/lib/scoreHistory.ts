import { and, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";
import { db } from "../db/client";
import {
  evaluationSessions,
  meetSwims,
  meets,
  ratingFaultTags,
  skillCategories,
  skillDependencies,
  skillRatings,
  skills,
} from "../db/schema";
import { computeSeasonSummary } from "./seasonSummary";
import {
  calculateStartGrade,
  headPositionOverall,
  latestEffectiveRatings,
  weakerSideGrade,
  MASTERY_LEVEL,
  PROGRESS_GROUP_LABELS,
  SCREEN_SLUGS,
  uniqueScreenSkillSlugs,
  type GradeMap,
  type PerStrokeGrades,
  type RatingRecord,
  type ScoreHistoryResponse,
  type ScoreHistoryPoint,
  type ScoreHistoryCategoryRollup,
  type ScoreHistoryScreenGroupRollup,
  type ScoreHistoryStart,
  type StartGradeResult,
  type ScoreHistoryLevelCounts,
  type ScoreHistoryMilestone,
  type ScoreHistoryFaultTrend,
  type ScoreHistoryMeasurementSeries,
  type ScoreHistoryRecentChange,
  type MeasurementUnit,
  type SkillGrade,
} from "@swim-app/shared";

// Direction mapping per measurement unit. stroke_count and seconds reward
// lower values (less drag, faster swim); stroke_cycles_per_minute, feet, and
// kicks_per_minute reward higher values (tempo, distance). Centralized here
// so a UI chart can read the direction off the response rather than
// hardcoding its own table.
const MEASUREMENT_DIRECTION: Record<MeasurementUnit, "higher_better" | "lower_better"> = {
  stroke_cycles_per_minute: "higher_better",
  stroke_count: "lower_better",
  seconds: "lower_better",
  feet: "higher_better",
  kicks_per_minute: "higher_better",
};

export type ComputeScoreHistoryOptions = {
  // When true, the response includes the coach-only fault-trend series.
  // Parent callers must pass false (or omit) so the fault data never reaches
  // the parent client.
  includeFaultTrends?: boolean;
  // Anchor for the 90-day fault-trend window. Injectable so integration tests
  // can pin the window instead of relying on wall-clock time.
  now?: Date;
};

const FAULT_TREND_WINDOW_DAYS = 90;

const HEAD_POSITION_SLUGS = {
  free: "head-position-free",
  back: "head-position-back",
  breast: "head-position-breast",
  fly: "head-position-fly",
} as const;

// Collapses sided GradeMap keys (slug:left / slug:right) into a single effective
// grade per plain slug. Non-sided keys are copied through. Mirrors the collapse
// loop in computeSwimmerProgress so category rollups and head-position lookups
// use the same effective grades.
function collapseSidedGrades(grades: GradeMap): GradeMap {
  const collapsed: GradeMap = {};
  for (const [key, value] of Object.entries(grades)) {
    if (!key.includes(":")) {
      collapsed[key] = value;
    } else {
      const plainSlug = key.slice(0, key.lastIndexOf(":"));
      if (!(plainSlug in collapsed)) {
        collapsed[plainSlug] = weakerSideGrade(
          grades[`${plainSlug}:left`],
          grades[`${plainSlug}:right`],
        );
      }
    }
  }
  return collapsed;
}

// Numeric value of a SkillGrade for arithmetic (gain summation, mastery check).
// Returns null for anything that isn't a plain 1..5 — not_legal, no_concept,
// and null all read as "not a progress-countable level."
function numericGrade(grade: SkillGrade | undefined): number | null {
  if (grade === undefined || grade === null) return null;
  if (grade === "not_legal" || grade === "no_concept") return null;
  return grade;
}

function emptyLevelCounts(): ScoreHistoryLevelCounts {
  return { level1: 0, level2: 0, level3: 0, level4: 0, level5: 0, notLegal: 0, noConcept: 0 };
}

function tallyLevel(counts: ScoreHistoryLevelCounts, grade: SkillGrade | undefined): void {
  if (grade === undefined || grade === null) return;
  if (grade === "not_legal") counts.notLegal += 1;
  else if (grade === "no_concept") counts.noConcept += 1;
  else if (grade === 1) counts.level1 += 1;
  else if (grade === 2) counts.level2 += 1;
  else if (grade === 3) counts.level3 += 1;
  else if (grade === 4) counts.level4 += 1;
  else if (grade === 5) counts.level5 += 1;
}

// Ordering for change detection between two SkillGrades. Returns 0 when the
// two states are equal, a positive number when `after` is better, negative
// when worse. `no_concept` and `not_legal` aren't on the 1..5 scale, so we
// treat them as "below 1" by convention — a move from `not_legal` to a
// numeric grade is a level-up, a move from numeric to `not_legal` is a drop.
function gradeRank(grade: SkillGrade): number {
  if (grade === null) return -Infinity;
  if (grade === "no_concept") return 0;
  if (grade === "not_legal") return 0.5;
  return grade;
}

type FullRow = {
  slug: string;
  skillName: string;
  grade: number | null;
  notLegal: boolean;
  noConcept: boolean;
  side: "left" | "right" | null;
  ratedAt: Date;
  voidedAt: Date | null;
  supersededAt: Date | null;
  sessionId: string;
  sessionDate: string;
};

function rowToRecord(row: FullRow): RatingRecord {
  return {
    skillSlug: row.slug,
    side: row.side,
    grade: row.grade as 1 | 2 | 3 | 4 | 5 | null,
    notLegal: row.notLegal,
    noConcept: row.noConcept,
    ratedAt: row.ratedAt.toISOString(),
    voidedAt: row.voidedAt?.toISOString() ?? null,
    supersededAt: row.supersededAt?.toISOString() ?? null,
  };
}

// Returns a swimmer's history as a time-series of as-of snapshots: one point
// per distinct session_date that has at least one non-voided rating. Each point
// re-runs the current calculation functions (latestEffectiveRatings,
// weakerSideGrade, headPositionOverall, calculateStartGrade) over only the
// ratings whose session_date ≤ the point's date, so values at each date match
// what the live progress endpoint would return if later ratings did not exist.
export async function computeScoreHistory(
  swimmerId: string,
  options: ComputeScoreHistoryOptions = {},
): Promise<ScoreHistoryResponse> {
  const ratingRows: FullRow[] = await db
    .select({
      slug: skills.slug,
      skillName: skills.name,
      grade: skillRatings.grade,
      notLegal: skillRatings.notLegal,
      noConcept: skillRatings.noConcept,
      side: skillRatings.side,
      ratedAt: skillRatings.ratedAt,
      voidedAt: skillRatings.voidedAt,
      supersededAt: skillRatings.supersededAt,
      sessionId: skillRatings.sessionId,
      sessionDate: evaluationSessions.sessionDate,
    })
    .from(skillRatings)
    .innerJoin(skills, eq(skills.id, skillRatings.skillId))
    .innerJoin(evaluationSessions, eq(evaluationSessions.id, skillRatings.sessionId))
    .where(eq(skillRatings.swimmerId, swimmerId));

  const allSkillRows = await db
    .select({
      id: skills.id,
      slug: skills.slug,
      name: skills.name,
      type: skills.type,
      parentSkillId: skills.parentSkillId,
      categoryId: skills.categoryId,
      categorySlug: skillCategories.slug,
      categoryName: skillCategories.name,
      categorySortOrder: skillCategories.sortOrder,
    })
    .from(skills)
    .innerJoin(skillCategories, eq(skillCategories.id, skills.categoryId))
    .where(isNull(skills.archivedAt));

  // Screen-group rollup rule:
  // - Rollup skills (head-position-overall, free-bilateral-breathing) are
  //   display-only. Their inputs already count, so including them would
  //   double-count the same ability. The slug is dropped from both
  //   totalCount and assessedCount.
  // - Composite starts (track-start, relay-start, back-start) count as
  //   one skill each in every group that lists them; the start's grade
  //   comes from calculateStartGrade on its components. graded/not_legal
  //   are "rated", in_progress/no_concept are "in total only". See the
  //   per-slug branch in the screenGroupRollups loop below.
  // The raw rating rows for a composite's components (track-start-reaction,
  // …) aren't in SCREEN_SECTIONS at all, so they only influence the group
  // through the composite parent — never via their own slug.
  const countingSlugs = new Set<string>(
    allSkillRows
      .filter((row) => row.type !== "rollup")
      .map((row) => row.slug),
  );
  const compositeSlugs = new Set<string>(
    allSkillRows.filter((row) => row.type === "composite").map((row) => row.slug),
  );

  type CategoryBucket = {
    categoryId: string;
    categorySlug: string;
    categoryName: string;
    sortOrder: number;
    skillSlugs: string[];
  };
  const categoryBuckets = new Map<string, CategoryBucket>();
  for (const row of allSkillRows) {
    const existing = categoryBuckets.get(row.categoryId);
    if (existing) {
      existing.skillSlugs.push(row.slug);
    } else {
      categoryBuckets.set(row.categoryId, {
        categoryId: row.categoryId,
        categorySlug: row.categorySlug,
        categoryName: row.categoryName,
        sortOrder: row.categorySortOrder,
        skillSlugs: [row.slug],
      });
    }
  }
  const orderedCategories = [...categoryBuckets.values()].sort(
    (categoryA, categoryB) => categoryA.sortOrder - categoryB.sortOrder,
  );

  const startParents = allSkillRows.filter((skill) => skill.slug.endsWith("-start"));
  const starts = startParents
    .map((parent) => ({
      slug: parent.slug,
      name: parent.name,
      componentSlugs: allSkillRows
        .filter((skill) => skill.parentSkillId === parent.id)
        .map((skill) => skill.slug),
    }))
    .filter((start) => start.componentSlugs.length > 0);

  // "non-voided evaluation date" — unique session_date with ≥1 non-voided rating.
  const nonVoidedDates = new Set<string>();
  for (const row of ratingRows) {
    if (row.voidedAt === null) nonVoidedDates.add(row.sessionDate);
  }
  const sortedDates = [...nonVoidedDates].sort();

  // Primary session per date: newest createdAt wins when multiple sessions
  // share a sessionDate. Lets the chart's "Edit this evaluation" link target
  // one specific session id (ADR 032).
  const sessionDateRows = await db
    .select({
      id: evaluationSessions.id,
      sessionDate: evaluationSessions.sessionDate,
      createdAt: evaluationSessions.createdAt,
    })
    .from(evaluationSessions)
    .where(eq(evaluationSessions.swimmerId, swimmerId));
  const primarySessionIdByDate = new Map<string, { id: string; createdAt: Date }>();
  for (const row of sessionDateRows) {
    const existing = primarySessionIdByDate.get(row.sessionDate);
    if (!existing || row.createdAt.getTime() > existing.createdAt.getTime()) {
      primarySessionIdByDate.set(row.sessionDate, { id: row.id, createdAt: row.createdAt });
    }
  }

  // Baseline per plain slug: the first collapsed grade that slug ever had.
  // Built by walking dates in ascending order and recording the first time
  // each slug appears in the collapsed GradeMap. This becomes the reference
  // for "levels gained" and the "no concept / unrated → learned" transition.
  // One pass over `sortedDates` computes the as-of records, grades, and
  // collapsed GradeMap per date — reused below for category rollups, starts,
  // and progression tallies instead of filtering ratingRows a second time.
  const firstCollapsedGradeBySlug = new Map<string, SkillGrade>();
  const collapsedByDate = new Map<string, GradeMap>();
  const asOfRecordsByDate = new Map<string, RatingRecord[]>();
  for (const date of sortedDates) {
    const asOfRecords = ratingRows
      .filter((row) => row.sessionDate <= date)
      .map(rowToRecord);
    const collapsed = collapseSidedGrades(latestEffectiveRatings(asOfRecords));
    asOfRecordsByDate.set(date, asOfRecords);
    collapsedByDate.set(date, collapsed);
    for (const [slug, grade] of Object.entries(collapsed)) {
      if (!firstCollapsedGradeBySlug.has(slug)) {
        firstCollapsedGradeBySlug.set(slug, grade);
      }
    }
  }

  const points: ScoreHistoryPoint[] = [];
  for (const date of sortedDates) {
    // Pre-computed in the loop above; never undefined for dates in
    // sortedDates. The `?? []` fallback keeps TypeScript happy without a
    // non-null assertion.
    const asOfRecords = asOfRecordsByDate.get(date) ?? [];
    const collapsed = collapsedByDate.get(date) ?? {};

    const perStroke: PerStrokeGrades = {
      ...(collapsed[HEAD_POSITION_SLUGS.free] !== undefined && { free: collapsed[HEAD_POSITION_SLUGS.free] }),
      ...(collapsed[HEAD_POSITION_SLUGS.back] !== undefined && { back: collapsed[HEAD_POSITION_SLUGS.back] }),
      ...(collapsed[HEAD_POSITION_SLUGS.breast] !== undefined && { breast: collapsed[HEAD_POSITION_SLUGS.breast] }),
      ...(collapsed[HEAD_POSITION_SLUGS.fly] !== undefined && { fly: collapsed[HEAD_POSITION_SLUGS.fly] }),
    };
    const headPosOverall = headPositionOverall(perStroke);

    const categoryRollups: ScoreHistoryCategoryRollup[] = orderedCategories.map((bucket) => {
      let sum = 0;
      let assessedCount = 0;
      for (const slug of bucket.skillSlugs) {
        const grade = collapsed[slug];
        if (grade === undefined || grade === null) continue;
        if (grade === "no_concept") continue;
        sum += grade === "not_legal" ? 0 : grade;
        assessedCount += 1;
      }
      return {
        categoryId: bucket.categoryId,
        categorySlug: bucket.categorySlug,
        categoryName: bucket.categoryName,
        average: assessedCount > 0 ? sum / assessedCount : null,
        assessedCount,
        totalCount: bucket.skillSlugs.length,
      };
    });

    const startEntries: ScoreHistoryStart[] = starts.map((start) => ({
      slug: start.slug,
      name: start.name,
      grade: calculateStartGrade(start.componentSlugs, asOfRecords),
    }));

    // Progression tallies. Scanned over the collapsed GradeMap so counts
    // live at the per-skill granularity, not per-rating.
    const counts = emptyLevelCounts();
    let totalLevelsGained = 0;
    let skillsMastered = 0;
    let skillsLearned = 0;
    for (const [slug, grade] of Object.entries(collapsed)) {
      tallyLevel(counts, grade);
      const numeric = numericGrade(grade);
      if (numeric !== null && numeric >= MASTERY_LEVEL) skillsMastered += 1;
      const baseline = firstCollapsedGradeBySlug.get(slug);
      const baselineNumeric = numericGrade(baseline);
      if (numeric !== null && baselineNumeric !== null && numeric > baselineNumeric) {
        totalLevelsGained += numeric - baselineNumeric;
      }
      // "Learned": the swimmer has reached a numeric 1..5 grade on this
      // skill. Prior state before any rating is "unrated" (absent from the
      // map), so hitting numeric is itself the transition. not_legal and
      // no_concept don't count as learned; a numeric grade later does.
      if (numeric !== null) skillsLearned += 1;
    }

    // Pass 3: per-screen-group rollups. Same latest-effective-grade logic
    // as categoryRollups (no_concept excluded, not_legal counts as 0), but
    // bucketed by SCREEN_SECTIONS instead of catalog category. A skill in
    // more than one section/screen contributes once per group it belongs
    // to with the same effective grade.
    //
    // Composite starts: one slug per composite is in `slugs` (so they add
    // 1 to totalCount per group). Their contribution to assessedCount and
    // the average comes from the per-date `startEntries` built above, not
    // from `collapsed[slug]` (which is undefined for composites — they're
    // never rated directly).
    const startGradeBySlug = new Map<string, StartGradeResult>();
    for (const entry of startEntries) {
      startGradeBySlug.set(entry.slug, entry.grade);
    }
    const screenGroupRollups: ScoreHistoryScreenGroupRollup[] = SCREEN_SLUGS.map((screenSlug) => {
      const slugs = uniqueScreenSkillSlugs(screenSlug).filter((slug) => countingSlugs.has(slug));
      let sum = 0;
      let assessedCount = 0;
      for (const slug of slugs) {
        if (compositeSlugs.has(slug)) {
          const startGrade = startGradeBySlug.get(slug);
          if (!startGrade) continue;
          if (startGrade.status === "graded") {
            sum += startGrade.grade;
            assessedCount += 1;
          } else if (startGrade.status === "not_legal") {
            // Not legal still counts as rated — contributes 0 to the sum,
            // same as non-composite not_legal below.
            assessedCount += 1;
          }
          // in_progress and no_concept: in total only, not rated.
          continue;
        }
        const grade = collapsed[slug];
        if (grade === undefined || grade === null) continue;
        if (grade === "no_concept") continue;
        sum += grade === "not_legal" ? 0 : grade;
        assessedCount += 1;
      }
      return {
        screenSlug,
        name: PROGRESS_GROUP_LABELS[screenSlug],
        average: assessedCount > 0 ? sum / assessedCount : null,
        assessedCount,
        totalCount: slugs.length,
      };
    });

    // Every date in sortedDates came from a non-voided rating, so the
    // session row must exist. Fall back to the empty string if a race ever
    // drops it — the chart's deep link will 404 on the server rather than
    // silently misroute to another swimmer's session.
    const primary = primarySessionIdByDate.get(date);
    points.push({
      sessionDate: date,
      sessionId: primary?.id ?? "",
      headPositionOverall: headPosOverall,
      categoryRollups,
      screenGroupRollups,
      starts: startEntries,
      counts,
      totalLevelsGained,
      skillsMastered,
      skillsLearned,
    });
  }

  // Recent effective-grade changes across all (skill, side) keys. Walks each
  // key's non-voided, non-superseded ratings in temporal order and emits a
  // transition when the SkillGrade changes. Equal consecutive grades don't
  // emit. First-ever ratings don't emit (first-rated transitions are a
  // milestone, not a change). Capped at the 20 newest by sessionDate.
  const liveRatings = ratingRows.filter((row) => row.voidedAt === null && row.supersededAt === null);
  const byKey = new Map<string, FullRow[]>();
  for (const row of liveRatings) {
    const key = row.side !== null ? `${row.slug}:${row.side}` : row.slug;
    const existing = byKey.get(key);
    if (existing) existing.push(row);
    else byKey.set(key, [row]);
  }
  const allChanges: ScoreHistoryRecentChange[] = [];
  for (const [, rows] of byKey) {
    rows.sort((rowA, rowB) => rowA.ratedAt.getTime() - rowB.ratedAt.getTime());
    for (let index = 1; index < rows.length; index++) {
      const previous = rows[index - 1]!;
      const current = rows[index]!;
      const fromGrade = rowToSkillGrade(previous);
      const toGrade = rowToSkillGrade(current);
      if (fromGrade === null || toGrade === null) continue;
      if (gradesEqual(fromGrade, toGrade)) continue;
      const direction = gradeRank(toGrade) >= gradeRank(fromGrade) ? "up" : "down";
      allChanges.push({
        skillSlug: current.slug,
        skillName: current.skillName,
        side: current.side,
        fromGrade,
        toGrade,
        direction,
        sessionDate: current.sessionDate,
        sessionId: current.sessionId,
      });
    }
  }
  allChanges.sort((changeA, changeB) => {
    if (changeA.sessionDate !== changeB.sessionDate) {
      return changeA.sessionDate < changeB.sessionDate ? 1 : -1;
    }
    return changeA.skillName.localeCompare(changeB.skillName);
  });
  const recentChanges = allChanges.slice(0, 20);

  // Milestones. Walks dates in ascending order and emits each milestone the
  // first time its criterion is satisfied, so a swimmer sees at most one of
  // each (type, subject) pair. Rating-based milestones (legal / learned /
  // mastered / unlocked) share the per-date collapsedByDate map so they drop
  // voided and superseded rows exactly like the counts above. Personal-best
  // milestones come from a separate meet-swim stream and use the meet's
  // swumOn date as their sessionDate.
  const milestones: ScoreHistoryMilestone[] = [];

  const nameBySlug = new Map(allSkillRows.map((row) => [row.slug, row.name]));
  const slugById = new Map(allSkillRows.map((row) => [row.id, row.slug]));
  const depRows = await db
    .select({
      skillId: skillDependencies.skillId,
      dependsOnSkillId: skillDependencies.dependsOnSkillId,
    })
    .from(skillDependencies);
  const prereqSlugsBySlug = new Map<string, string[]>();
  for (const row of depRows) {
    const childSlug = slugById.get(row.skillId);
    const prereqSlug = slugById.get(row.dependsOnSkillId);
    if (!childSlug || !prereqSlug) continue;
    const existing = prereqSlugsBySlug.get(childSlug);
    if (existing) existing.push(prereqSlug);
    else prereqSlugsBySlug.set(childSlug, [prereqSlug]);
  }

  const seenLearned = new Set<string>();
  const everNotLegal = new Set<string>();
  const seenLegal = new Set<string>();
  const seenMastered = new Set<string>();
  const seenUnlocked = new Set<string>();

  for (const date of sortedDates) {
    const collapsed = collapsedByDate.get(date) ?? {};
    const primarySessionId = primarySessionIdByDate.get(date)?.id ?? "";

    for (const [slug, grade] of Object.entries(collapsed)) {
      if (grade === "not_legal") everNotLegal.add(slug);
      const numeric = numericGrade(grade);
      const skillName = nameBySlug.get(slug) ?? slug;

      if (numeric !== null && everNotLegal.has(slug) && !seenLegal.has(slug)) {
        milestones.push({
          type: "skill_legal",
          sessionDate: date,
          sessionId: primarySessionId,
          skillSlug: slug,
          skillName,
        });
        seenLegal.add(slug);
      }

      if (numeric !== null && !seenLearned.has(slug)) {
        milestones.push({
          type: "skill_learned",
          sessionDate: date,
          sessionId: primarySessionId,
          skillSlug: slug,
          skillName,
        });
        seenLearned.add(slug);
      }

      if (numeric !== null && numeric >= MASTERY_LEVEL && !seenMastered.has(slug)) {
        milestones.push({
          type: "skill_mastered",
          sessionDate: date,
          sessionId: primarySessionId,
          skillSlug: slug,
          skillName,
        });
        seenMastered.add(slug);
      }
    }

    // Prereq-driven unlocks: emit for every catalog skill whose declared
    // prerequisites are now all at numeric 1..5. Independent of whether the
    // dependent skill itself has been rated — the milestone is the gate
    // opening, not the first swim through it.
    for (const [childSlug, prereqSlugs] of prereqSlugsBySlug) {
      if (seenUnlocked.has(childSlug)) continue;
      const allMet = prereqSlugs.every(
        (prereqSlug) => numericGrade(collapsed[prereqSlug]) !== null,
      );
      if (allMet) {
        milestones.push({
          type: "skill_unlocked",
          sessionDate: date,
          sessionId: primarySessionId,
          skillSlug: childSlug,
          skillName: nameBySlug.get(childSlug) ?? childSlug,
        });
        seenUnlocked.add(childSlug);
      }
    }
  }

  // Personal bests: walk meet swims chronologically and emit on every new
  // minimum per (eventDistance, eventStroke, course). The first time an
  // event is swum counts as a PB — there's no earlier time to beat.
  const meetSwimRows = await db
    .select({
      eventDistance: meetSwims.eventDistance,
      eventStroke: meetSwims.eventStroke,
      course: meetSwims.course,
      swumOn: meetSwims.swumOn,
      timeHundredths: meetSwims.timeHundredths,
      createdAt: meetSwims.createdAt,
      meetName: meets.name,
    })
    .from(meetSwims)
    .leftJoin(meets, eq(meets.id, meetSwims.meetId))
    .where(
      and(
        eq(meetSwims.swimmerId, swimmerId),
        eq(meetSwims.swimType, "meet"),
        eq(meetSwims.isDq, false),
        isNotNull(meetSwims.timeHundredths),
      ),
    );
  meetSwimRows.sort((rowA, rowB) => {
    if (rowA.swumOn !== rowB.swumOn) return rowA.swumOn < rowB.swumOn ? -1 : 1;
    return rowA.createdAt.getTime() - rowB.createdAt.getTime();
  });
  const bestTimeByEvent = new Map<string, number>();
  for (const row of meetSwimRows) {
    // `isNotNull` filter above means timeHundredths is non-null here.
    const time = row.timeHundredths as number;
    const key = `${row.eventDistance}|${row.eventStroke}|${row.course}`;
    const previous = bestTimeByEvent.get(key);
    if (previous === undefined || time < previous) {
      bestTimeByEvent.set(key, time);
      milestones.push({
        type: "personal_best",
        sessionDate: row.swumOn,
        eventDistance: row.eventDistance,
        eventStroke: row.eventStroke,
        course: row.course,
        timeHundredths: time,
        meetName: row.meetName,
      });
    }
  }

  // Newest first with a deterministic tiebreak so repeat queries render in
  // the same order even when several milestones land on one date.
  milestones.sort((milestoneA, milestoneB) => {
    if (milestoneA.sessionDate !== milestoneB.sessionDate) {
      return milestoneA.sessionDate < milestoneB.sessionDate ? 1 : -1;
    }
    if (milestoneA.type !== milestoneB.type) {
      return milestoneA.type.localeCompare(milestoneB.type);
    }
    const keyA = milestoneA.type === "personal_best"
      ? `${milestoneA.eventStroke}|${milestoneA.eventDistance}|${milestoneA.course}`
      : milestoneA.skillSlug;
    const keyB = milestoneB.type === "personal_best"
      ? `${milestoneB.eventStroke}|${milestoneB.eventDistance}|${milestoneB.course}`
      : milestoneB.skillSlug;
    return keyA.localeCompare(keyB);
  });

  // Fault trends (coach-only). Walks ratingFaultTags joined to live
  // skill_ratings in the 90-day window ending at `options.now ?? new Date()`
  // and groups counts per (faultTag, session_date). Zero-fills every session
  // date in the window the swimmer had any rating so a declining tag can be
  // seen going to zero. Parent callers must pass includeFaultTrends=false so
  // the fault data never reaches the parent response.
  const faultTrends: ScoreHistoryFaultTrend[] = [];
  if (options.includeFaultTrends) {
    const anchor = options.now ?? new Date();
    const windowStart = new Date(anchor);
    windowStart.setUTCDate(windowStart.getUTCDate() - FAULT_TREND_WINDOW_DAYS);
    const windowStartIso = windowStart.toISOString().slice(0, 10);

    // ratingRows carries parent session_ids but not rating ids, so re-query
    // live rating ids in the window keyed to session_date.
    const windowRatings = await db
      .select({
        ratingId: skillRatings.id,
        sessionDate: evaluationSessions.sessionDate,
      })
      .from(skillRatings)
      .innerJoin(evaluationSessions, eq(evaluationSessions.id, skillRatings.sessionId))
      .where(
        and(
          eq(skillRatings.swimmerId, swimmerId),
          isNull(skillRatings.voidedAt),
          isNull(skillRatings.supersededAt),
          gte(evaluationSessions.sessionDate, windowStartIso),
        ),
      );

    const faultRows = windowRatings.length === 0
      ? []
      : await db
          .select({
            ratingId: ratingFaultTags.ratingId,
            faultTag: ratingFaultTags.faultTag,
          })
          .from(ratingFaultTags)
          .where(inArray(ratingFaultTags.ratingId, windowRatings.map((row) => row.ratingId)));

    const dateByRatingId = new Map(windowRatings.map((row) => [row.ratingId, row.sessionDate]));
    const windowDates = [...new Set(windowRatings.map((row) => row.sessionDate))].sort();
    const countsByTag = new Map<string, Map<string, number>>();
    for (const row of faultRows) {
      const date = dateByRatingId.get(row.ratingId);
      if (!date) continue;
      const perDate = countsByTag.get(row.faultTag) ?? new Map<string, number>();
      perDate.set(date, (perDate.get(date) ?? 0) + 1);
      countsByTag.set(row.faultTag, perDate);
    }

    for (const [faultTag, perDate] of countsByTag) {
      const points = windowDates.map((date) => ({
        sessionDate: date,
        count: perDate.get(date) ?? 0,
      }));
      faultTrends.push({ faultTag, points });
    }
    faultTrends.sort((trendA, trendB) => trendA.faultTag.localeCompare(trendB.faultTag));
  }

  // Measurement series: for every (skill, unit) with at least one live rating
  // that carries a non-null measurementValue, emit an ascending time series.
  // Splitting by unit means a coach who changed unit mid-history gets two
  // cleanly separated lines rather than a smoothed mix of incompatible scales.
  const measurementRows = await db
    .select({
      skillSlug: skills.slug,
      skillName: skills.name,
      measurementValue: skillRatings.measurementValue,
      measurementUnit: skillRatings.measurementUnit,
      sessionId: skillRatings.sessionId,
      sessionDate: evaluationSessions.sessionDate,
      ratedAt: skillRatings.ratedAt,
    })
    .from(skillRatings)
    .innerJoin(skills, eq(skills.id, skillRatings.skillId))
    .innerJoin(evaluationSessions, eq(evaluationSessions.id, skillRatings.sessionId))
    .where(
      and(
        eq(skillRatings.swimmerId, swimmerId),
        isNull(skillRatings.voidedAt),
        isNull(skillRatings.supersededAt),
      ),
    );

  const measurementSeriesByKey = new Map<string, ScoreHistoryMeasurementSeries>();
  for (const row of measurementRows) {
    if (row.measurementValue === null || row.measurementUnit === null) continue;
    const unit = row.measurementUnit as MeasurementUnit;
    const key = `${row.skillSlug}|${unit}`;
    const parsed = Number(row.measurementValue);
    if (!Number.isFinite(parsed)) continue;
    const existing = measurementSeriesByKey.get(key);
    const point = { sessionDate: row.sessionDate, sessionId: row.sessionId, value: parsed };
    if (existing) {
      existing.points.push(point);
    } else {
      measurementSeriesByKey.set(key, {
        skillSlug: row.skillSlug,
        skillName: row.skillName,
        unit,
        direction: MEASUREMENT_DIRECTION[unit],
        points: [point],
      });
    }
  }
  const measurements = [...measurementSeriesByKey.values()];
  for (const series of measurements) {
    series.points.sort((pointA, pointB) =>
      pointA.sessionDate < pointB.sessionDate ? -1 : pointA.sessionDate > pointB.sessionDate ? 1 : 0,
    );
  }
  measurements.sort((seriesA, seriesB) => {
    if (seriesA.skillSlug !== seriesB.skillSlug) return seriesA.skillSlug.localeCompare(seriesB.skillSlug);
    return seriesA.unit.localeCompare(seriesB.unit);
  });

  // Season rollup for the Overview headline. `options.now` is the same test
  // anchor the fault-trend window uses; converting here to the LA date
  // string that currentSeasonStartYear expects keeps the "which season are
  // we in" boundary in lockstep with the rest of the app. When unset,
  // computeSeasonSummary falls back to todayLA().
  const todayLAIso = options.now
    ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(options.now)
    : undefined;
  const seasonSummary = computeSeasonSummary({
    sortedDates,
    collapsedByDate,
    countingSlugs,
    ...(todayLAIso !== undefined && { todayLAIso }),
  });

  return { points, recentChanges, milestones, faultTrends, measurements, seasonSummary };
}

function rowToSkillGrade(row: FullRow): SkillGrade {
  if (row.notLegal) return "not_legal";
  if (row.noConcept) return "no_concept";
  return (row.grade as 1 | 2 | 3 | 4 | 5 | null);
}

function gradesEqual(gradeA: SkillGrade, gradeB: SkillGrade): boolean {
  return gradeA === gradeB;
}
