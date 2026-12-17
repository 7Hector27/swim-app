import { Router } from "express";
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "../db/client";
import { meetSwims, meets, swimmers } from "../db/schema";
import { isActiveSwimmer } from "../db/queries";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";
import { formatSwimTime, parseSwimTime } from "../lib/swimTime";
import { z } from "zod";
import type {
  BatchRowError,
  CreateMeetBody,
  CreateMeetSwimsBatchBody,
  MeetDetailSwimResponse,
  MeetResponse,
  MeetWithSwimsResponse,
  PatchMeetBody,
} from "@swim-app/shared";
import {
  CreateMeetBodySchema,
  CreateMeetSwimsBatchBodySchema,
  MAX_SWIM_HUNDREDTHS,
  PatchMeetBodySchema,
  isValidEvent,
} from "@swim-app/shared";

export const meetsRouter = Router();

const MeetIdParamsSchema = z.object({ id: z.string().uuid() });

// "DQ" for a disqualified swim with no measured time; formatted time otherwise.
function swimTimeDisplay(timeHundredths: number | null, isDq: boolean): string {
  if (timeHundredths === null) return "DQ";
  if (isDq) return `DQ · ${formatSwimTime(timeHundredths)}`;
  return formatSwimTime(timeHundredths);
}

// ── GET /meets ────────────────────────────────────────────────────────────────

meetsRouter.get(
  "/meets",
  validate({}),
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select()
      .from(meets)
      .orderBy(asc(meets.startDate));

    if (rows.length === 0) {
      res.json([]);
      return;
    }

    const countRows = await db
      .select({
        meetId: meetSwims.meetId,
        count: sql<number>`count(*)`.mapWith(Number),
      })
      .from(meetSwims)
      .innerJoin(swimmers, eq(swimmers.id, meetSwims.swimmerId))
      .where(and(inArray(meetSwims.meetId, rows.map((row) => row.id)), isNull(swimmers.archivedAt)))
      .groupBy(meetSwims.meetId);

    const countByMeet = new Map(countRows.map((countRow) => [countRow.meetId, countRow.count]));

    const body: MeetResponse[] = rows.map((row) => ({
      id: row.id,
      name: row.name,
      startDate: row.startDate,
      endDate: row.endDate,
      course: row.course,
      swimCount: countByMeet.get(row.id) ?? 0,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));

    res.json(body);
  }),
);

// ── POST /meets ───────────────────────────────────────────────────────────────

meetsRouter.post(
  "/meets",
  validate({ body: CreateMeetBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as CreateMeetBody;

    const endDate = body.endDate ?? body.startDate;

    const rows = await db
      .insert(meets)
      .values({
        name: body.name,
        startDate: body.startDate,
        endDate,
        course: body.course,
        createdBy: req.profile.id,
      })
      .returning();

    const created = rows[0]!;

    const responseBody: MeetResponse = {
      id: created.id,
      name: created.name,
      startDate: created.startDate,
      endDate: created.endDate,
      course: created.course,
      swimCount: 0,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };

    res.status(201).json(responseBody);
  }),
);

// ── GET /meets/:id ────────────────────────────────────────────────────────────

meetsRouter.get(
  "/meets/:id",
  validate({ params: MeetIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: meetId } = req.params as { id: string };

    const meetRows = await db
      .select()
      .from(meets)
      .where(eq(meets.id, meetId))
      .limit(1);

    const meet = meetRows[0];
    if (!meet) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const swimRows = await db
      .select({
        id: meetSwims.id,
        swimmerId: meetSwims.swimmerId,
        swimmerFirstName: swimmers.firstName,
        swimmerLastName: swimmers.lastName,
        swimType: meetSwims.swimType,
        meetId: meetSwims.meetId,
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        swumOn: meetSwims.swumOn,
        timeHundredths: meetSwims.timeHundredths,
        isDq: meetSwims.isDq,
        createdAt: meetSwims.createdAt,
      })
      .from(meetSwims)
      .innerJoin(swimmers, eq(swimmers.id, meetSwims.swimmerId))
      .where(and(eq(meetSwims.meetId, meetId), isNull(swimmers.archivedAt)))
      .orderBy(asc(meetSwims.eventDistance), asc(meetSwims.eventStroke), asc(meetSwims.timeHundredths));

    const responseBody: MeetWithSwimsResponse = {
      id: meet.id,
      name: meet.name,
      startDate: meet.startDate,
      endDate: meet.endDate,
      course: meet.course,
      createdAt: meet.createdAt.toISOString(),
      updatedAt: meet.updatedAt.toISOString(),
      swims: swimRows.map((swim): MeetDetailSwimResponse => ({
        id: swim.id,
        swimmerId: swim.swimmerId,
        swimmerFirstName: swim.swimmerFirstName,
        swimmerLastName: swim.swimmerLastName,
        swimType: swim.swimType,
        meetId: swim.meetId,
        meetName: meet.name,
        meetStartDate: meet.startDate,
        eventDistance: swim.eventDistance,
        eventStroke: swim.eventStroke,
        course: swim.course,
        timeHundredths: swim.timeHundredths,
        timeString: swimTimeDisplay(swim.timeHundredths, swim.isDq),
        isDq: swim.isDq,
        swumOn: swim.swumOn,
        createdAt: swim.createdAt.toISOString(),
      })),
    };

    res.json(responseBody);
  }),
);

