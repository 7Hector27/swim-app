import { Router } from "express";
import { and, asc, eq, inArray, isNotNull, isNull, min, ne, sql } from "drizzle-orm";
import { db } from "../db/client";
import {
  meetEntries,
  meetSwims,
  meets,
  standardCuts,
  standardSetAgeGroups,
  standardSetLevels,
  standardSets,
  swimmers,
} from "../db/schema";
import { isActiveSwimmer } from "../db/queries";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";
import { formatSwimTime, parseSwimTime } from "../lib/swimTime";
import { z } from "zod";
import type {
  BatchRowError,
  Course,
  CreateMeetBody,
  CreateMeetSwimsBatchBody,
  CutLookup,
  CutLookupKey,
  MeetDetailSwimResponse,
  MeetEntriesResponse,
  MeetEntryResponse,
  MeetResponse,
  MeetResultEventRow,
  MeetResultFocusEvent,
  MeetResultStillToEnter,
  MeetResultSummary,
  MeetResultSwimmerCard,
  MeetResultsResponse,
  MeetSwimmerAgeGroupsResponse,
  MeetWithSwimsResponse,
  PatchMeetBody,
  PbsBeforeMeetResponse,
  PbsBeforeMeetRow,
  PersonalBest,
  ReplaceMeetEntriesBody,
  ResolvedSet,
  SaveSwimmerMeetBody,
  SaveSwimmerMeetErrorResponse,
  SaveSwimmerMeetResponse,
  SaveSwimmerMeetRowError,
  Sex,
  StandardCutRow,
  StandardSetDetail,
  StandardSetLevelDetail,
  StandardSetListResponse,
  StandardSetSummary,
  SwimStroke,
} from "@swim-app/shared";
import {
  CreateMeetBodySchema,
  CreateMeetSwimsBatchBodySchema,
  MAX_SWIM_HUNDREDTHS,
  PatchMeetBodySchema,
  ReplaceMeetEntriesBodySchema,
  SaveSwimmerMeetBodySchema,
  ageGroupForSwimmer,
  cutsForLevelsSet,
  cutsForQualifyingSet,
  focusEventsForSwimmer,
  isValidEvent,
  todayLA,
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
      standardSetId: row.standardSetId,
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

    // Resolve standard set: explicit id if sent; otherwise the active
    // 'usa-swimming' set whose validity window contains startDate.
    let standardSetId = body.standardSetId;
    if (standardSetId === undefined) {
      const defaults = await db
        .select({ id: standardSets.id })
        .from(standardSets)
        .where(
          and(
            eq(standardSets.key, "usa-swimming"),
            sql`${body.startDate} between ${standardSets.validFrom} and ${standardSets.validTo}`,
          ),
        )
        .limit(1);
      if (!defaults[0]) {
        res.status(422).json({ error: "no_default_standard_set" });
        return;
      }
      standardSetId = defaults[0].id;
    }

    // Dedupe + validate entry swimmerIds inside the same transaction as the
    // meet row so a bad swimmer fails the whole create — no half-built meet
    // with a missing roster.
    const entrySwimmerIds = Array.from(new Set(body.entries ?? []));

    const created = await db.transaction(async (tx) => {
      if (entrySwimmerIds.length > 0) {
        const validSwimmers = await tx
          .select({ id: swimmers.id })
          .from(swimmers)
          .where(and(inArray(swimmers.id, entrySwimmerIds), isActiveSwimmer));
        if (validSwimmers.length !== entrySwimmerIds.length) {
          throw new Error("invalid_swimmer");
        }
      }

      const inserted = await tx
        .insert(meets)
        .values({
          name: body.name,
          startDate: body.startDate,
          endDate,
          course: body.course,
          standardSetId: standardSetId!,
          createdBy: req.profile.id,
        })
        .returning();
      const meetRow = inserted[0]!;

      if (entrySwimmerIds.length > 0) {
        await tx.insert(meetEntries).values(
          entrySwimmerIds.map((swimmerId) => ({
            meetId: meetRow.id,
            swimmerId,
            createdBy: req.profile.id,
          })),
        );
      }
      return meetRow;
    }).catch((err: unknown) => {
      if (err instanceof Error && err.message === "invalid_swimmer") return null;
      throw err;
    });

    if (!created) {
      res.status(422).json({ error: "invalid_swimmer" });
      return;
    }

    const responseBody: MeetResponse = {
      id: created.id,
      name: created.name,
      startDate: created.startDate,
      endDate: created.endDate,
      course: created.course,
      standardSetId: created.standardSetId,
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
      standardSetId: meet.standardSetId,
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
    // the proposed range and that the merged range itself is well-formed.
    if (body.startDate !== undefined || body.endDate !== undefined) {
      const nextStart = body.startDate ?? meet.startDate;
      const nextEnd = body.endDate ?? meet.endDate;
      if (nextEnd < nextStart) {
        res.status(422).json({ error: "end_date_before_start" });
        return;
      }
      const bounds = await db
        .select({
          earliest: sql<string | null>`min(${meetSwims.swumOn})`,
          latest: sql<string | null>`max(${meetSwims.swumOn})`,
        })
        .from(meetSwims)
        .where(eq(meetSwims.meetId, meetId));
      const earliest = bounds[0]?.earliest ?? null;
      const latest = bounds[0]?.latest ?? null;
      if (earliest !== null && earliest < nextStart) {
        res.status(422).json({ error: "meet_date_after_existing_swim" });
        return;
      }
      if (latest !== null && latest > nextEnd) {
        res.status(422).json({ error: "meet_date_before_existing_swim" });
        return;
      }
    }

    // Course can't change once the meet has swims: every meet swim's `course`
    // column is set per-row from the meet at insert, and silently retagging
    // the meet would leave existing SCY/SCM/LCM rows contradicting the
    // header. Blocking the change at the API layer keeps the UI honest.
    if (body.course !== undefined && body.course !== meet.course) {
      const existing = await db
        .select({ id: meetSwims.id })
        .from(meetSwims)
        .where(eq(meetSwims.meetId, meetId))
        .limit(1);
      if (existing.length > 0) {
        res.status(422).json({ error: "course_locked_with_swims" });
        return;
      }
    }

    if (body.standardSetId !== undefined && body.standardSetId !== meet.standardSetId) {
      const setRow = await db
        .select({ id: standardSets.id })
        .from(standardSets)
        .where(eq(standardSets.id, body.standardSetId))
        .limit(1);
      if (!setRow[0]) {
        res.status(422).json({ error: "invalid_standard_set" });
        return;
      }
    }

    const updates: Partial<typeof meets.$inferInsert> = {};
    if (body.name !== undefined) updates.name = body.name;
    if (body.startDate !== undefined) updates.startDate = body.startDate;
    if (body.endDate !== undefined) updates.endDate = body.endDate;
    if (body.course !== undefined) updates.course = body.course;
    if (body.standardSetId !== undefined) updates.standardSetId = body.standardSetId;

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
      standardSetId: row.standardSetId,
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

// ── GET /standards/sets ──────────────────────────────────────────────────────
// Lists standards sets whose validity window contains `onDate` (default:
// today). The new-meet form uses this to populate the "Standard set" picker.
const StandardSetsQuerySchema = z.object({
  onDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

meetsRouter.get(
  "/standards/sets",
  validate({ query: StandardSetsQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as { onDate?: string };
    const onDate = query.onDate ?? todayLA();

    const rows = await db
      .select()
      .from(standardSets)
      .where(sql`${onDate} between ${standardSets.validFrom} and ${standardSets.validTo}`)
      .orderBy(asc(standardSets.name));

    if (rows.length === 0) {
      const response: StandardSetListResponse = { sets: [] };
      res.json(response);
      return;
    }

    const ageGroupRows = await db
      .select({
        id: standardSetAgeGroups.id,
        standardSetId: standardSetAgeGroups.standardSetId,
        key: standardSetAgeGroups.key,
        label: standardSetAgeGroups.label,
        minAge: standardSetAgeGroups.minAge,
        maxAge: standardSetAgeGroups.maxAge,
        displayOrder: standardSetAgeGroups.displayOrder,
      })
      .from(standardSetAgeGroups)
      .where(inArray(standardSetAgeGroups.standardSetId, rows.map((row) => row.id)))
      .orderBy(asc(standardSetAgeGroups.standardSetId), asc(standardSetAgeGroups.displayOrder));

    const ageGroupsBySet = new Map<string, StandardSetSummary["ageGroups"]>();
    for (const row of ageGroupRows) {
      let list = ageGroupsBySet.get(row.standardSetId);
      if (!list) {
        list = [];
        ageGroupsBySet.set(row.standardSetId, list);
      }
      list.push({
        id: row.id,
        key: row.key,
        label: row.label,
        minAge: row.minAge,
        maxAge: row.maxAge,
        displayOrder: row.displayOrder,
      });
    }

    const sets: StandardSetSummary[] = rows.map((row) => ({
      id: row.id,
      key: row.key,
      name: row.name,
      kind: row.kind,
      validFrom: row.validFrom,
      validTo: row.validTo,
      ageGroups: ageGroupsBySet.get(row.id) ?? [],
    }));
    const response: StandardSetListResponse = { sets };
    res.json(response);
  }),
);

// ── GET /meets/:id/entries ───────────────────────────────────────────────────

meetsRouter.get(
  "/meets/:id/entries",
  validate({ params: MeetIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: meetId } = req.params as { id: string };

    const meetRow = await db.select({ id: meets.id }).from(meets).where(eq(meets.id, meetId)).limit(1);
    if (!meetRow[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const rows = await db
      .select({
        id: meetEntries.id,
        meetId: meetEntries.meetId,
        swimmerId: meetEntries.swimmerId,
        createdAt: meetEntries.createdAt,
      })
      .from(meetEntries)
      .innerJoin(swimmers, eq(swimmers.id, meetEntries.swimmerId))
      .where(and(eq(meetEntries.meetId, meetId), isNull(swimmers.archivedAt)))
      .orderBy(asc(meetEntries.createdAt));

    const entries: MeetEntryResponse[] = rows.map((row) => ({
      id: row.id,
      meetId: row.meetId,
      swimmerId: row.swimmerId,
      createdAt: row.createdAt.toISOString(),
    }));
    const response: MeetEntriesResponse = { entries };
    res.json(response);
  }),
);

// ── PUT /meets/:id/entries ───────────────────────────────────────────────────
// Full replacement of the roster. Deletes existing entries for the meet and
// inserts the given swimmerIds (deduped). Empty array clears the list.

meetsRouter.put(
  "/meets/:id/entries",
  validate({ params: MeetIdParamsSchema, body: ReplaceMeetEntriesBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: meetId } = req.params as { id: string };
    const body = req.body as ReplaceMeetEntriesBody;
    const swimmerIds = Array.from(new Set(body.swimmerIds));

    const meetRow = await db.select({ id: meets.id }).from(meets).where(eq(meets.id, meetId)).limit(1);
    if (!meetRow[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const result = await db.transaction(async (tx) => {
      if (swimmerIds.length > 0) {
        const valid = await tx
          .select({ id: swimmers.id })
          .from(swimmers)
          .where(and(inArray(swimmers.id, swimmerIds), isActiveSwimmer));
        if (valid.length !== swimmerIds.length) {
          throw new Error("invalid_swimmer");
        }
      }

      await tx.delete(meetEntries).where(eq(meetEntries.meetId, meetId));
      if (swimmerIds.length === 0) return [];

      return tx
        .insert(meetEntries)
        .values(
          swimmerIds.map((swimmerId) => ({
            meetId,
            swimmerId,
            createdBy: req.profile.id,
          })),
        )
        .returning();
    }).catch((err: unknown) => {
      if (err instanceof Error && err.message === "invalid_swimmer") return null;
      throw err;
    });

    if (result === null) {
      res.status(422).json({ error: "invalid_swimmer" });
      return;
    }

    const entries: MeetEntryResponse[] = result.map((row) => ({
      id: row.id,
      meetId: row.meetId,
      swimmerId: row.swimmerId,
      createdAt: row.createdAt.toISOString(),
    }));
    const response: MeetEntriesResponse = { entries };
    res.json(response);
  }),
);

// ── GET /standards/sets/:id ──────────────────────────────────────────────────
// Returns the full set: levels + age groups + every cut row. The enter-times
// screen loads this once and runs the shared cut logic on the client as the
// coach types.

const StandardSetIdParamsSchema = z.object({ id: z.string().uuid() });

meetsRouter.get(
  "/standards/sets/:id",
  validate({ params: StandardSetIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: setId } = req.params as { id: string };

    const setRows = await db
      .select()
      .from(standardSets)
      .where(eq(standardSets.id, setId))
      .limit(1);
    const setRow = setRows[0];
    if (!setRow) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const [levelRows, ageGroupRows, cutRows] = await Promise.all([
      db
        .select({
          id: standardSetLevels.id,
          name: standardSetLevels.name,
          displayOrder: standardSetLevels.displayOrder,
        })
        .from(standardSetLevels)
        .where(eq(standardSetLevels.standardSetId, setId))
        .orderBy(asc(standardSetLevels.displayOrder)),
      db
        .select({
          id: standardSetAgeGroups.id,
          key: standardSetAgeGroups.key,
          label: standardSetAgeGroups.label,
          minAge: standardSetAgeGroups.minAge,
          maxAge: standardSetAgeGroups.maxAge,
          displayOrder: standardSetAgeGroups.displayOrder,
        })
        .from(standardSetAgeGroups)
        .where(eq(standardSetAgeGroups.standardSetId, setId))
        .orderBy(asc(standardSetAgeGroups.displayOrder)),
      db
        .select({
          id: standardCuts.id,
          levelId: standardCuts.standardLevelId,
          ageGroupId: standardCuts.ageGroupId,
          eventDistance: standardCuts.eventDistance,
          eventStroke: standardCuts.eventStroke,
          course: standardCuts.course,
          sex: standardCuts.sex,
          cutTimeHundredths: standardCuts.cutTimeHundredths,
        })
        .from(standardCuts)
        .where(eq(standardCuts.standardSetId, setId)),
    ]);

    const levels: StandardSetLevelDetail[] = levelRows.map((row) => ({
      id: row.id,
      name: row.name,
      displayOrder: row.displayOrder,
    }));
    const ageGroups = ageGroupRows.map((row) => ({
      id: row.id,
      key: row.key,
      label: row.label,
      minAge: row.minAge,
      maxAge: row.maxAge,
      displayOrder: row.displayOrder,
    }));
    const cuts: StandardCutRow[] = cutRows.map((row) => ({
      id: row.id,
      levelId: row.levelId,
      ageGroupId: row.ageGroupId,
      eventDistance: row.eventDistance,
      eventStroke: row.eventStroke,
      course: row.course,
      sex: row.sex,
      cutTimeHundredths: row.cutTimeHundredths,
    }));
    const response: StandardSetDetail = {
      id: setRow.id,
      key: setRow.key,
      name: setRow.name,
      kind: setRow.kind,
      validFrom: setRow.validFrom,
      validTo: setRow.validTo,
      levels,
      ageGroups,
      cuts,
    };
    res.json(response);
  }),
);

// ── GET /meets/:id/swimmer-age-groups ────────────────────────────────────────
// Per active coach swimmer, the age-group key in the meet's standard set on
// the meet's first day, computed from the real birthDate. The enter-times
// screen uses this instead of approximating from birthMonthYear (which
// flips the wrong way during the birth month itself). `ageGroupKey` is
// null when the swimmer's age on that day sits outside every bracket.

meetsRouter.get(
  "/meets/:id/swimmer-age-groups",
  validate({ params: MeetIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: meetId } = req.params as { id: string };

    const meetRow = await db
      .select({
        id: meets.id,
        startDate: meets.startDate,
        standardSetId: meets.standardSetId,
      })
      .from(meets)
      .where(eq(meets.id, meetId))
      .limit(1);
    const meet = meetRow[0];
    if (!meet) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const ageGroupRows = await db
      .select({
        id: standardSetAgeGroups.id,
        key: standardSetAgeGroups.key,
        label: standardSetAgeGroups.label,
        minAge: standardSetAgeGroups.minAge,
        maxAge: standardSetAgeGroups.maxAge,
      })
      .from(standardSetAgeGroups)
      .where(eq(standardSetAgeGroups.standardSetId, meet.standardSetId));
    const resolvedSet: ResolvedSet = {
      id: meet.standardSetId,
      key: "",
      kind: "levels",
      levels: [],
      ageGroups: ageGroupRows.map((row) => ({
        id: row.id,
        key: row.key,
        label: row.label,
        minAge: row.minAge,
        maxAge: row.maxAge,
      })),
    };

    const swimmerRows = await db
      .select({ id: swimmers.id, birthDate: swimmers.birthDate })
      .from(swimmers)
      .where(isActiveSwimmer);

    const rows = swimmerRows.map((row) => {
      const ageGroup = ageGroupForSwimmer(row.birthDate, meet.startDate, resolvedSet);
      return { swimmerId: row.id, ageGroupKey: ageGroup?.key ?? null };
    });
    const response: MeetSwimmerAgeGroupsResponse = { rows };
    res.json(response);
  }),
);

// ── GET /meets/:id/pbs-before ────────────────────────────────────────────────
// For every entered swimmer, the best non-DQ time per (event, stroke, course)
// across swims BEFORE this meet (meet-day swims at this meet excluded). Used
// by the enter-times screen to render the "PB going in" label and the live
// level / next-cut chips.

meetsRouter.get(
  "/meets/:id/pbs-before",
  validate({ params: MeetIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: meetId } = req.params as { id: string };

    const meetRow = await db
      .select({ id: meets.id })
      .from(meets)
      .where(eq(meets.id, meetId))
      .limit(1);
    if (!meetRow[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    // Swimmer scope: everyone on the meet's entries list, plus anyone who
    // already has a swim at this meet (they were added ad-hoc). Only active
    // swimmers participate.
    const entryRows = await db
      .select({ swimmerId: meetEntries.swimmerId })
      .from(meetEntries)
      .innerJoin(swimmers, eq(swimmers.id, meetEntries.swimmerId))
      .where(and(eq(meetEntries.meetId, meetId), isNull(swimmers.archivedAt)));
    const swimmerWithSwimRows = await db
      .selectDistinct({ swimmerId: meetSwims.swimmerId })
      .from(meetSwims)
      .innerJoin(swimmers, eq(swimmers.id, meetSwims.swimmerId))
      .where(and(eq(meetSwims.meetId, meetId), isNull(swimmers.archivedAt)));
    const swimmerIds = Array.from(
      new Set<string>([
        ...entryRows.map((row) => row.swimmerId),
        ...swimmerWithSwimRows.map((row) => row.swimmerId),
      ]),
    );

    if (swimmerIds.length === 0) {
      const response: PbsBeforeMeetResponse = { rows: [] };
      res.json(response);
      return;
    }

    // Best non-DQ time per (swimmer, event, stroke, course) across swims not
    // at this meet. Keeping the best-swim join (for swim id + time string)
    // means a second fetch over the same shortlist.
    const bestRows = await db
      .select({
        swimmerId: meetSwims.swimmerId,
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: min(meetSwims.timeHundredths).as("time_hundredths"),
      })
      .from(meetSwims)
      .where(
        and(
          inArray(meetSwims.swimmerId, swimmerIds),
          eq(meetSwims.swimType, "meet"),
          eq(meetSwims.isDq, false),
          isNotNull(meetSwims.timeHundredths),
          ne(meetSwims.meetId, meetId),
        ),
      )
      .groupBy(meetSwims.swimmerId, meetSwims.eventDistance, meetSwims.eventStroke, meetSwims.course);

    // Grab one swim id per (swimmer, event, stroke, course, time) so the UI
    // can link the PB back to its source swim if needed.
    const swimIdRows = bestRows.length === 0
      ? []
      : await db
          .select({
            id: meetSwims.id,
            swimmerId: meetSwims.swimmerId,
            eventDistance: meetSwims.eventDistance,
            eventStroke: meetSwims.eventStroke,
            course: meetSwims.course,
            timeHundredths: meetSwims.timeHundredths,
          })
          .from(meetSwims)
          .where(
            and(
              inArray(meetSwims.swimmerId, swimmerIds),
              eq(meetSwims.swimType, "meet"),
              eq(meetSwims.isDq, false),
              isNotNull(meetSwims.timeHundredths),
              ne(meetSwims.meetId, meetId),
            ),
          );

    const swimIdByKey = new Map<string, string>();
    for (const row of swimIdRows) {
      if (row.timeHundredths === null) continue;
      const key = `${row.swimmerId}|${row.eventDistance}|${row.eventStroke}|${row.course}|${row.timeHundredths}`;
      // First match wins; which specific swim id doesn't matter for the UI.
      if (!swimIdByKey.has(key)) swimIdByKey.set(key, row.id);
    }

    const bySwimmer = new Map<string, PersonalBest[]>();
    for (const row of bestRows) {
      if (row.timeHundredths === null) continue;
      const key = `${row.swimmerId}|${row.eventDistance}|${row.eventStroke}|${row.course}|${row.timeHundredths}`;
      const swimId = swimIdByKey.get(key);
      if (!swimId) continue;
      const list = bySwimmer.get(row.swimmerId) ?? [];
      list.push({
        eventDistance: row.eventDistance,
        eventStroke: row.eventStroke,
        course: row.course,
        timeHundredths: row.timeHundredths,
        timeString: formatSwimTime(row.timeHundredths),
        swimId,
      });
      bySwimmer.set(row.swimmerId, list);
    }

    const rows: PbsBeforeMeetRow[] = swimmerIds.map((swimmerId) => ({
      swimmerId,
      personalBests: bySwimmer.get(swimmerId) ?? [],
    }));
    const response: PbsBeforeMeetResponse = { rows };
    res.json(response);
  }),
);

// ── POST /meets/:id/swimmers/:swimmerId/save ─────────────────────────────────
// Atomic save for one swimmer's edits at one meet. Applies deletes, patches,
// and creates inside a single DB transaction so any failure rolls back the
// whole request. The enter-times screen uses this so "Save, next swimmer" is
// never partial — a bad row leaves saved data exactly as it was.

const SaveSwimmerMeetParamsSchema = z.object({
  id: z.string().uuid(),
  swimmerId: z.string().uuid(),
});

meetsRouter.post(
  "/meets/:id/swimmers/:swimmerId/save",
  validate({ params: SaveSwimmerMeetParamsSchema, body: SaveSwimmerMeetBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: meetId, swimmerId } = req.params as { id: string; swimmerId: string };
    const body = req.body as SaveSwimmerMeetBody;

    const meetRow = await db
      .select({
        id: meets.id,
        startDate: meets.startDate,
        endDate: meets.endDate,
        course: meets.course,
      })
      .from(meets)
      .where(eq(meets.id, meetId))
      .limit(1);
    const meet = meetRow[0];
    if (!meet) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const swimmerRow = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);
    if (!swimmerRow[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    // Pre-validate every row BEFORE opening the transaction. A single bad row
    // returns 422 with the whole list; no DB work happens until all rows pass.
    const rowErrors: SaveSwimmerMeetRowError[] = [];

    body.deleteSwimIds.forEach((swimId, index) => {
      if (typeof swimId !== "string" || swimId.length === 0) {
        rowErrors.push({ phase: "delete", index, error: "invalid_swim_id" });
      }
    });

    interface PreparedPatch {
      swimId: string;
      timeHundredths: number | null | undefined;
      isDq: boolean | undefined;
      eventDistance: number | undefined;
      eventStroke: SwimStroke | undefined;
    }
    const preparedPatches: PreparedPatch[] = [];
    body.patches.forEach((patch, index) => {
      let timeHundredths: number | null | undefined = undefined;
      if (patch.timeString !== undefined) {
        const parsed = parseSwimTime(patch.timeString);
        if (parsed === null) {
          rowErrors.push({ phase: "patch", index, error: "invalid_time" });
          return;
        }
        if (parsed <= 0 || parsed > MAX_SWIM_HUNDREDTHS) {
          rowErrors.push({ phase: "patch", index, error: "time_out_of_range" });
          return;
        }
        timeHundredths = parsed;
      }
      // If either side of the event tuple is set, the other side is implied
      // (we fill it in from the existing swim before applying). We only
      // pre-reject here if both sides are set and the combination is bad.
      if (patch.eventDistance !== undefined && patch.eventStroke !== undefined) {
        if (!isValidEvent(patch.eventDistance, patch.eventStroke)) {
          rowErrors.push({ phase: "patch", index, error: "invalid_event" });
          return;
        }
      }
      preparedPatches.push({
        swimId: patch.swimId,
        timeHundredths,
        isDq: patch.isDq,
        eventDistance: patch.eventDistance,
        eventStroke: patch.eventStroke,
      });
    });

    interface PreparedCreate {
      eventDistance: number;
      eventStroke: "free" | "back" | "breast" | "fly" | "im";
      course: "scy" | "scm" | "lcm";
      timeHundredths: number | null;
      isDq: boolean;
    }
    const preparedCreates: PreparedCreate[] = [];
    body.creates.forEach((row, index) => {
      if (!isValidEvent(row.eventDistance, row.eventStroke)) {
        rowErrors.push({ phase: "create", index, error: "invalid_event" });
        return;
      }
      const isDq = row.isDq === true;
      let timeHundredths: number | null = null;
      if (row.timeString !== undefined) {
        const parsed = parseSwimTime(row.timeString);
        if (parsed === null) {
          rowErrors.push({ phase: "create", index, error: "invalid_time" });
          return;
        }
        if (parsed <= 0 || parsed > MAX_SWIM_HUNDREDTHS) {
          rowErrors.push({ phase: "create", index, error: "time_out_of_range" });
          return;
        }
        timeHundredths = parsed;
      }
      if (!isDq && timeHundredths === null) {
        rowErrors.push({ phase: "create", index, error: "time_required_unless_dq" });
        return;
      }
      preparedCreates.push({
        eventDistance: row.eventDistance,
        eventStroke: row.eventStroke,
        course: row.course,
        timeHundredths,
        isDq,
      });
    });

    if (rowErrors.length > 0) {
      const errorResponse: SaveSwimmerMeetErrorResponse = {
        error: "save_validation_failed",
        rowErrors,
      };
      res.status(422).json(errorResponse);
      return;
    }

    // Transactional apply. Any thrown error rolls the whole thing back.
    // DB-level errors (e.g. a delete id that doesn't belong to this swimmer,
    // or a patch id that doesn't match) are caught here and converted into
    // a 422 with a per-row error — nothing is left persisted.
    const result = await db
      .transaction(async (tx) => {
        const txRowErrors: SaveSwimmerMeetRowError[] = [];

        // Ensure the swimmer is on the meet's entries roster. One row per
        // (meet, swimmer) is enforced by a unique index; the insert is a
        // no-op when the row already exists. Doing this inside the save
        // transaction means concurrent saves for different swimmers can't
        // wipe each other the way a full-roster PUT from the client would.
        if (preparedCreates.length > 0) {
          await tx
            .insert(meetEntries)
            .values({ meetId, swimmerId, createdBy: req.profile.id })
            .onConflictDoNothing({ target: [meetEntries.meetId, meetEntries.swimmerId] });
        }

        // Deletes. Each must reference a swim at this meet that belongs to
        // this swimmer — otherwise we return an error and roll back.
        let deleted = 0;
        for (let index = 0; index < body.deleteSwimIds.length; index++) {
          const swimId = body.deleteSwimIds[index]!;
          const rows = await tx
            .delete(meetSwims)
            .where(
              and(
                eq(meetSwims.id, swimId),
                eq(meetSwims.meetId, meetId),
                eq(meetSwims.swimmerId, swimmerId),
              ),
            )
            .returning({ id: meetSwims.id });
          if (rows.length === 0) {
            txRowErrors.push({ phase: "delete", index, error: "swim_not_found" });
          } else {
            deleted += 1;
          }
        }

        // Patches. Each must reference a swim at this meet that belongs to
        // this swimmer. If the new state leaves `is_dq = false` with a null
        // time, the CHECK constraint on the table fires and we convert it
        // into a 422 for the caller.
        let patched = 0;
        for (let index = 0; index < preparedPatches.length; index++) {
          const patch = preparedPatches[index]!;
          const existing = await tx
            .select({
              id: meetSwims.id,
              timeHundredths: meetSwims.timeHundredths,
              isDq: meetSwims.isDq,
              eventDistance: meetSwims.eventDistance,
              eventStroke: meetSwims.eventStroke,
            })
            .from(meetSwims)
            .where(
              and(
                eq(meetSwims.id, patch.swimId),
                eq(meetSwims.meetId, meetId),
                eq(meetSwims.swimmerId, swimmerId),
              ),
            )
            .limit(1);
          const current = existing[0];
          if (!current) {
            txRowErrors.push({ phase: "patch", index, error: "swim_not_found" });
            continue;
          }
          const nextIsDq = patch.isDq ?? current.isDq;
          const nextTime =
            patch.timeHundredths === undefined ? current.timeHundredths : patch.timeHundredths;
          if (!nextIsDq && nextTime === null) {
            txRowErrors.push({ phase: "patch", index, error: "time_required_unless_dq" });
            continue;
          }
          const nextDistance = patch.eventDistance ?? current.eventDistance;
          const nextStroke = patch.eventStroke ?? current.eventStroke;
          if (
            (patch.eventDistance !== undefined || patch.eventStroke !== undefined) &&
            !isValidEvent(nextDistance, nextStroke)
          ) {
            txRowErrors.push({ phase: "patch", index, error: "invalid_event" });
            continue;
          }
          const updates: Partial<typeof meetSwims.$inferInsert> = {};
          if (patch.timeHundredths !== undefined) updates.timeHundredths = patch.timeHundredths;
          if (patch.isDq !== undefined) updates.isDq = patch.isDq;
          if (patch.eventDistance !== undefined) updates.eventDistance = patch.eventDistance;
          if (patch.eventStroke !== undefined) updates.eventStroke = patch.eventStroke;
          const rows = await tx
            .update(meetSwims)
            .set(updates)
            .where(
              and(
                eq(meetSwims.id, patch.swimId),
                eq(meetSwims.meetId, meetId),
                eq(meetSwims.swimmerId, swimmerId),
              ),
            )
            .returning({ id: meetSwims.id });
          if (rows.length === 0) {
            txRowErrors.push({ phase: "patch", index, error: "swim_not_found" });
          } else {
            patched += 1;
          }
        }

        // Creates. One batched insert if any rows survived prepare. Use the
        // meet's start date for swum_on so the created row lands cleanly
        // inside [startDate, endDate].
        let created = 0;
        if (preparedCreates.length > 0) {
          const inserted = await tx
            .insert(meetSwims)
            .values(
              preparedCreates.map((row) => ({
                swimmerId,
                swimType: "meet" as const,
                meetId,
                eventDistance: row.eventDistance,
                eventStroke: row.eventStroke,
                course: row.course,
                timeHundredths: row.timeHundredths,
                isDq: row.isDq,
                swumOn: meet.startDate,
                createdBy: req.profile.id,
              })),
            )
            .returning({ id: meetSwims.id });
          created = inserted.length;
        }

        if (txRowErrors.length > 0) {
          // Throw to roll back. The catch below converts this into a 422.
          const err = new Error("save_validation_failed");
          (err as Error & { rowErrors?: SaveSwimmerMeetRowError[] }).rowErrors = txRowErrors;
          throw err;
        }

        return { kind: "ok" as const, deleted, patched, created };
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.message === "save_validation_failed") {
          const rowErrors =
            (err as Error & { rowErrors?: SaveSwimmerMeetRowError[] }).rowErrors ?? [];
          return { kind: "errors" as const, rowErrors };
        }
        throw err;
      });

    if (result.kind === "errors") {
      const errorResponse: SaveSwimmerMeetErrorResponse = {
        error: "save_validation_failed",
        rowErrors: result.rowErrors,
      };
      res.status(422).json(errorResponse);
      return;
    }

    const responseBody: SaveSwimmerMeetResponse = {
      deleted: result.deleted,
      patched: result.patched,
      created: result.created,
    };
    res.status(200).json(responseBody);
  }),
);

// ── GET /meets/:id/results ───────────────────────────────────────────────────
// One-shot meet-results page payload (mock 6). Server composes every chip
// the UI renders using the shared cut logic so the client only renders.
//
// Pulls: meet row, meet's standard set (levels + age groups + cuts), every
// saved swim at the meet (with swimmer identity), every swimmer's best
// time per (event, stroke, course) across swims NOT at this meet (= "PB
// going in"), and the meet's entries roster. Groups the swims by swimmer,
// computes PB / level / next-cut / focus-event chips, derives the summary
// tiles, and returns the still-to-enter list.
//
// Scales linearly with (swimmers × events) — fine at Jason's scale; a
// future "dashboard across all meets" view would need pagination.

meetsRouter.get(
  "/meets/:id/results",
  validate({ params: MeetIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: meetId } = req.params as { id: string };

    const meetRows = await db.select().from(meets).where(eq(meets.id, meetId)).limit(1);
    const meet = meetRows[0];
    if (!meet) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const setRows = await db
      .select()
      .from(standardSets)
      .where(eq(standardSets.id, meet.standardSetId))
      .limit(1);
    const setRow = setRows[0];
    if (!setRow) {
      res.status(500).json({ error: "meet_set_missing" });
      return;
    }

    // Load the set's levels, age groups, and every cut row in parallel.
    const [levelRows, ageGroupRows, cutRows, swimRows, entryRows] = await Promise.all([
      db
        .select({
          id: standardSetLevels.id,
          name: standardSetLevels.name,
          displayOrder: standardSetLevels.displayOrder,
        })
        .from(standardSetLevels)
        .where(eq(standardSetLevels.standardSetId, setRow.id))
        .orderBy(asc(standardSetLevels.displayOrder)),
      db
        .select({
          id: standardSetAgeGroups.id,
          key: standardSetAgeGroups.key,
          label: standardSetAgeGroups.label,
          minAge: standardSetAgeGroups.minAge,
          maxAge: standardSetAgeGroups.maxAge,
        })
        .from(standardSetAgeGroups)
        .where(eq(standardSetAgeGroups.standardSetId, setRow.id)),
      db
        .select({
          levelId: standardCuts.standardLevelId,
          ageGroupId: standardCuts.ageGroupId,
          eventDistance: standardCuts.eventDistance,
          eventStroke: standardCuts.eventStroke,
          course: standardCuts.course,
          sex: standardCuts.sex,
          cutTimeHundredths: standardCuts.cutTimeHundredths,
        })
        .from(standardCuts)
        .where(eq(standardCuts.standardSetId, setRow.id)),
      db
        .select({
          id: meetSwims.id,
          swimmerId: meetSwims.swimmerId,
          firstName: swimmers.firstName,
          lastName: swimmers.lastName,
          birthDate: swimmers.birthDate,
          sex: swimmers.sex,
          eventDistance: meetSwims.eventDistance,
          eventStroke: meetSwims.eventStroke,
          course: meetSwims.course,
          timeHundredths: meetSwims.timeHundredths,
          isDq: meetSwims.isDq,
        })
        .from(meetSwims)
        .innerJoin(swimmers, eq(swimmers.id, meetSwims.swimmerId))
        .where(and(eq(meetSwims.meetId, meetId), isNull(swimmers.archivedAt)))
        .orderBy(
          asc(swimmers.lastName),
          asc(swimmers.firstName),
          asc(meetSwims.eventDistance),
          asc(meetSwims.eventStroke),
        ),
      db
        .select({
          swimmerId: meetEntries.swimmerId,
          firstName: swimmers.firstName,
          lastName: swimmers.lastName,
          birthDate: swimmers.birthDate,
          sex: swimmers.sex,
        })
        .from(meetEntries)
        .innerJoin(swimmers, eq(swimmers.id, meetEntries.swimmerId))
        .where(and(eq(meetEntries.meetId, meetId), isNull(swimmers.archivedAt))),
    ]);

    // Build the ResolvedSet + CutLookup the shared logic wants.
    const resolvedSet: ResolvedSet = {
      id: setRow.id,
      key: setRow.key,
      kind: setRow.kind,
      levels: levelRows.map((row) => ({
        id: row.id,
        name: row.name,
        displayOrder: row.displayOrder,
      })),
      ageGroups: ageGroupRows.map((row) => ({
        id: row.id,
        key: row.key,
        label: row.label,
        minAge: row.minAge,
        maxAge: row.maxAge,
      })),
    };
    const cutMap = new Map<string, number>();
    const makeCutKey = (key: CutLookupKey): string =>
      `${key.ageGroupId}|${key.eventDistance}|${key.eventStroke}|${key.course}|${key.sex}|${key.levelId}`;
    for (const cut of cutRows) {
      cutMap.set(
        makeCutKey({
          ageGroupId: cut.ageGroupId,
          eventDistance: cut.eventDistance,
          eventStroke: cut.eventStroke,
          course: cut.course,
          sex: cut.sex,
          levelId: cut.levelId,
        }),
        cut.cutTimeHundredths,
      );
    }
    const cutLookup: CutLookup = { get: (key) => cutMap.get(makeCutKey(key)) };
    const cutsBySet = new Map<string, CutLookup>([[resolvedSet.id, cutLookup]]);

    // Which (ageGroupId, event, course, sex) tuples have at least one cut
    // defined? Drives the "No X cut for 5-6" note on rows where the set
    // doesn't even publish a cut for that combination — different from the
    // "below B" case where a cut exists and just wasn't made yet.
    const hasCutByEvent = new Set<string>();
    const makeEventKey = (
      ageGroupId: string,
      distance: number,
      stroke: SwimStroke,
      course: Course,
      sex: Sex,
    ): string => `${ageGroupId}|${distance}|${stroke}|${course}|${sex}`;
    for (const cut of cutRows) {
      hasCutByEvent.add(
        makeEventKey(cut.ageGroupId, cut.eventDistance, cut.eventStroke, cut.course, cut.sex),
      );
    }

    // Scope of swimmers we need PB-before for: everyone entered + anyone
    // who already has a swim here.
    const swimmerIds = Array.from(
      new Set<string>([
        ...entryRows.map((row) => row.swimmerId),
        ...swimRows.map((row) => row.swimmerId),
      ]),
    );

    // PB-before-meet per (swimmer, event, stroke, course). Same shape as
    // /pbs-before but inlined so we keep one DB round-trip.
    const pbByKey = new Map<string, { timeHundredths: number }>();
    if (swimmerIds.length > 0) {
      const bestRows = await db
        .select({
          swimmerId: meetSwims.swimmerId,
          eventDistance: meetSwims.eventDistance,
          eventStroke: meetSwims.eventStroke,
          course: meetSwims.course,
          timeHundredths: min(meetSwims.timeHundredths).as("time_hundredths"),
        })
        .from(meetSwims)
        .where(
          and(
            inArray(meetSwims.swimmerId, swimmerIds),
            eq(meetSwims.swimType, "meet"),
            eq(meetSwims.isDq, false),
            isNotNull(meetSwims.timeHundredths),
            ne(meetSwims.meetId, meetId),
          ),
        )
        .groupBy(meetSwims.swimmerId, meetSwims.eventDistance, meetSwims.eventStroke, meetSwims.course);
      for (const row of bestRows) {
        if (row.timeHundredths === null) continue;
        pbByKey.set(
          `${row.swimmerId}|${row.eventDistance}|${row.eventStroke}|${row.course}`,
          { timeHundredths: row.timeHundredths },
        );
      }
    }

    // Group swims by swimmer so we can render one card per swimmer.
    // `birthDate` lives here only so the age-group lookup can run against
    // the meet's first day. It must never be serialized into the response:
    // the card loop below destructures the fields it needs by name, not by
    // spread, so a future refactor that `...bag`s into `cards.push()` would
    // widen the response surface.
    interface SwimmerBag {
      swimmerId: string;
      firstName: string;
      lastName: string;
      birthDate: string;
      sex: Sex;
      swims: typeof swimRows;
    }
    const bySwimmer = new Map<string, SwimmerBag>();
    for (const swim of swimRows) {
      let bag = bySwimmer.get(swim.swimmerId);
      if (!bag) {
        bag = {
          swimmerId: swim.swimmerId,
          firstName: swim.firstName,
          lastName: swim.lastName,
          birthDate: swim.birthDate,
          sex: swim.sex,
          swims: [],
        };
        bySwimmer.set(swim.swimmerId, bag);
      }
      bag.swims.push(swim);
    }

    // Build the per-swimmer cards.
    const cards: MeetResultSwimmerCard[] = [];
    let pbCount = 0;
    let newCutCount = 0;
    let swimmersMovedUp = 0;

    for (const bag of bySwimmer.values()) {
      // Pull birthDate out explicitly and keep it local to this loop.
      // Everything placed on the card below must come from an explicit
      // field above, not from a `...bag` spread, so birthDate can't leak.
      const { swimmerId, firstName, lastName, sex, birthDate, swims } = bag;
      const ageGroup = ageGroupForSwimmer(birthDate, meet.startDate, resolvedSet);
      const ageGroupLabel =
        ageGroup !== null
          ? `${sex === "female" ? "Girls" : "Boys"} ${ageGroup.label}`
          : null;

      let hasPbAtThisMeet = false;
      let hasNewCutAtThisMeet = false;
      let highestPrevOrder = 0;
      let highestCurrentOrder = 0;

      const events: MeetResultEventRow[] = swims.map((swim) => {
        const pbBefore = pbByKey.get(
          `${swimmerId}|${swim.eventDistance}|${swim.eventStroke}|${swim.course}`,
        );
        const pbBeforeTimeHundredths = pbBefore?.timeHundredths ?? null;
        const pbBeforeTimeString =
          pbBeforeTimeHundredths !== null ? formatSwimTime(pbBeforeTimeHundredths) : null;

        const isPbAtThisMeet =
          !swim.isDq &&
          swim.timeHundredths !== null &&
          (pbBeforeTimeHundredths === null || swim.timeHundredths < pbBeforeTimeHundredths);
        if (isPbAtThisMeet) pbCount += 1;

        // Timestring: server-built so DQ rows always say "DQ" / "DQ · 34.12".
        const timeString = swimTimeDisplay(swim.timeHundredths, swim.isDq);

        // Chip defaults. Overlaid per set kind below.
        let reachedLevelName: string | null = null;
        let isNewLevelAtThisMeet = false;
        let nextLevelName: string | null = null;
        let nextLevelSecondsAway: number | null = null;
        let qualifiedLevelName: string | null = null;
        let isNewlyQualifiedAtThisMeet = false;
        let secondsAwayToQualify: number | null = null;

        if (ageGroup !== null && !swim.isDq && swim.timeHundredths !== null) {
          const common = {
            ageGroup,
            eventDistance: swim.eventDistance,
            eventStroke: swim.eventStroke,
            course: swim.course,
            sex,
            set: resolvedSet,
            cuts: cutLookup,
          };
          if (resolvedSet.kind === "levels") {
            const now = cutsForLevelsSet({ ...common, pbHundredths: swim.timeHundredths });
            const prev =
              pbBeforeTimeHundredths !== null
                ? cutsForLevelsSet({ ...common, pbHundredths: pbBeforeTimeHundredths })
                : null;
            reachedLevelName = now.reached?.name ?? null;
            const prevOrder = prev?.reached?.displayOrder ?? 0;
            const nowOrder = now.reached?.displayOrder ?? 0;
            if (nowOrder > prevOrder) {
              isNewLevelAtThisMeet = true;
              newCutCount += 1;
            }
            if (now.next !== null) {
              nextLevelName = now.next.level.name;
              nextLevelSecondsAway = now.next.secondsAway;
            }
            if (nowOrder > highestCurrentOrder) highestCurrentOrder = nowOrder;
            if (prevOrder > highestPrevOrder) highestPrevOrder = prevOrder;
          } else {
            const now = cutsForQualifyingSet({ ...common, pbHundredths: swim.timeHundredths });
            const prev =
              pbBeforeTimeHundredths !== null
                ? cutsForQualifyingSet({ ...common, pbHundredths: pbBeforeTimeHundredths })
                : null;
            if (now.qualified && now.cut !== null) {
              qualifiedLevelName = now.cut.level.name;
              if (!(prev?.qualified ?? false)) {
                isNewlyQualifiedAtThisMeet = true;
                newCutCount += 1;
              }
            } else if (now.cut !== null && now.secondsAway !== null) {
              secondsAwayToQualify = now.secondsAway;
            }
          }
        }

        if (isPbAtThisMeet) hasPbAtThisMeet = true;
        if (isNewLevelAtThisMeet || isNewlyQualifiedAtThisMeet) hasNewCutAtThisMeet = true;

        const hasCutForEvent =
          ageGroup !== null &&
          hasCutByEvent.has(
            makeEventKey(ageGroup.id, swim.eventDistance, swim.eventStroke, swim.course, sex),
          );

        return {
          swimId: swim.id,
          eventDistance: swim.eventDistance,
          eventStroke: swim.eventStroke,
          course: swim.course,
          timeHundredths: swim.timeHundredths,
          timeString,
          isDq: swim.isDq,
          pbBeforeTimeHundredths,
          pbBeforeTimeString,
          isPbAtThisMeet,
          hasCutForEvent,
          reachedLevelName,
          isNewLevelAtThisMeet,
          nextLevelName,
          nextLevelSecondsAway,
          qualifiedLevelName,
          isNewlyQualifiedAtThisMeet,
          secondsAwayToQualify,
        };
      });

      if (resolvedSet.kind === "levels" && highestCurrentOrder > highestPrevOrder) {
        swimmersMovedUp += 1;
      }

      // Focus events: 2-3 nearest next-cuts by percent for this swimmer's
      // best-known PBs across every event they've swum (meet + before).
      // The best-known PB for an event = min(PB going in, this meet's non-DQ
      // best). We feed those into the shared helper and take the top 3.
      const bestByEvent = new Map<string, { eventDistance: number; eventStroke: SwimStroke; course: Course; pbHundredths: number }>();
      for (const [key, value] of pbByKey.entries()) {
        if (!key.startsWith(`${swimmerId}|`)) continue;
        const parts = key.split("|");
        const eventDistance = Number(parts[1]);
        const eventStroke = parts[2] as SwimStroke;
        const course = parts[3] as Course;
        bestByEvent.set(`${eventDistance}|${eventStroke}|${course}`, {
          eventDistance,
          eventStroke,
          course,
          pbHundredths: value.timeHundredths,
        });
      }
      for (const swim of swims) {
        if (swim.isDq || swim.timeHundredths === null) continue;
        const key = `${swim.eventDistance}|${swim.eventStroke}|${swim.course}`;
        const existing = bestByEvent.get(key);
        if (!existing || swim.timeHundredths < existing.pbHundredths) {
          bestByEvent.set(key, {
            eventDistance: swim.eventDistance,
            eventStroke: swim.eventStroke,
            course: swim.course,
            pbHundredths: swim.timeHundredths,
          });
        }
      }
      const focus = focusEventsForSwimmer({
        pbsByEvent: Array.from(bestByEvent.values()),
        swimmer: { sex, birthDate },
        meetStartDate: meet.startDate,
        sets: [resolvedSet],
        cutsBySet,
        n: 3,
      });
      const focusEvents: MeetResultFocusEvent[] = focus.map((entry) => {
        // The shared helper encodes "N.NN s to <level>" in its label; strip
        // back to the level name so the client can re-render in its own
        // style.
        const levelName = entry.label.replace(/^.*to /, "");
        return {
          eventDistance: entry.eventDistance,
          eventStroke: entry.eventStroke,
          course: entry.course,
          levelName,
          secondsAway: entry.secondsAway,
          percentAway: entry.percentAway,
        };
      });

      // Explicit field list. Do not switch to `...bag`: birthDate belongs
      // to the in-memory SwimmerBag and must not reach the response.
      cards.push({
        swimmerId,
        firstName,
        lastName,
        ageGroupLabel,
        events,
        focusEvents,
        hasPbAtThisMeet,
        hasNewCutAtThisMeet,
      });
    }

    // Sort cards alphabetically by last name, then first.
    cards.sort((a, b) => {
      const last = a.lastName.localeCompare(b.lastName);
      if (last !== 0) return last;
      return a.firstName.localeCompare(b.firstName);
    });

    // Still-to-enter: entered swimmers with no saved swim at this meet.
    const swimmersWithResults = cards.length;
    const stillToEnter: MeetResultStillToEnter[] = [];
    for (const entry of entryRows) {
      if (!bySwimmer.has(entry.swimmerId)) {
        stillToEnter.push({
          swimmerId: entry.swimmerId,
          firstName: entry.firstName,
          lastName: entry.lastName,
        });
      }
    }
    stillToEnter.sort((a, b) => {
      const last = a.lastName.localeCompare(b.lastName);
      if (last !== 0) return last;
      return a.firstName.localeCompare(b.firstName);
    });

    const summary: MeetResultSummary = {
      pbCount,
      newCutCount,
      swimmersMovedUp,
      swimmersStillToEnter: stillToEnter.length,
      swimmersWithResults,
    };

    const response: MeetResultsResponse = {
      meet: {
        id: meet.id,
        name: meet.name,
        startDate: meet.startDate,
        endDate: meet.endDate,
        course: meet.course,
        standardSetId: setRow.id,
        standardSetName: setRow.name,
        standardSetKind: setRow.kind,
        canChangeCourse: swimRows.length === 0,
        hasSwims: swimRows.length > 0,
      },
      summary,
      swimmers: cards,
      stillToEnter,
    };
    res.json(response);
  }),
);

