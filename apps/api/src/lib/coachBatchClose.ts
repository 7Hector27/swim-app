// Coach "cancel all" and "decline all" for a booking batch. Both close a set
// of lessons, refund them, and write one audit row and one email row in a
// single transaction. Cancel follows the parent
// DELETE /lessons/batch/:batchId/remaining rules (ADR 030, ADR 036 §4). The
// coach is the actor, so no coach alert is written.

import { and, asc, eq, gt, inArray, isNull, max, sql } from "drizzle-orm";
import { db } from "../db/client";
import { requireLiveLessonFields } from "../db/liveLesson";
import {
  bookingBatches,
  householdAuditLog,
  householdMembers,
  lessonEmailOutbox,
  lessonLocations,
  lessonSwimmers,
  lessons,
  swimmers,
} from "../db/schema";
import { getHouseholdBalance, refundLessonsForStatusChange } from "../services/balance";
import type { BatchEmailPayload } from "../services/emails/batchTypes";

type LessonRow = typeof lessons.$inferSelect;

const CANCELABLE_STATUSES: LessonRow["status"][] = ["pending", "approved"];

interface CloseBatchArgs {
  batchId: string;
  coachProfileId: string;
  nowUtc: Date;
}

type CloseAction = { type: "cancel" } | { type: "decline"; reason: string | null };

export type CloseBatchResult =
  | { kind: "not_found" }
  | { kind: "none" }
  | {
      kind: "closed";
      lessonIds: string[];
      outboxId: string;
      totalRefundAmountCents: number;
      newBalanceCents: number;
    };

// Must match the cancel WHERE clause in closeBatchLessons, so the count and
// refund the coach confirms are the ones the cancel applies.
export function isCancelableLesson(
  lesson: Pick<LessonRow, "status" | "startsAt">,
  nowUtc: Date,
): boolean {
  return CANCELABLE_STATUSES.includes(lesson.status) && lesson.startsAt > nowUtc;
}

export async function cancelRemainingBatchLessons(args: CloseBatchArgs): Promise<CloseBatchResult> {
  return closeBatchLessons(args, { type: "cancel" });
}

export async function declinePendingBatchLessons(
  args: CloseBatchArgs,
  reason: string | null,
): Promise<CloseBatchResult> {
  return closeBatchLessons(args, { type: "decline", reason });
}

