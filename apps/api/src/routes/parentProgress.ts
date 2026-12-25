import { Router } from "express";
import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "../db/client";
import {
  evaluationSessions,
  lessonLocations,
  lessonSwimmers,
  lessons,
  meetSwims,
  meets,
  profiles,
  skillCategories,
  skillLevelDescriptors,
  skillRatings,
  skills,
  swimmers,
} from "../db/schema";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";
import { requireUser } from "../middleware/requireUser";
import { requireParent } from "../middleware/requireParent";
import { requireHouseholdMember } from "../middleware/requireHouseholdMember";
import { requireHouseholdSwimmer } from "../middleware/requireHouseholdSwimmer";
import { computeGolfScoreTrends } from "../lib/golfScoreTrends";
import { computeSwimmerProgress } from "../lib/progressCalculation";
import { computeScoreHistory } from "../lib/scoreHistory";
import { computeTimesView } from "../lib/timesView";
import {
  formatSwimTime,
  IdParamsSchema,
  MASTERY_LEVEL,
  ParentGolfScoreTrendsResponseSchema,
  ParentPersonalBestsResponseSchema,
  ParentScoreHistoryResponseSchema,
  ParentSwimmerProgressResponseSchema,
  ParentSwimmerSummariesResponseSchema,
  SCREEN_NAMES,
  type IdParams,
  type LatestCoachingPriority,
  type ParentCoachingNote,
  type ParentGolfScoreTrendsResponse,
  type ParentPersonalBest,
  type ParentPersonalBestsResponse,
  type ParentSwimmerSummariesResponse,
  type ParentSwimmerSummary,
  type ParentSwimmerSummaryBestEvent,
  type ParentSwimmerSummaryLastPastLesson,
  type ParentSwimmerSummaryNextLesson,
  type ParentSwimmerSummaryNextSkill,
  type ParentSwimmerSummaryRecentMastery,
  type ParentSwimmerSummarySkillsRated,
  type ParentSwimmerProgressResponse,
  type SwimStroke,
} from "@swim-app/shared";

export const parentProgressRouter = Router();

// Server-side first-name derivation so the parent progress response never
// carries the coach's last name. Returns null for empty / null / undefined
// input so the client falls back to "From your coach" copy.
function firstNameOf(fullName: string | null | undefined): string | null {
  if (fullName === null || fullName === undefined) return null;
  const trimmed = fullName.trim();
  if (trimmed.length === 0) return null;
  const first = trimmed.split(/\s+/)[0];
  if (first === undefined || first.length === 0) return null;
  return first;
}

