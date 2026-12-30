import { Router } from "express";
import { and, asc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import {
  EvaluationsToFinishQuerySchema,
  EvaluationsToFinishResponseSchema,
  SkipEvalParamsSchema,
  type EvaluationsToFinishQuery,
  type EvaluationsToFinishResponse,
} from "@swim-app/shared";

import { db } from "../db/client";
import {
  evaluationSessions,
  lessonLocations,
  lessonSwimmers,
  lessons,
  swimmers,
} from "../db/schema";
import { nowUtc } from "../lib/clock";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";

export const coachEvaluationsToFinishRouter = Router();

// Floor for the "Evaluations to finish" list. Any lesson that started
// before this instant is invisible to the dashboard, so the migration
// doesn't flood Jason with months of ad-hoc lessons that were never
// going to be evaluated. The constant is a static server constant, not
// a DB value — if we ever reset the clock we bump this and ship. Set
// to the day migration 0120 landed (ADR 022 addendum).
const EVALUATIONS_TO_FINISH_START_ISO = "2026-12-28T00:00:00.000Z";

// Statuses that count as a lesson that actually happened. Canceled,
// declined, no_show, expired, and pending are excluded: a canceled or
// declined lesson didn't occur; a no-show has nothing to evaluate; a
// pending lesson in the past was never confirmed; expired is the
// system's own garbage collection. Narrower is safer than looser —
// surfacing extras here would pepper the dashboard with rows the coach
// then has to manually skip.
const HAPPENED_STATUSES = ["approved", "completed"] as const;

// ── GET /coach/evaluations-to-finish ─────────────────────────────────────────
//
// One row per (lesson, swimmer) still owed an evaluation:
// - Lesson start >= EVALUATIONS_TO_FINISH_START_ISO (never surface old
//   history) and <= now (lesson has started).
// - Lesson start + duration >= 14 LA days ago (we care about recent
//   lessons only — the schedule still exposes everything else).
// - Status in HAPPENED_STATUSES.
// - No evaluation_sessions row with (lesson_id, swimmer_id) matching.
// - lesson_swimmers.eval_skipped_at IS NULL.
// Oldest first so the coach works chronologically.
// ?swimmerId= narrows it to one swimmer, for the swimmer page.
coachEvaluationsToFinishRouter.get(
  "/evaluations-to-finish",
  validate({ query: EvaluationsToFinishQuerySchema }),
  asyncHandler(async (req, res) => {
    const { swimmerId } = req.query as EvaluationsToFinishQuery;
    const now = nowUtc();
    const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
    const migrationFloor = new Date(EVALUATIONS_TO_FINISH_START_ISO);

    const query = db
      .select({
        lessonId: lessons.id,
        swimmerId: swimmers.id,
        swimmerFirstName: swimmers.firstName,
        swimmerLastName: swimmers.lastName,
        startsAt: lessons.startsAt,
        durationMinutes: lessons.durationMinutes,
        poolName: lessonLocations.name,
      })
      .from(lessonSwimmers)
      .innerJoin(lessons, eq(lessons.id, lessonSwimmers.lessonId))
      .innerJoin(swimmers, eq(swimmers.id, lessonSwimmers.swimmerId))
      .leftJoin(lessonLocations, eq(lessonLocations.id, lessons.locationId))
      // Correlated anti-join: a LEFT JOIN that matches a session
      // (same lesson + same swimmer) and then filters WHERE
      // evaluation_sessions.id IS NULL to keep only the unevaluated
      // rows. Preferred over a correlated EXISTS subquery because
      // Drizzle types the column references on both sides of the ON
      // clause without the subquery dance.
      .leftJoin(
        evaluationSessions,
        and(
          eq(evaluationSessions.lessonId, lessonSwimmers.lessonId),
          eq(evaluationSessions.swimmerId, lessonSwimmers.swimmerId),
        ),
      )
      .where(
        and(
          inArray(lessons.status, [...HAPPENED_STATUSES]),
          gte(lessons.startsAt, migrationFloor),
          gte(lessons.startsAt, fourteenDaysAgo),
          // Lesson has ended: starts_at + duration <= now.
          // Interval arithmetic inline because `make_interval(mins => …)`
          // round-trips oddly through Drizzle's SQL tagged template on
          // some PG versions.
          sql`${lessons.startsAt} + (${lessons.durationMinutes} * interval '1 minute') <= ${now.toISOString()}::timestamptz`,
          isNull(lessonSwimmers.evalSkippedAt),
          isNull(evaluationSessions.id),
          swimmerId === undefined ? undefined : eq(swimmers.id, swimmerId),
        ),
      )
      .orderBy(asc(lessons.startsAt));

    const rows = await query;

    const response: EvaluationsToFinishResponse = {
      items: rows.map((row) => ({
        lessonId: row.lessonId,
        swimmerId: row.swimmerId,
        swimmerFirstName: row.swimmerFirstName,
        swimmerLastName: row.swimmerLastName,
        startsAt: row.startsAt.toISOString(),
        durationMinutes: row.durationMinutes,
        poolName: row.poolName,
      })),
    };

    req.log.info({ count: response.items.length }, "evaluations-to-finish fetched");

    // Validate the shape we're sending matches the shared schema at the
    // boundary, consistent with other coach dashboard endpoints.
    res.status(200).json(EvaluationsToFinishResponseSchema.parse(response));
  }),
);

// ── POST /coach/lessons/:lessonId/swimmers/:swimmerId/skip-eval ──────────────
//
// Marks this swimmer's participation in this lesson as "intentionally
// not evaluated". Returns 404 if the (lesson, swimmer) pair isn't on a
// lesson. Idempotent — a double-skip just refreshes the timestamp.
coachEvaluationsToFinishRouter.post(
  "/lessons/:lessonId/swimmers/:swimmerId/skip-eval",
  validate({ params: SkipEvalParamsSchema }),
  asyncHandler(async (req, res) => {
    const { lessonId, swimmerId } = req.params as { lessonId: string; swimmerId: string };

    const result = await db
      .update(lessonSwimmers)
      .set({ evalSkippedAt: nowUtc() })
      .where(
        and(
          eq(lessonSwimmers.lessonId, lessonId),
          eq(lessonSwimmers.swimmerId, swimmerId),
        ),
      )
      .returning({ lessonId: lessonSwimmers.lessonId });

    if (result.length === 0) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    req.log.info({ lessonId, swimmerId }, "eval skipped");
    res.status(204).end();
  }),
);

// ── POST /coach/lessons/:lessonId/swimmers/:swimmerId/undo-skip-eval ─────────
//
// Clears the skip marker so the row returns to the "Evaluations to
// finish" list. 404 if the (lesson, swimmer) pair isn't on a lesson.
coachEvaluationsToFinishRouter.post(
  "/lessons/:lessonId/swimmers/:swimmerId/undo-skip-eval",
  validate({ params: SkipEvalParamsSchema }),
  asyncHandler(async (req, res) => {
    const { lessonId, swimmerId } = req.params as { lessonId: string; swimmerId: string };

    const result = await db
      .update(lessonSwimmers)
      .set({ evalSkippedAt: null })
      .where(
        and(
          eq(lessonSwimmers.lessonId, lessonId),
          eq(lessonSwimmers.swimmerId, swimmerId),
        ),
      )
      .returning({ lessonId: lessonSwimmers.lessonId });

    if (result.length === 0) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    req.log.info({ lessonId, swimmerId }, "eval skip undone");
    res.status(204).end();
  }),
);