async function closeBatchLessons(
  { batchId, coachProfileId, nowUtc }: CloseBatchArgs,
  action: CloseAction,
): Promise<CloseBatchResult> {
  return db.transaction(async (tx) => {
    const batchRows = await tx
      .select()
      .from(bookingBatches)
      .where(eq(bookingBatches.id, batchId))
      .limit(1);
    const batch = batchRows[0];
    if (!batch) return { kind: "not_found" as const };

    // Lock the rows so a concurrent approve, decline, or cancel can't flip
    // them between this read and the update.
    const lessonsToClose = (
      await tx
        .select()
        .from(lessons)
        .where(
          and(
            eq(lessons.batchId, batchId),
            action.type === "cancel"
              ? and(inArray(lessons.status, CANCELABLE_STATUSES), gt(lessons.startsAt, nowUtc))
              : eq(lessons.status, "pending"),
          ),
        )
        .orderBy(asc(lessons.startsAt))
        .for("update")
    ).map(requireLiveLessonFields);
    const firstLesson = lessonsToClose[0];
    if (!firstLesson) return { kind: "none" as const };

    const lessonIds = lessonsToClose.map((lesson) => lesson.id);

    // Every lesson is bumped, invited or not: the sender only keeps lessons
    // whose live sequence is the payload's value + 1.
    await tx
      .update(lessons)
      .set({
        ...(action.type === "cancel"
          ? { status: "canceled" as const, canceledAt: nowUtc, canceledBy: coachProfileId }
          : {
              status: "declined" as const,
              declinedAt: nowUtc,
              declinedBy: coachProfileId,
              declineReason: action.reason,
            }),
        calendarSequence: sql`${lessons.calendarSequence} + 1`,
      })
      .where(inArray(lessons.id, lessonIds));

    const refundByLessonId = await refundLessonsForStatusChange(tx, {
      lessons: lessonIds.map((lessonId) => ({ lessonId, householdId: batch.householdId })),
      actorId: coachProfileId,
    });
    const totalRefundAmountCents = Array.from(refundByLessonId.values()).reduce(
      (total, amountCents) => total + amountCents,
      0,
    );
    const newBalanceCents = await getHouseholdBalance(batch.householdId, tx);

    const recipientRows = await tx
      .select({ profileId: householdMembers.profileId })
      .from(householdMembers)
      .where(
        and(
          eq(householdMembers.householdId, batch.householdId),
          inArray(householdMembers.role, ["owner", "manager"]),
        ),
      );

    const swimmerRows = await tx
      .select({ lessonId: lessonSwimmers.lessonId, firstName: swimmers.firstName })
      .from(lessonSwimmers)
      .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
      .where(and(inArray(lessonSwimmers.lessonId, lessonIds), isNull(swimmers.archivedAt)))
      .orderBy(swimmers.firstName);

    const locationRows = await tx
      .select({
        id: lessonLocations.id,
        name: lessonLocations.name,
        address: lessonLocations.address,
        city: lessonLocations.city,
        state: lessonLocations.state,
        zip: lessonLocations.zip,
        householdId: lessonLocations.householdId,
      })
      .from(lessonLocations)
      .where(eq(lessonLocations.id, firstLesson.locationId))
      .limit(1);
    const location = locationRows[0];
    if (!location) throw new Error("closeBatchLessons: lesson location not found");

    const payload: BatchEmailPayload = {
      batchId,
      mode: batch.mode as "manual" | "weekly",
      ...(batch.mode === "weekly" &&
      batch.weeklyPattern &&
      batch.weeklyStartDate &&
      batch.weeklyWeeks !== null
        ? {
            weekly: {
              pattern: batch.weeklyPattern,
              startDate: batch.weeklyStartDate,
              weeks: batch.weeklyWeeks,
            },
          }
        : {}),
      location: {
        id: location.id,
        name: location.name,
        address: location.address,
        city: location.city,
        state: location.state,
        zip: location.zip,
        isHomePool: location.householdId !== null,
      },
      swimmerFirstNames: Array.from(new Set(swimmerRows.map((row) => row.firstName))).sort(
        (first, second) => first.localeCompare(second),
      ),
      lessons: lessonsToClose.map((lesson) => ({
        lessonId: lesson.id,
        startsAtUtc: lesson.startsAt.toISOString(),
        durationMinutes: lesson.durationMinutes as 30 | 45 | 60,
        status: action.type === "cancel" ? ("canceled" as const) : ("declined" as const),
        swimmerFirstNames: swimmerRows
          .filter((row) => row.lessonId === lesson.id)
          .map((row) => row.firstName),
        calendarSequence: lesson.calendarSequence,
        wasInvited: lesson.calendarInviteSentAt !== null,
      })),
      ...(action.type === "decline" && {
        declined: {
          reason: action.reason,
          refundAmountCents: totalRefundAmountCents > 0 ? totalRefundAmountCents : null,
          newBalanceCents: totalRefundAmountCents > 0 ? newBalanceCents : null,
        },
      }),
    };

    const sequenceRows = await tx
      .select({ max: max(lessonEmailOutbox.sequence) })
      .from(lessonEmailOutbox)
      .where(
        and(
          eq(lessonEmailOutbox.batchId, batchId),
          eq(lessonEmailOutbox.event, "batch_canceled"),
        ),
      );

    const outboxRows = await tx
      .insert(lessonEmailOutbox)
      .values({
        batchId,
        lessonId: null,
        event: "batch_canceled",
        sequence: (sequenceRows[0]?.max ?? -1) + 1,
        recipientProfileIds: recipientRows.map((row) => row.profileId),
        icsMethod: null,
        icsSequence: null,
        payload,
      })
      .returning({ id: lessonEmailOutbox.id });

    await tx.insert(householdAuditLog).values({
      householdId: batch.householdId,
      actorId: coachProfileId,
      ...(action.type === "cancel"
        ? {
            action: "lesson_batch_canceled_remaining",
            payload: {
              batchId,
              canceledLessonIds: lessonIds,
              invitedLessonIds: lessonsToClose
                .filter((lesson) => lesson.calendarInviteSentAt !== null)
                .map((lesson) => lesson.id),
            },
          }
        : {
            action: "lesson_batch_declined",
            payload: { batchId, declinedLessonIds: lessonIds },
          }),
    });

    return {
      kind: "closed" as const,
      lessonIds,
      outboxId: outboxRows[0]!.id,
      totalRefundAmountCents,
      newBalanceCents,
    };
  });
}