// GET /swimmers/:id/progress — parent-facing progress (no fault tags, no coach fields)
parentProgressRouter.get(
  "/:id/progress",
  requireUser,
  requireParent,
  validate({ params: IdParamsSchema }),
  requireHouseholdMember,
  requireHouseholdSwimmer,
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;
    const full = await computeSwimmerProgress(swimmerId, { audience: "parent" });

    const displayedSkillIds = full.skills.map((skill) => skill.skillId);

    // Fetch level descriptors, coaching-note sessions, and the single-latest
    // non-empty / non-voided priority in parallel.
    //
    // The "non-voided evaluation" rule: a session counts only when it has at
    // least one skill_ratings row with voidedAt IS NULL. A session whose every
    // rating has been voided is treated as a voided evaluation and skipped.
    const [descriptorRows, sessionRows, latestPriorityRows] = await Promise.all([
      displayedSkillIds.length > 0
        ? db
            .select({ skillId: skillLevelDescriptors.skillId, level: skillLevelDescriptors.level, text: skillLevelDescriptors.text })
            .from(skillLevelDescriptors)
            .where(inArray(skillLevelDescriptors.skillId, displayedSkillIds))
        : Promise.resolve([]),
      db
        .select({
          screenSlug: evaluationSessions.screenSlug,
          sessionDate: evaluationSessions.sessionDate,
          coachingPriority: evaluationSessions.coachingPriority,
        })
        .from(evaluationSessions)
        .where(eq(evaluationSessions.swimmerId, swimmerId))
        .orderBy(desc(evaluationSessions.sessionDate), desc(evaluationSessions.createdAt)),
      db
        .select({
          sessionDate: evaluationSessions.sessionDate,
          coachingPriority: evaluationSessions.coachingPriority,
          // Join the session's coach profile so the API can derive the
          // coach's first name server-side. Parents only ever see the
          // first name (per docs/accounts.md) — the full name is pulled
          // here but trimmed below so the last name never leaves the API.
          coachFullName: profiles.fullName,
        })
        .from(evaluationSessions)
        .leftJoin(profiles, eq(profiles.id, evaluationSessions.coachId))
        .where(
          and(
            eq(evaluationSessions.swimmerId, swimmerId),
            isNotNull(evaluationSessions.coachingPriority),
            // Correlated EXISTS: skip sessions whose every rating is voided or
            // superseded. A session where every rating has been corrected is
            // still a non-empty session as long as at least one correction
            // row (supersedes_rating_id set, superseded_at null) exists —
            // that row satisfies this EXISTS.
            sql`EXISTS (
              SELECT 1 FROM ${skillRatings}
              WHERE ${skillRatings.sessionId} = ${evaluationSessions.id}
                AND ${skillRatings.voidedAt} IS NULL
                AND ${skillRatings.supersededAt} IS NULL
            )`,
          ),
        )
        .orderBy(desc(evaluationSessions.sessionDate), desc(evaluationSessions.createdAt))
        .limit(1),
    ]);

    const latestPriorityRow = latestPriorityRows[0];
    const latestCoachingPriority: LatestCoachingPriority | null =
      latestPriorityRow && latestPriorityRow.coachingPriority !== null
        ? {
            text: latestPriorityRow.coachingPriority,
            sessionDate: latestPriorityRow.sessionDate,
            coachFirstName: firstNameOf(latestPriorityRow.coachFullName),
          }
        : null;

    // Build per-skill descriptor map: skillId -> { "1": text, "2": text, ... }
    const descriptorMap = new Map<string, Record<string, string>>();
    for (const row of descriptorRows) {
      const existing = descriptorMap.get(row.skillId) ?? {};
      existing[String(row.level)] = row.text;
      descriptorMap.set(row.skillId, existing);
    }

    // Latest coaching note per screen. We only consider sessions with a
    // non-null priority — empty priorities aren't shown. First row per screen
    // wins since sessionRows are ordered by date DESC. (Voided-session
    // filtering is added below, at the single-latest-priority step.)
    const seenScreens = new Set<string>();
    const latestCoachingNotes: ParentCoachingNote[] = [];
    for (const row of sessionRows) {
      if (row.screenSlug === null) continue;
      if (row.coachingPriority === null) continue;
      if (seenScreens.has(row.screenSlug)) continue;
      seenScreens.add(row.screenSlug);
      latestCoachingNotes.push({
        screenSlug: row.screenSlug,
        screenName: SCREEN_NAMES[row.screenSlug] ?? row.screenSlug,
        text: row.coachingPriority,
        sessionDate: row.sessionDate,
      });
    }

    // Attach level descriptors per skill
    const parentSkills = full.skills.map((skill) => ({
      ...skill,
      ...(descriptorMap.has(skill.skillId) && { levelDescriptors: descriptorMap.get(skill.skillId) }),
    }));

    const response: ParentSwimmerProgressResponse = ParentSwimmerProgressResponseSchema.parse({
      skills: parentSkills,
      startProgress: full.startProgress,
      headPositionOverall: full.headPositionOverall,
      coachingPriorities: full.coachingPriorities,
      latestCoachingNotes,
      latestCoachingPriority,
    });

    req.log.info({ swimmerId, skillCount: parentSkills.length }, "parent swimmer progress fetched");
    res.json(response);
  }),
);

