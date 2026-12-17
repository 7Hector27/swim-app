import { Router } from "express";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { IdParams } from "@swim-app/shared";
import { db } from "../db/client";
import {
  clubs,
  coachNotes,
  evaluationSessions,
  householdMembers,
  households,
  leagueRegistrations,
  lessonLocations,
  lessons,
  lessonSwimmers,
  meetSwims,
  meets,
  profiles,
  skillRatings,
  swimmers,
  swimmerClubs,
} from "../db/schema";
import { nowUtc } from "../lib/clock";
import {
  activeRegsWhere,
  fetchLastLessonsForSwimmers,
  loadCoachSwimmerList,
  mapClub,
  swimmerColumns,
} from "../lib/coachSwimmerList";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";
import { isActiveSwimmer } from "../db/queries";
import { z } from "zod";
import {
  IdParamsSchema,
  CoachVisibilityBodySchema,
  CreateCoachNoteBodySchema,
  UpdateCoachNoteBodySchema,
  CreateMeetSwimBodySchema,
  PatchMeetSwimBodySchema,
  PatchCoachSwimmerBodySchema,
  MAX_SWIM_HUNDREDTHS,
  calculateAge,
  todayLA,
  type CoachSwimmerDetail,
  type CoachVisibilityBody,
  type CreateCoachNoteBody,
  type UpdateCoachNoteBody,
  type TimelineItem,
  type CreateMeetSwimBody,
  type PatchMeetSwimBody,
  type MeetSwimResponse,
  type PersonalBest,
  type MeetSwimsResponse,
  type PatchCoachSwimmerBody,
} from "@swim-app/shared";
import { isValidEvent } from "@swim-app/shared";
import { parseSwimTime, formatSwimTime } from "../lib/swimTime";

const NoteIdParamsSchema = z.object({ id: z.string().uuid(), noteId: z.string().uuid() });
type NoteIdParams = z.infer<typeof NoteIdParamsSchema>;

const SwimIdParamsSchema = z.object({ id: z.string().uuid(), swimId: z.string().uuid() });
type SwimIdParams = z.infer<typeof SwimIdParamsSchema>;

export const coachSwimmersRouter = Router();

function toISO(date: Date): string {
  return date.toISOString();
}

// ── Routes ────────────────────────────────────────────────────────────────────

coachSwimmersRouter.get(
  "/",
  validate({}),
  asyncHandler(async (_req, res) => {
    const result = await loadCoachSwimmerList();
    res.json(result);
  }),
);

// GET /coach/swimmer-bests — bulk personal bests for every active swimmer,
// shaped for the meet-detail entry form. Practice swims are excluded.
coachSwimmersRouter.get(
  "/bests/all",
  validate({}),
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select({
        swimmerId: meetSwims.swimmerId,
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: sql<number>`min(${meetSwims.timeHundredths})`.mapWith(Number),
        // The swimId of the fastest swim is picked separately below.
      })
      .from(meetSwims)
      .innerJoin(swimmers, eq(swimmers.id, meetSwims.swimmerId))
      .where(and(isActiveSwimmer, eq(meetSwims.swimType, "meet")))
      .groupBy(meetSwims.swimmerId, meetSwims.eventDistance, meetSwims.eventStroke, meetSwims.course);

    // Resolve swimId for each (swimmer, event, course, bestTime). One extra
    // query; deliberate keep-it-simple — the meet-detail page refetches on
    // revalidate so a small extra read is fine.
    const idRows = rows.length === 0 ? [] : await db
      .select({
        id: meetSwims.id,
        swimmerId: meetSwims.swimmerId,
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: meetSwims.timeHundredths,
      })
      .from(meetSwims)
      .where(eq(meetSwims.swimType, "meet"));

    const idByKey = new Map<string, string>();
    for (const row of idRows) {
      const key = `${row.swimmerId}|${row.eventDistance}|${row.eventStroke}|${row.course}|${row.timeHundredths}`;
      if (!idByKey.has(key)) idByKey.set(key, row.id);
    }

    const byId = new Map<string, Array<{
      eventDistance: number;
      eventStroke: "free" | "back" | "breast" | "fly" | "im";
      course: "scy" | "scm" | "lcm";
      timeHundredths: number;
      timeString: string;
      swimId: string;
    }>>();

    for (const row of rows) {
      const key = `${row.swimmerId}|${row.eventDistance}|${row.eventStroke}|${row.course}|${row.timeHundredths}`;
      const swimId = idByKey.get(key);
      if (!swimId) continue;
      const bucket = byId.get(row.swimmerId) ?? [];
      bucket.push({
        eventDistance: row.eventDistance,
        eventStroke: row.eventStroke,
        course: row.course,
        timeHundredths: row.timeHundredths,
        timeString: formatSwimTime(row.timeHundredths),
        swimId,
      });
      byId.set(row.swimmerId, bucket);
    }

    const response = {
      rows: Array.from(byId.entries()).map(([swimmerId, personalBests]) => ({
        swimmerId,
        personalBests,
      })),
    };
    res.json(response);
  }),
);