// ── PATCH /meets/:id ──────────────────────────────────────────────────────────
// Edit the meet's header (name, dates, course). If `startDate` moves later
// than any already-recorded swim's `swumOn`, the update is rejected so
// existing rows stay within [startDate, endDate]. Full range-check lands in a
// later commit; this keeps the pre-rename behavior.

meetsRouter.patch(
  "/meets/:id",
  validate({ params: MeetIdParamsSchema, body: PatchMeetBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: meetId } = req.params as { id: string };
    const body = req.body as PatchMeetBody;

    const current = await db.select().from(meets).where(eq(meets.id, meetId)).limit(1);
    const meet = current[0];
    if (!meet) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    // If start_date or end_date change, ensure no existing swum_on falls outside
    // the proposed range. Compare both the earliest and the latest swum_on.
    if (body.startDate !== undefined || body.endDate !== undefined) {
      const bounds = await db
        .select({
          earliest: sql<string | null>`min(${meetSwims.swumOn})`,
          latest: sql<string | null>`max(${meetSwims.swumOn})`,
        })
        .from(meetSwims)
        .where(eq(meetSwims.meetId, meetId));
      const earliest = bounds[0]?.earliest ?? null;
      const latest = bounds[0]?.latest ?? null;
      const nextStart = body.startDate ?? meet.startDate;
      const nextEnd = body.endDate ?? meet.endDate;
      if (earliest !== null && earliest < nextStart) {
        res.status(422).json({ error: "meet_date_after_existing_swim" });
        return;
      }
      if (latest !== null && latest > nextEnd) {
        res.status(422).json({ error: "meet_date_before_existing_swim" });
        return;
      }
    }

    const updates: Partial<typeof meets.$inferInsert> = {};
    if (body.name !== undefined) updates.name = body.name;
    if (body.startDate !== undefined) updates.startDate = body.startDate;
    if (body.endDate !== undefined) updates.endDate = body.endDate;
    if (body.course !== undefined) updates.course = body.course;

    const updated = await db
      .update(meets)
      .set(updates)
      .where(eq(meets.id, meetId))
      .returning();

    const row = updated[0]!;

    const countRows = await db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(meetSwims)
      .innerJoin(swimmers, eq(swimmers.id, meetSwims.swimmerId))
      .where(and(eq(meetSwims.meetId, meetId), isNull(swimmers.archivedAt)));

    const response: MeetResponse = {
      id: row.id,
      name: row.name,
      startDate: row.startDate,
      endDate: row.endDate,
      course: row.course,
      swimCount: countRows[0]?.count ?? 0,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
    res.json(response);
  }),
);

// ── POST /meets/:id/swims (batch) ─────────────────────────────────────────────
// Validate every row, then insert the whole batch in one transaction.
// If any row fails, nothing is persisted and the response body lists the
// failing indexes with their reason.