// GET /swimmers/:id/score-history: parent-facing time-series for charts.
// Reuses the same computation as the coach endpoint. The response contains
// only derived aggregates (head position overall, per-category averages,
// start grade progression) and never leaks fault tags, voided rows, or coach
// notes. Access is gated by the same middleware chain as the parent progress
// route: parent role, member of the swimmer's household, swimmer is active.
parentProgressRouter.get(
  "/:id/score-history",
  requireUser,
  requireParent,
  validate({ params: IdParamsSchema }),
  requireHouseholdMember,
  requireHouseholdSwimmer,
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;
    // Pass includeFaultTrends:false EXPLICITLY so the contract isn't tied
    // to a library default; the result still carries a `faultTrends: []`
    // field and sessionIds on every point / recentChange / milestone /
    // measurement point. The parent-facing shape omits both — fault data
    // because parents never see negative coaching language, sessionIds
    // because they exist to deep-link to the coach edit page which parents
    // can't reach (ADR 032). Both omissions are serialization-boundary
    // invariants: `.strict()` on the parent schema rejects any slip-through
    // at parse time instead of silently reaching a parent client.
    const raw = await computeScoreHistory(swimmerId, { includeFaultTrends: false });
    const parentFacing = {
      points: raw.points.map(({ sessionId: _sessionId, ...rest }) => rest),
      recentChanges: raw.recentChanges.map(({ sessionId: _sessionId, ...rest }) => rest),
      milestones: raw.milestones.map((milestone) =>
        milestone.type === "personal_best"
          ? milestone
          : (() => {
              const { sessionId: _sessionId, ...rest } = milestone;
              return rest;
            })(),
      ),
      measurements: raw.measurements.map((series) => ({
        ...series,
        points: series.points.map(({ sessionId: _sessionId, ...rest }) => rest),
      })),
      // Season rollup carries no session ids and no coach-only data, so it
      // passes through unchanged. The strict parent schema parse below is
      // still the enforcement boundary.
      seasonSummary: raw.seasonSummary,
    };
    const body = ParentScoreHistoryResponseSchema.parse(parentFacing);
    req.log.info({ swimmerId, pointCount: body.points.length }, "parent score history fetched");
    res.json(body);
  }),
);

// GET /swimmers/:id/golf-score: parent-facing golf-score trends.
// Mirrors /coach/swimmers/:id/golf-score-trends with one difference:
// each trend point has `sessionId` stripped, since parents can't reach
// the per-session edit affordance that id deep-links to. The computation
// itself is shared — see lib/golfScoreTrends.ts — so the two routes
// never drift on cohort / age-band / aggregation rules.
parentProgressRouter.get(
  "/:id/golf-score",
  requireUser,
  requireParent,
  validate({ params: IdParamsSchema }),
  requireHouseholdMember,
  requireHouseholdSwimmer,
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;
    // audience: "parent" tells the shared library to build points without
    // sessionId at all — no post-hoc strip at this boundary, so a future
    // caller can't forget to clean up.
    const parentFacing: ParentGolfScoreTrendsResponse = await computeGolfScoreTrends(
      swimmerId,
      req.log,
      { audience: "parent" },
    );
    // Parse through the strict parent schema so a future addition of a
    // coach-only field to the point shape fails here rather than
    // reaching the client.
    const body = ParentGolfScoreTrendsResponseSchema.parse(parentFacing);
    req.log.info({ swimmerId, trendCount: body.trends.length }, "parent golf score fetched");
    res.json(body);
  }),
);

// GET /swimmers/:id/personal-bests: parent-facing personal bests.
// Mirrors the coach-side best-time computation (meet swims only, grouped by
// event + course, MIN(timeHundredths)) and joins meets to include the meet
// date and name of the swim that set each PB.
parentProgressRouter.get(
  "/:id/personal-bests",
  requireUser,
  requireParent,
  validate({ params: IdParamsSchema }),
  requireHouseholdMember,
  requireHouseholdSwimmer,
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;

    const pbRows = await db
      .select({
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: sql<number>`MIN(${meetSwims.timeHundredths})`.as("time_hundredths"),
      })
      .from(meetSwims)
      .where(
        and(
          eq(meetSwims.swimmerId, swimmerId),
          eq(meetSwims.swimType, "meet"),
          eq(meetSwims.isDq, false),
          isNotNull(meetSwims.timeHundredths),
        ),
      )
      .groupBy(meetSwims.eventDistance, meetSwims.eventStroke, meetSwims.course);

    const swimRows = pbRows.length === 0
      ? []
      : await db
          .select({
            eventDistance: meetSwims.eventDistance,
            eventStroke: meetSwims.eventStroke,
            course: meetSwims.course,
            timeHundredths: meetSwims.timeHundredths,
            meetName: meets.name,
            meetStartDate: meets.startDate,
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

    const personalBests: ParentPersonalBest[] = pbRows.flatMap((pb) => {
      const match = swimRows.find(
        (row) =>
          row.eventDistance === pb.eventDistance &&
          row.eventStroke === pb.eventStroke &&
          row.course === pb.course &&
          row.timeHundredths === pb.timeHundredths,
      );
      if (!match) return [];
      return [
        {
          eventDistance: pb.eventDistance,
          eventStroke: pb.eventStroke,
          course: pb.course,
          timeHundredths: pb.timeHundredths,
          timeString: formatSwimTime(pb.timeHundredths),
          meetStartDate: match.meetStartDate ?? null,
          meetName: match.meetName ?? null,
        },
      ];
    });

    const body: ParentPersonalBestsResponse = ParentPersonalBestsResponseSchema.parse({
      personalBests,
    });

    req.log.info(
      { swimmerId, pbCount: personalBests.length },
      "parent swimmer personal bests fetched",
    );
    res.json(body);
  }),
);