coachSwimmersRouter.get(
  "/:id",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;

    const swimmerRows = await db
      .select(swimmerColumns)
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    const swimmer = swimmerRows[0];
    if (!swimmer) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const now = nowUtc();

    // ADR 038: unlinked swimmers have no household, so the household-scoped
    // lookups (members, home pool, household name) skip entirely and return
    // empty results. The detail payload surfaces null householdId /
    // householdName and an empty members array for those rows.
    const swimmerHouseholdId = swimmer.householdId;

    const [
      clubRows,
      regRows,
      memberRows,
      homePoolRows,
      householdRows,
      lastLessonBySwimmer,
      lastEvaluationRows,
      nextLessonRows,
    ] = await Promise.all([
      db
        .select({
          id: swimmerClubs.id,
          swimmerId: swimmerClubs.swimmerId,
          clubId: swimmerClubs.clubId,
          clubName: clubs.name,
          otherClubName: swimmerClubs.otherClubName,
          createdAt: swimmerClubs.createdAt,
          updatedAt: swimmerClubs.updatedAt,
        })
        .from(swimmerClubs)
        .leftJoin(clubs, eq(swimmerClubs.clubId, clubs.id))
        .where(eq(swimmerClubs.swimmerId, swimmerId)),
      db
        .select({ swimmerId: leagueRegistrations.swimmerId, league: leagueRegistrations.league })
        .from(leagueRegistrations)
        .where(activeRegsWhere([swimmerId])),
      swimmerHouseholdId === null
        ? Promise.resolve([] as { fullName: string | null; phone: string | null }[])
        : db
            .select({ fullName: profiles.fullName, phone: profiles.phone })
            .from(householdMembers)
            .innerJoin(profiles, eq(profiles.id, householdMembers.profileId))
            .where(eq(householdMembers.householdId, swimmerHouseholdId)),
      swimmerHouseholdId === null
        ? Promise.resolve([] as { address: string; city: string; state: string; zip: string }[])
        : db
            .select({
              address: lessonLocations.address,
              city: lessonLocations.city,
              state: lessonLocations.state,
              zip: lessonLocations.zip,
            })
            .from(lessonLocations)
            .where(
              and(
                eq(lessonLocations.householdId, swimmerHouseholdId),
                eq(lessonLocations.isActive, true),
              ),
            )
            .limit(1),
      swimmerHouseholdId === null
        ? Promise.resolve([] as { name: string }[])
        : db
            .select({ name: households.name })
            .from(households)
            .where(eq(households.id, swimmerHouseholdId))
            .limit(1),
      fetchLastLessonsForSwimmers([swimmerId], now),
      // Most recent saved evaluation. Drafts live in evaluation_drafts, so
      // every row here is already a finalized session — no status filter.
      db
        .select({ sessionDate: evaluationSessions.sessionDate })
        .from(evaluationSessions)
        .where(eq(evaluationSessions.swimmerId, swimmerId))
        .orderBy(desc(evaluationSessions.sessionDate))
        .limit(1),
      // Next upcoming lesson: starts_at in the future and status is
      // pending or approved (declined/canceled/expired/no_show/completed
      // all out). LEFT JOIN on lesson_locations so a (theoretical) null
      // location_id degrades to a null pool name instead of dropping the
      // row.
      db
        .select({
          id: lessons.id,
          startsAt: lessons.startsAt,
          status: lessons.status,
          poolName: lessonLocations.name,
        })
        .from(lessonSwimmers)
        .innerJoin(lessons, eq(lessons.id, lessonSwimmers.lessonId))
        .leftJoin(lessonLocations, eq(lessonLocations.id, lessons.locationId))
        .where(
          and(
            eq(lessonSwimmers.swimmerId, swimmerId),
            gt(lessons.startsAt, now),
            inArray(lessons.status, ["pending", "approved"]),
          ),
        )
        .orderBy(asc(lessons.startsAt))
        .limit(1),
    ]);

    const homePool = homePoolRows[0] ?? null;
    const lastLessonRaw = lastLessonBySwimmer.get(swimmerId);
    const lastEvaluatedAt = lastEvaluationRows[0]?.sessionDate ?? null;
    const nextLessonRaw = nextLessonRows[0];

    const result: CoachSwimmerDetail = {
      id: swimmer.id,
      firstName: swimmer.firstName,
      lastName: swimmer.lastName,
      age: calculateAge(swimmer.birthDate, todayLA()),
      birthDate: swimmer.birthDate,
      sex: swimmer.sex,
      isPublic: swimmer.isPublic,
      createdAt: toISO(swimmer.createdAt),
      updatedAt: toISO(swimmer.updatedAt),
      householdId: swimmer.householdId,
      householdName: householdRows[0]?.name ?? "",
      birthMonthYear: swimmer.birthDate.slice(0, 7),
      clubs: clubRows.map(mapClub),
      currentLeagues: regRows.map((row) => row.league),
      members: memberRows,
      memberNames: memberRows
        .map((member) => member.fullName)
        .filter((name): name is string => name !== null),
      homePool,
      lastLesson: lastLessonRaw
        ? { id: lastLessonRaw.id, startsAt: toISO(lastLessonRaw.startsAt) }
        : null,
      lastEvaluatedAt,
      nextLesson:
        nextLessonRaw && (nextLessonRaw.status === "pending" || nextLessonRaw.status === "approved")
          ? {
              id: nextLessonRaw.id,
              startsAt: toISO(nextLessonRaw.startsAt),
              status: nextLessonRaw.status,
              poolName: nextLessonRaw.poolName,
            }
          : null,
    };

    res.json(result);
  }),
);