meetsRouter.post(
  "/meets/:id/swims",
  validate({ params: MeetIdParamsSchema, body: CreateMeetSwimsBatchBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: meetId } = req.params as { id: string };
    const body = req.body as CreateMeetSwimsBatchBody;

    const meetRows = await db
      .select({
        id: meets.id,
        startDate: meets.startDate,
        endDate: meets.endDate,
        name: meets.name,
      })
      .from(meets)
      .where(eq(meets.id, meetId))
      .limit(1);
    const meet = meetRows[0];
    if (!meet) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const swimmerIds = Array.from(new Set(body.rows.map((row) => row.swimmerId)));
    const activeSwimmers = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, inArray(swimmers.id, swimmerIds)));
    const activeSet = new Set(activeSwimmers.map((row) => row.id));

    // Existing (swimmer, event, course, time) quads for this meet — used for
    // duplicate detection against already-saved swims. DQ rows have a null
    // time and are deliberately excluded from duplicate matching.
    const existingSwims = await db
      .select({
        swimmerId: meetSwims.swimmerId,
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: meetSwims.timeHundredths,
      })
      .from(meetSwims)
      .where(and(eq(meetSwims.meetId, meetId), isNotNull(meetSwims.timeHundredths)));

    const seenKey = (row: {
      swimmerId: string;
      eventDistance: number;
      eventStroke: string;
      course: string;
      timeHundredths: number;
    }): string => `${row.swimmerId}|${row.eventDistance}|${row.eventStroke}|${row.course}|${row.timeHundredths}`;
    const existingKeys = new Set(
      existingSwims.map((row) =>
        seenKey({ ...row, timeHundredths: row.timeHundredths as number }),
      ),
    );
    const batchKeys = new Set<string>();

    const rowErrors: BatchRowError[] = [];
    const prepared: Array<{
      swimmerId: string;
      eventDistance: number;
      eventStroke: "free" | "back" | "breast" | "fly" | "im";
      course: "scy" | "scm" | "lcm";
      timeHundredths: number | null;
      isDq: boolean;
      swumOn: string;
    }> = [];

    body.rows.forEach((row, index) => {
      if (!activeSet.has(row.swimmerId)) {
        rowErrors.push({ index, error: "swimmer_inactive_or_missing" });
        return;
      }
      if (!isValidEvent(row.eventDistance, row.eventStroke)) {
        rowErrors.push({ index, error: "invalid_event" });
        return;
      }
      const isDq = row.isDq === true;
      let timeHundredths: number | null = null;
      if (row.timeString !== undefined) {
        const parsed = parseSwimTime(row.timeString);
        if (parsed === null) {
          rowErrors.push({ index, error: "invalid_time" });
          return;
        }
        if (parsed <= 0 || parsed > MAX_SWIM_HUNDREDTHS) {
          rowErrors.push({ index, error: "time_out_of_range" });
          return;
        }
        timeHundredths = parsed;
      }
      if (!isDq && timeHundredths === null) {
        rowErrors.push({ index, error: "time_required_unless_dq" });
        return;
      }
      if (row.swumOn < meet.startDate || row.swumOn > meet.endDate) {
        rowErrors.push({ index, error: "swum_on_out_of_range" });
        return;
      }
      // Duplicate detection only applies to non-null times. Two DQs for the
      // same event are allowed (unlikely, but not an error).
      if (timeHundredths !== null) {
        const key = seenKey({
          swimmerId: row.swimmerId,
          eventDistance: row.eventDistance,
          eventStroke: row.eventStroke,
          course: row.course,
          timeHundredths,
        });
        if (existingKeys.has(key) || batchKeys.has(key)) {
          rowErrors.push({ index, error: "duplicate_swim" });
          return;
        }
        batchKeys.add(key);
      }
      prepared.push({
        swimmerId: row.swimmerId,
        eventDistance: row.eventDistance,
        eventStroke: row.eventStroke,
        course: row.course,
        timeHundredths,
        isDq,
        swumOn: row.swumOn,
      });
    });

    if (rowErrors.length > 0) {
      res.status(422).json({ error: "batch_validation_failed", rowErrors });
      return;
    }

    await db.transaction(async (tx) => {
      if (prepared.length === 0) return;
      await tx.insert(meetSwims).values(
        prepared.map((row) => ({
          swimmerId: row.swimmerId,
          swimType: "meet" as const,
          meetId,
          eventDistance: row.eventDistance,
          eventStroke: row.eventStroke,
          course: row.course,
          timeHundredths: row.timeHundredths,
          isDq: row.isDq,
          swumOn: row.swumOn,
          createdBy: req.profile.id,
        })),
      );
    });

    res.status(201).json({ inserted: prepared.length });
  }),
);

// ── DELETE /meets/:id ─────────────────────────────────────────────────────────
// Cascade-deletes all swims for the meet, then the meet itself.

meetsRouter.delete(
  "/meets/:id",
  validate({ params: MeetIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: meetId } = req.params as { id: string };

    const result = await db.transaction(async (tx) => {
      const deletedSwims = await tx
        .delete(meetSwims)
        .where(eq(meetSwims.meetId, meetId))
        .returning({ id: meetSwims.id });

      const deleted = await tx
        .delete(meets)
        .where(eq(meets.id, meetId))
        .returning({ id: meets.id });

      return { deletedSwims, deleted };
    });

    if (result.deleted.length === 0) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    res.status(200).json({ ok: true, deletedSwims: result.deletedSwims.length });
  }),
);