// GET /swimmers/:id/times-view: parent-facing swimmer Times tab + chart
// payload. Same compute as /coach/swimmers/:id/times-view — delegated to
// `lib/timesView.ts` — but gated on household membership. The response
// shape is identical to the coach one, including meetId references; the
// UI chooses not to link those because parents can't visit coach meet
// pages. birthDate is never serialized on either side.
parentProgressRouter.get(
  "/:id/times-view",
  requireUser,
  requireParent,
  validate({ params: IdParamsSchema }),
  requireHouseholdMember,
  requireHouseholdSwimmer,
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;
    const swimmerRows = await db
      .select({
        id: swimmers.id,
        firstName: swimmers.firstName,
        lastName: swimmers.lastName,
        birthDate: swimmers.birthDate,
        sex: swimmers.sex,
      })
      .from(swimmers)
      .where(and(isNull(swimmers.archivedAt), eq(swimmers.id, swimmerId)))
      .limit(1);
    const swimmer = swimmerRows[0];
    if (!swimmer) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const body = await computeTimesView(swimmer);
    req.log.info({ swimmerId, courseCount: body.courses.length }, "parent times view fetched");
    res.json(body);
  }),
);

// GET /swimmers/me/summary: one row per active swimmer in the parent's
// household. Powers the dashboard swimmer cards in a single round-trip so the
// client does not have to fan out one request per swimmer. Four scoped queries:
// (1) active swimmers in the household, (2) next upcoming lesson per swimmer
// via DISTINCT ON, (3) latest evaluation date per swimmer with at least one
// live rating, (4) meet personal bests per swimmer. The best-event choice
// mirrors the previous dashboard logic: prefer the fastest 50 Free across
// courses, otherwise fall back to the lowest stroke order then shortest
// distance. Access control: same middleware chain as /swimmers/me so the
// response can never reach a non-parent or a user without a household.
parentProgressRouter.get(
  "/me/summary",
  requireUser,
  requireParent,
  requireHouseholdMember,
  validate({}),
  asyncHandler(async (req, res) => {
    const { householdId } = req;

    const activeSwimmers = await db
      .select({ id: swimmers.id, isPublic: swimmers.isPublic })
      .from(swimmers)
      .where(and(isNull(swimmers.archivedAt), eq(swimmers.householdId, householdId)));

    if (activeSwimmers.length === 0) {
      const empty: ParentSwimmerSummariesResponse = ParentSwimmerSummariesResponseSchema.parse({
        summaries: [],
      });
      res.json(empty);
      return;
    }

    const swimmerIds = activeSwimmers.map((row) => row.id);
    const now = new Date();
    // 30-day cutoff for the returning-family hero's "recently mastered"
    // field, keyed to the LA calendar so a late-night request on the East
    // Coast doesn't shift the window forward a day. Format is
    // YYYY-MM-DD, matching evaluation_sessions.session_date.
    const laTodayParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const laYear = Number(laTodayParts.find((part) => part.type === "year")?.value);
    const laMonth = Number(laTodayParts.find((part) => part.type === "month")?.value);
    const laDay = Number(laTodayParts.find((part) => part.type === "day")?.value);
    const masteryCutoffDate = new Date(Date.UTC(laYear, laMonth - 1, laDay - 30));
    const masteryCutoff = `${masteryCutoffDate.getUTCFullYear()}-${String(masteryCutoffDate.getUTCMonth() + 1).padStart(2, "0")}-${String(masteryCutoffDate.getUTCDate()).padStart(2, "0")}`;

    const [
      nextLessonRows,
      lastEvalRows,
      pbRows,
      lastCompletedRows,
      recentMasteryRows,
      nextSkillRows,
      ratedCountRows,
      totalSkillsRows,
    ] = await Promise.all([
      // (2) DISTINCT ON (ls.swimmer_id): one row per swimmer, the earliest
      // upcoming lesson they're on. Upcoming = status in (pending, approved)
      // AND end time > now, matching the /lessons?filter=upcoming definition.
      db.execute<{
        swimmer_id: string;
        starts_at: Date;
        duration_minutes: number;
        location_name: string;
      }>(sql`
        SELECT DISTINCT ON (${lessonSwimmers.swimmerId})
          ${lessonSwimmers.swimmerId} AS swimmer_id,
          ${lessons.startsAt} AS starts_at,
          ${lessons.durationMinutes} AS duration_minutes,
          ${lessonLocations.name} AS location_name
        FROM ${lessonSwimmers}
        INNER JOIN ${lessons} ON ${lessons.id} = ${lessonSwimmers.lessonId}
        INNER JOIN ${lessonLocations} ON ${lessonLocations.id} = ${lessons.locationId}
        WHERE ${lessons.householdId} = ${householdId}
          AND ${lessons.status} IN ('pending', 'approved')
          AND ${lessons.startsAt} + ${lessons.durationMinutes} * interval '1 minute' > ${now.toISOString()}::timestamptz
          AND ${lessonSwimmers.swimmerId} IN (${sql.join(
            swimmerIds.map((id) => sql`${id}::uuid`),
            sql`, `,
          )})
        ORDER BY ${lessonSwimmers.swimmerId}, ${lessons.startsAt} ASC
      `),
      // (3) Latest evaluation date per swimmer. A session only counts when it
      // has at least one non-voided, non-superseded rating — matches the
      // "non-voided evaluation" rule used elsewhere in this file so the
      // relative-date label stays consistent with the rest of the parent UI.
      db
        .select({
          swimmerId: evaluationSessions.swimmerId,
          lastSessionDate: sql<string>`MAX(${evaluationSessions.sessionDate})`.as(
            "last_session_date",
          ),
        })
        .from(evaluationSessions)
        .where(
          and(
            inArray(evaluationSessions.swimmerId, swimmerIds),
            sql`EXISTS (
              SELECT 1 FROM ${skillRatings}
              WHERE ${skillRatings.sessionId} = ${evaluationSessions.id}
                AND ${skillRatings.voidedAt} IS NULL
                AND ${skillRatings.supersededAt} IS NULL
            )`,
          ),
        )
        .groupBy(evaluationSessions.swimmerId),
      // (4) Meet personal bests per swimmer, grouped by event+course. Practice
      // swims are excluded, matching the single-swimmer /personal-bests route.
      db
        .select({
          swimmerId: meetSwims.swimmerId,
          eventDistance: meetSwims.eventDistance,
          eventStroke: meetSwims.eventStroke,
          course: meetSwims.course,
          timeHundredths: sql<number>`MIN(${meetSwims.timeHundredths})`.as(
            "time_hundredths",
          ),
        })
        .from(meetSwims)
        .where(
          and(
            inArray(meetSwims.swimmerId, swimmerIds),
            eq(meetSwims.swimType, "meet"),
            eq(meetSwims.isDq, false),
            isNotNull(meetSwims.timeHundredths),
          ),
        )
        .groupBy(
          meetSwims.swimmerId,
          meetSwims.eventDistance,
          meetSwims.eventStroke,
          meetSwims.course,
        ),
      // (5) Most recent past lesson per swimmer that actually happened.
      // Mirrors the status-agnostic "end_time has passed" rule used by
      // /dashboard/lessons?filter=past, narrowed to statuses where the
      // lesson was real: 'approved' (end passed but /internal/cron-tick
      // hasn't auto-completed yet) and 'completed' (cron did run).
      // Excludes canceled / declined / expired (never happened) and
      // no_show (didn't attend — "Keep it going" copy would be wrong).
      // Drives the returning-family hero ("Last lesson <date>") and the
      // state selection that swaps the dashboard into that hero when
      // there's no upcoming lesson.
      db.execute<{
        swimmer_id: string;
        starts_at: Date | string;
      }>(sql`
        SELECT DISTINCT ON (${lessonSwimmers.swimmerId})
          ${lessonSwimmers.swimmerId} AS swimmer_id,
          ${lessons.startsAt} AS starts_at
        FROM ${lessonSwimmers}
        INNER JOIN ${lessons} ON ${lessons.id} = ${lessonSwimmers.lessonId}
        WHERE ${lessons.householdId} = ${householdId}
          AND ${lessons.status} IN ('approved', 'completed')
          AND ${lessons.startsAt} + ${lessons.durationMinutes} * interval '1 minute' <= ${now.toISOString()}::timestamptz
          AND ${lessonSwimmers.swimmerId} IN (${sql.join(
            swimmerIds.map((id) => sql`${id}::uuid`),
            sql`, `,
          )})
        ORDER BY ${lessonSwimmers.swimmerId}, ${lessons.startsAt} DESC
      `),
      // (6) First-mastery-per-skill within the last 30 LA days, then the most
      // recent such event per swimmer. Semantic match for the ScoreHistory
      // `skill_mastered` milestone (the first time a skill's grade reaches
      // MASTERY_LEVEL) so the returning-family hero's "He/she just mastered
      // X" copy can't surface a re-rating of an already-mastered skill. Only
      // non-voided, non-superseded ratings participate.
      db.execute<{
        swimmer_id: string;
        skill_name: string;
        mastered_on: string;
      }>(sql`
        WITH first_mastery AS (
          SELECT
            ${skillRatings.swimmerId} AS swimmer_id,
            ${skillRatings.skillId} AS skill_id,
            MIN(${evaluationSessions.sessionDate}) AS mastered_on
          FROM ${skillRatings}
          INNER JOIN ${evaluationSessions}
            ON ${evaluationSessions.id} = ${skillRatings.sessionId}
          WHERE ${skillRatings.swimmerId} IN (${sql.join(
            swimmerIds.map((id) => sql`${id}::uuid`),
            sql`, `,
          )})
            AND ${skillRatings.voidedAt} IS NULL
            AND ${skillRatings.supersededAt} IS NULL
            AND ${skillRatings.grade} = ${MASTERY_LEVEL}
          GROUP BY ${skillRatings.swimmerId}, ${skillRatings.skillId}
        )
        SELECT DISTINCT ON (fm.swimmer_id)
          fm.swimmer_id,
          ${skills.name} AS skill_name,
          fm.mastered_on::text AS mastered_on
        FROM first_mastery fm
        INNER JOIN ${skills} ON ${skills.id} = fm.skill_id
        WHERE fm.mastered_on >= ${masteryCutoff}::date
        ORDER BY fm.swimmer_id, fm.mastered_on DESC
      `),
      // (7) Next skill per swimmer: the first catalog skill in display
      // order (skill_categories.sort_order, then skills.sort_order) that
      // the swimmer has NO current rating for. Mastered skills, in-
      // progress skills, no_concept, and not_legal are all excluded —
      // "Next up" is specifically about the first untried skill.
      //
      // Only ratable skill types count: rubric, measured, score. Rollup
      // and composite skills are derived from other ratings (never rated
      // directly), so they'd otherwise show up as "unrated" for every
      // swimmer forever and dominate the ORDER BY.
      //
      // If the swimmer has at least one non-voided, non-superseded
      // rating for every active ratable skill, the row is absent and
      // the client falls back to the no-next-skill hero copy.
      db.execute<{
        swimmer_id: string;
        skill_name: string;
      }>(sql`
        WITH rated_skills AS (
          SELECT DISTINCT
            ${skillRatings.swimmerId} AS swimmer_id,
            ${skillRatings.skillId} AS skill_id
          FROM ${skillRatings}
          WHERE ${skillRatings.swimmerId} IN (${sql.join(
            swimmerIds.map((id) => sql`${id}::uuid`),
            sql`, `,
          )})
            AND ${skillRatings.voidedAt} IS NULL
            AND ${skillRatings.supersededAt} IS NULL
        ),
        swimmer_ids AS (
          SELECT UNNEST(ARRAY[${sql.join(
            swimmerIds.map((id) => sql`${id}::uuid`),
            sql`, `,
          )}]::uuid[]) AS swimmer_id
        )
        SELECT DISTINCT ON (sw.swimmer_id)
          sw.swimmer_id,
          ${skills.name} AS skill_name
        FROM swimmer_ids sw
        CROSS JOIN ${skills}
        INNER JOIN ${skillCategories} ON ${skillCategories.id} = ${skills.categoryId}
        LEFT JOIN rated_skills rs
          ON rs.swimmer_id = sw.swimmer_id AND rs.skill_id = ${skills.id}
        WHERE ${skills.archivedAt} IS NULL
          AND ${skills.type} IN ('rubric', 'measured', 'score')
          AND rs.skill_id IS NULL
        ORDER BY sw.swimmer_id, ${skillCategories.sortOrder} ASC, ${skills.sortOrder} ASC
      `),
      // (8) Per-swimmer count of distinct catalog skills with any non-voided,
      // non-superseded rating. Powers the returning-family hero's
      // "<rated> of <total> skills rated" line.
      db
        .select({
          swimmerId: skillRatings.swimmerId,
          rated: sql<number>`COUNT(DISTINCT ${skillRatings.skillId})`.as("rated"),
        })
        .from(skillRatings)
        .where(
          and(
            inArray(skillRatings.swimmerId, swimmerIds),
            isNull(skillRatings.voidedAt),
            isNull(skillRatings.supersededAt),
          ),
        )
        .groupBy(skillRatings.swimmerId),
      // (9) Total count of active, ratable catalog skills —
      // household-independent, but bundled into the same Promise.all so
      // the summary endpoint stays a single-round-trip aggregator. Same
      // skill-type filter as the nextSkill query so "<rated> of <total>"
      // divides over the same denominator a parent sees in progress.
      db
        .select({
          total: sql<number>`COUNT(*)`.as("total"),
        })
        .from(skills)
        .where(
          and(
            isNull(skills.archivedAt),
            inArray(skills.type, ["rubric", "measured", "score"]),
          ),
        ),
    ]);

    // db.execute returns a RowList that still exposes array semantics; iterate
    // directly to collect typed next-lesson rows per swimmer.
    const nextLessonBySwimmer = new Map<string, ParentSwimmerSummaryNextLesson>();
    for (const row of nextLessonRows as unknown as Array<{
      swimmer_id: string;
      starts_at: Date | string;
      duration_minutes: number;
      location_name: string;
    }>) {
      const startsAt = row.starts_at instanceof Date
        ? row.starts_at.toISOString()
        : new Date(row.starts_at).toISOString();
      nextLessonBySwimmer.set(row.swimmer_id, {
        startsAt,
        durationMinutes: row.duration_minutes,
        locationName: row.location_name,
      });
    }

    const lastEvalBySwimmer = new Map<string, string>();
    for (const row of lastEvalRows) {
      if (row.lastSessionDate) lastEvalBySwimmer.set(row.swimmerId, row.lastSessionDate);
    }

    const pbsBySwimmer = new Map<
      string,
      Array<{ eventDistance: number; eventStroke: SwimStroke; timeHundredths: number }>
    >();
    for (const row of pbRows) {
      const existing = pbsBySwimmer.get(row.swimmerId) ?? [];
      existing.push({
        eventDistance: row.eventDistance,
        eventStroke: row.eventStroke,
        timeHundredths: row.timeHundredths,
      });
      pbsBySwimmer.set(row.swimmerId, existing);
    }

    const lastPastBySwimmer = new Map<string, ParentSwimmerSummaryLastPastLesson>();
    for (const row of lastCompletedRows as unknown as Array<{
      swimmer_id: string;
      starts_at: Date | string;
    }>) {
      const startsAt = row.starts_at instanceof Date
        ? row.starts_at.toISOString()
        : new Date(row.starts_at).toISOString();
      lastPastBySwimmer.set(row.swimmer_id, { startsAt });
    }

    const recentMasteryBySwimmer = new Map<string, ParentSwimmerSummaryRecentMastery>();
    for (const row of recentMasteryRows as unknown as Array<{
      swimmer_id: string;
      skill_name: string;
      mastered_on: string;
    }>) {
      recentMasteryBySwimmer.set(row.swimmer_id, {
        skillName: row.skill_name,
        masteredOn: row.mastered_on,
      });
    }

    const nextSkillBySwimmer = new Map<string, ParentSwimmerSummaryNextSkill>();
    for (const row of nextSkillRows as unknown as Array<{
      swimmer_id: string;
      skill_name: string;
    }>) {
      nextSkillBySwimmer.set(row.swimmer_id, { skillName: row.skill_name });
    }

    const ratedBySwimmer = new Map<string, number>();
    for (const row of ratedCountRows) {
      ratedBySwimmer.set(row.swimmerId, Number(row.rated));
    }
    const totalSkills = Number(totalSkillsRows[0]?.total ?? 0);

    const summaries: ParentSwimmerSummary[] = activeSwimmers.map((swimmer) => {
      const pbs = pbsBySwimmer.get(swimmer.id) ?? [];
      const bestEvent = pickBestEvent(pbs);
      const rated = ratedBySwimmer.get(swimmer.id) ?? 0;
      // Hide the "X of Y skills rated" chip for swimmers who've never been
      // evaluated. The hero's fallback copy already covers this branch.
      const skillsRated: ParentSwimmerSummarySkillsRated | null =
        rated > 0 ? { rated, total: totalSkills } : null;
      return {
        swimmerId: swimmer.id,
        nextLesson: nextLessonBySwimmer.get(swimmer.id) ?? null,
        lastEvaluatedOn: lastEvalBySwimmer.get(swimmer.id) ?? null,
        bestEvent,
        onLeaderboards: swimmer.isPublic && pbs.length > 0,
        lastPastLesson: lastPastBySwimmer.get(swimmer.id) ?? null,
        recentlyMasteredSkill: recentMasteryBySwimmer.get(swimmer.id) ?? null,
        nextSkill: nextSkillBySwimmer.get(swimmer.id) ?? null,
        skillsRated,
      };
    });

    const body: ParentSwimmerSummariesResponse = ParentSwimmerSummariesResponseSchema.parse({
      summaries,
    });

    req.log.info(
      { householdId, swimmerCount: summaries.length },
      "parent swimmer summary fetched",
    );
    res.json(body);
  }),
);