coachSwimmersRouter.patch(
  "/:id",
  validate({ params: IdParamsSchema, body: PatchCoachSwimmerBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;
    const body = req.body as PatchCoachSwimmerBody;

    const rows = await db
      .update(swimmers)
      .set({
        ...(body.recommendedBreathingPattern !== undefined && {
          recommendedBreathingPattern: body.recommendedBreathingPattern,
        }),
      })
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .returning({ id: swimmers.id });

    if (rows.length === 0) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    res.status(200).json({ ok: true });
  }),
);

coachSwimmersRouter.patch(
  "/:id/visibility",
  validate({ params: IdParamsSchema, body: CoachVisibilityBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;
    const body = req.body as CoachVisibilityBody;

    const rows = await db
      .update(swimmers)
      .set({ isPublic: body.isPublic })
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .returning({ id: swimmers.id });

    if (rows.length === 0) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    res.status(204).end();
  }),
);

coachSwimmersRouter.get(
  "/:id/timeline",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;

    const swimmerRows = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    if (!swimmerRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const [noteRows, ratingRows, sessionRows] = await Promise.all([
      db
        .select({
          id: coachNotes.id,
          body: coachNotes.body,
          noteType: coachNotes.noteType,
          sessionId: coachNotes.sessionId,
          lessonId: coachNotes.lessonId,
          skillId: coachNotes.skillId,
          createdAt: coachNotes.createdAt,
        })
        .from(coachNotes)
        .where(eq(coachNotes.swimmerId, swimmerId)),
      db
        .select({
          id: skillRatings.id,
          note: skillRatings.note,
          sessionId: skillRatings.sessionId,
          skillId: skillRatings.skillId,
          createdAt: skillRatings.createdAt,
        })
        .from(skillRatings)
        .where(
          and(
            eq(skillRatings.swimmerId, swimmerId),
            isNotNull(skillRatings.note),
            isNull(skillRatings.voidedAt),
          ),
        ),
      db
        .select({
          id: evaluationSessions.id,
          coachingPriority: evaluationSessions.coachingPriority,
          createdAt: evaluationSessions.createdAt,
        })
        .from(evaluationSessions)
        .where(eq(evaluationSessions.swimmerId, swimmerId)),
    ]);

    const items: TimelineItem[] = [
      ...noteRows.map((note): TimelineItem => ({
        type: "note",
        id: note.id,
        body: note.body,
        noteType: note.noteType,
        createdAt: toISO(note.createdAt),
        ...(
          (note.sessionId !== null || note.lessonId !== null || note.skillId !== null) && {
            tiedTo: {
              ...(note.sessionId !== null && { sessionId: note.sessionId }),
              ...(note.lessonId !== null && { lessonId: note.lessonId }),
              ...(note.skillId !== null && { skillId: note.skillId }),
            },
          }
        ),
      })),
      ...ratingRows
        .filter((rating): rating is typeof rating & { note: string } => rating.note !== null)
        .map((rating): TimelineItem => ({
          type: "rating_note",
          id: rating.id,
          body: rating.note,
          createdAt: toISO(rating.createdAt),
          tiedTo: {
            sessionId: rating.sessionId,
            skillId: rating.skillId,
          },
        })),
      ...sessionRows
        .filter(
          (session): session is typeof session & { coachingPriority: string } =>
            session.coachingPriority !== null,
        )
        .map((session): TimelineItem => ({
          type: "coaching_priority",
          id: session.id,
          body: session.coachingPriority,
          createdAt: toISO(session.createdAt),
          tiedTo: { sessionId: session.id },
        })),
    ];

    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    res.json(items);
  }),
);

coachSwimmersRouter.post(
  "/:id/notes",
  validate({ params: IdParamsSchema, body: CreateCoachNoteBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;
    const body = req.body as CreateCoachNoteBody;

    const swimmerRows = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    if (!swimmerRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    if (body.sessionId !== undefined) {
      const sessionRows = await db
        .select({ id: evaluationSessions.id, swimmerId: evaluationSessions.swimmerId })
        .from(evaluationSessions)
        .where(eq(evaluationSessions.id, body.sessionId))
        .limit(1);
      const session = sessionRows[0];
      if (!session || session.swimmerId !== swimmerId) {
        res.status(422).json({ error: "session_swimmer_mismatch" });
        return;
      }
    }

    if (body.lessonId !== undefined) {
      const linkRows = await db
        .select({ lessonId: lessonSwimmers.lessonId })
        .from(lessonSwimmers)
        .where(and(eq(lessonSwimmers.lessonId, body.lessonId), eq(lessonSwimmers.swimmerId, swimmerId)))
        .limit(1);
      if (!linkRows[0]) {
        res.status(422).json({ error: "lesson_swimmer_mismatch" });
        return;
      }
    }

    const [inserted] = await db
      .insert(coachNotes)
      .values({
        swimmerId,
        body: body.body,
        noteType: body.noteType,
        createdBy: req.profile.id,
        ...(body.sessionId !== undefined && { sessionId: body.sessionId }),
        ...(body.lessonId !== undefined && { lessonId: body.lessonId }),
        ...(body.skillId !== undefined && { skillId: body.skillId }),
      })
      .returning({ id: coachNotes.id, createdAt: coachNotes.createdAt });

    res.status(201).json({ id: inserted!.id, createdAt: toISO(inserted!.createdAt) });
  }),
);

coachSwimmersRouter.patch(
  "/:id/notes/:noteId",
  validate({ params: NoteIdParamsSchema, body: UpdateCoachNoteBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId, noteId } = req.params as unknown as NoteIdParams;
    const body = req.body as UpdateCoachNoteBody;

    const swimmerRows = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    if (!swimmerRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const noteRows = await db
      .select({ id: coachNotes.id, swimmerId: coachNotes.swimmerId, createdBy: coachNotes.createdBy })
      .from(coachNotes)
      .where(eq(coachNotes.id, noteId))
      .limit(1);

    const note = noteRows[0];
    if (!note || note.swimmerId !== swimmerId) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    if (note.createdBy !== req.profile.id) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    await db
      .update(coachNotes)
      .set({
        body: body.body,
        noteType: body.noteType,
        ...(body.skillId !== undefined && { skillId: body.skillId }),
      })
      .where(eq(coachNotes.id, noteId));

    res.status(200).json({ ok: true });
  }),
);

coachSwimmersRouter.delete(
  "/:id/notes/:noteId",
  validate({ params: NoteIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId, noteId } = req.params as unknown as NoteIdParams;

    const swimmerRows = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    if (!swimmerRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const noteRows = await db
      .select({ id: coachNotes.id, swimmerId: coachNotes.swimmerId, createdBy: coachNotes.createdBy })
      .from(coachNotes)
      .where(eq(coachNotes.id, noteId))
      .limit(1);

    const note = noteRows[0];
    if (!note || note.swimmerId !== swimmerId) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    if (note.createdBy !== req.profile.id) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    await db.delete(coachNotes).where(eq(coachNotes.id, noteId));

    res.status(204).end();
  }),
);

// ── Meet swims ────────────────────────────────────────────────────────────────

function toSwimResponse(
  swim: {
    id: string;
    swimmerId: string;
    swimType: "meet" | "practice";
    meetId: string | null;
    eventDistance: number;
    eventStroke: "free" | "back" | "breast" | "fly" | "im";
    course: "scy" | "scm" | "lcm";
    timeHundredths: number;
    swumOn: string;
    createdAt: Date;
  },
  meetName: string | null,
  meetDate: string | null,
): MeetSwimResponse {
  return {
    id: swim.id,
    swimmerId: swim.swimmerId,
    swimType: swim.swimType,
    ...(swim.meetId !== null && { meetId: swim.meetId }),
    ...(meetName !== null && { meetName }),
    ...(meetDate !== null && { meetDate }),
    eventDistance: swim.eventDistance,
    eventStroke: swim.eventStroke,
    course: swim.course,
    timeHundredths: swim.timeHundredths,
    timeString: formatSwimTime(swim.timeHundredths),
    swumOn: swim.swumOn,
    createdAt: swim.createdAt.toISOString(),
  };
}

// GET /coach/swimmers/:id/meet-swims
coachSwimmersRouter.get(
  "/:id/meet-swims",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;

    const swimmerRows = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    if (!swimmerRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const swimRows = await db
      .select({
        id: meetSwims.id,
        swimmerId: meetSwims.swimmerId,
        swimType: meetSwims.swimType,
        meetId: meetSwims.meetId,
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: meetSwims.timeHundredths,
        swumOn: meetSwims.swumOn,
        createdAt: meetSwims.createdAt,
        meetName: meets.name,
        meetDate: meets.meetDate,
      })
      .from(meetSwims)
      .leftJoin(meets, eq(meets.id, meetSwims.meetId))
      .where(eq(meetSwims.swimmerId, swimmerId))
      .orderBy(desc(meetSwims.swumOn));

    const swims: MeetSwimResponse[] = swimRows.map((row) =>
      toSwimResponse(row, row.meetName ?? null, row.meetDate ?? null),
    );

    // Personal bests: fastest time per event+course for meet swims only, computed in SQL
    const pbRows = await db
      .select({
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: sql<number>`MIN(${meetSwims.timeHundredths})`.as("time_hundredths"),
      })
      .from(meetSwims)
      .where(and(eq(meetSwims.swimmerId, swimmerId), eq(meetSwims.swimType, "meet")))
      .groupBy(meetSwims.eventDistance, meetSwims.eventStroke, meetSwims.course);

    const personalBests: PersonalBest[] = pbRows.flatMap((pb) => {
      const match = swimRows.find(
        (row) =>
          row.swimType === "meet" &&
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
          swimId: match.id,
        },
      ];
    });

    const body: MeetSwimsResponse = { swims, personalBests };
    res.json(body);
  }),
);