// Prefer the fastest 50 Free (across courses); otherwise fall back by stroke
// order (free, back, breast, fly, im), then shortest distance. Returns the
// pre-formatted label + timeString shape the parent card displays verbatim.
const STROKE_LABEL: Record<SwimStroke, string> = {
  free: "Free",
  back: "Back",
  breast: "Breast",
  fly: "Fly",
  im: "IM",
};
const STROKE_ORDER: Record<SwimStroke, number> = {
  free: 0,
  back: 1,
  breast: 2,
  fly: 3,
  im: 4,
};

function pickBestEvent(
  pbs: Array<{ eventDistance: number; eventStroke: SwimStroke; timeHundredths: number }>,
): ParentSwimmerSummaryBestEvent | null {
  if (pbs.length === 0) return null;

  const fiftyFrees = pbs.filter((pb) => pb.eventDistance === 50 && pb.eventStroke === "free");
  if (fiftyFrees.length > 0) {
    const fastest = fiftyFrees.reduce((best, current) =>
      current.timeHundredths < best.timeHundredths ? current : best,
    );
    return { label: "50 Free", timeString: formatSwimTime(fastest.timeHundredths) };
  }

  const sorted = [...pbs].sort((a, b) => {
    const strokeDiff = STROKE_ORDER[a.eventStroke] - STROKE_ORDER[b.eventStroke];
    if (strokeDiff !== 0) return strokeDiff;
    return a.eventDistance - b.eventDistance;
  });
  const pick = sorted[0];
  if (!pick) return null;
  return {
    label: `${pick.eventDistance} ${STROKE_LABEL[pick.eventStroke]}`,
    timeString: formatSwimTime(pick.timeHundredths),
  };
}