// POST /coach/swimmers/:id/meet-swims
coachSwimmersRouter.post(
  "/:id/meet-swims",
  validate({ params: IdParamsSchema, body: CreateMeetSwimBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;
    const body = req.body as CreateMeetSwimBody;

    const swimmerRows = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    if (!swimmerRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    if (!isValidEvent(body.eventDistance, body.eventStroke)) {
      res.status(422).json({ error: "invalid_event" });
      return;
    }

    const timeHundredths = parseSwimTime(body.timeString);
    if (timeHundredths === null) {
      res.status(422).json({ error: "invalid_time" });
      return;
    }
    if (timeHundredths <= 0 || timeHundredths > MAX_SWIM_HUNDREDTHS) {
      res.status(422).json({ error: "time_out_of_range" });
      return;
    }

    const meetRows = await db
      .select({ id: meets.id, name: meets.name, meetDate: meets.meetDate })
      .from(meets)
      .where(eq(meets.id, body.meetId))
      .limit(1);

    const meet = meetRows[0];
    if (!meet) {
      res.status(422).json({ error: "meet_not_found" });
      return;
    }

    if (body.swumOn < meet.meetDate) {
      res.status(422).json({ error: "swum_on_before_meet" });
      return;
    }

    const duplicates = await db
      .select({ id: meetSwims.id })
      .from(meetSwims)
      .where(
        and(
          eq(meetSwims.swimmerId, swimmerId),
          eq(meetSwims.meetId, body.meetId),
          eq(meetSwims.eventDistance, body.eventDistance),
          eq(meetSwims.eventStroke, body.eventStroke),
          eq(meetSwims.course, body.course),
          eq(meetSwims.timeHundredths, timeHundredths),
        ),
      )
      .limit(1);

    if (duplicates[0]) {
      res.status(422).json({ error: "duplicate_swim" });
      return;
    }

    const rows = await db
      .insert(meetSwims)
      .values({
        swimmerId,
        swimType: "meet",
        meetId: body.meetId,
        eventDistance: body.eventDistance,
        eventStroke: body.eventStroke,
        course: body.course,
        timeHundredths,
        swumOn: body.swumOn,
        createdBy: req.profile.id,
      })
      .returning();

    const created = rows[0]!;

    res.status(201).json(toSwimResponse(created, meet.name, meet.meetDate));
  }),
);

// PATCH /coach/swimmers/:id/meet-swims/:swimId
coachSwimmersRouter.patch(
  "/:id/meet-swims/:swimId",
  validate({ params: SwimIdParamsSchema, body: PatchMeetSwimBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId, swimId } = req.params as unknown as SwimIdParams;
    const body = req.body as PatchMeetSwimBody;

    const swimmerRows = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    if (!swimmerRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const swimRows = await db
      .select({
        id: meetSwims.id,
        swimmerId: meetSwims.swimmerId,
        swimType: meetSwims.swimType,
        meetId: meetSwims.meetId,
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: meetSwims.timeHundredths,
        swumOn: meetSwims.swumOn,
        createdAt: meetSwims.createdAt,
      })
      .from(meetSwims)
      .where(eq(meetSwims.id, swimId))
      .limit(1);

    const swim = swimRows[0];
    if (!swim || swim.swimmerId !== swimmerId) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const newDistance = body.eventDistance ?? swim.eventDistance;
    const newStroke = body.eventStroke ?? swim.eventStroke;

    if ((body.eventDistance !== undefined || body.eventStroke !== undefined) && !isValidEvent(newDistance, newStroke)) {
      res.status(422).json({ error: "invalid_event" });
      return;
    }

    let newTimeHundredths: number | undefined;
    if (body.timeString !== undefined) {
      const parsedHundredths = parseSwimTime(body.timeString);
      if (parsedHundredths === null) {
        res.status(422).json({ error: "invalid_time" });
        return;
      }
      newTimeHundredths = parsedHundredths;
    }

    const newSwumOn = body.swumOn ?? swim.swumOn;

    if (body.swumOn !== undefined && swim.swimType === "meet" && swim.meetId !== null) {
      const meetRows = await db
        .select({ meetDate: meets.meetDate })
        .from(meets)
        .where(eq(meets.id, swim.meetId))
        .limit(1);

      const meet = meetRows[0];
      if (meet && newSwumOn < meet.meetDate) {
        res.status(422).json({ error: "swum_on_before_meet" });
        return;
      }
    }

    const updatedRows = await db
      .update(meetSwims)
      .set({
        ...(body.eventDistance !== undefined && { eventDistance: body.eventDistance }),
        ...(body.eventStroke !== undefined && { eventStroke: body.eventStroke }),
        ...(newTimeHundredths !== undefined && { timeHundredths: newTimeHundredths }),
        ...(body.swumOn !== undefined && { swumOn: body.swumOn }),
      })
      .where(eq(meetSwims.id, swimId))
      .returning();

    const updated = updatedRows[0]!;

    let meetName: string | null = null;
    let meetDate: string | null = null;
    if (updated.meetId !== null) {
      const meetRows = await db
        .select({ name: meets.name, meetDate: meets.meetDate })
        .from(meets)
        .where(eq(meets.id, updated.meetId))
        .limit(1);
      const meet = meetRows[0];
      if (meet) {
        meetName = meet.name;
        meetDate = meet.meetDate;
      }
    }

    res.json(toSwimResponse(updated, meetName, meetDate));
  }),
);

// DELETE /coach/swimmers/:id/meet-swims/:swimId
coachSwimmersRouter.delete(
  "/:id/meet-swims/:swimId",
  validate({ params: SwimIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId, swimId } = req.params as unknown as SwimIdParams;

    const swimmerRows = await db
      .select({ id: swimmers.id })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);

    if (!swimmerRows[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const swimRows = await db
      .select({ id: meetSwims.id, swimmerId: meetSwims.swimmerId })
      .from(meetSwims)
      .where(eq(meetSwims.id, swimId))
      .limit(1);

    const swim = swimRows[0];
    if (!swim || swim.swimmerId !== swimmerId) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    await db.delete(meetSwims).where(eq(meetSwims.id, swimId));

    res.status(204).send();
  }),
);
