// Read queries behind GET /coach/notifications. Every query starts from the
// coach's own coach_notifications rows (profile_id), so lesson and swimmer
// lookups only ever cover families that coach was notified about.

import { and, asc, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { CoachNotificationFilter } from "@swim-app/shared";

import { db } from "../../db/client";
import { coachNotifications, lessonSwimmers, lessons, swimmers } from "../../db/schema";
import type { NotificationContext, NotificationRow } from "./listItem";

// True while the coach still has something to approve. Read from live lesson
// and pool status, because the payload is frozen when the row is written.
// Each open request is flagged on one row only: the newest for that lesson
// or pool, or the batch row when the lesson was requested as part of a batch.
// A batch lesson the family moved after the batch request leaves the batch row
// and is flagged on its own "Lesson moved" row instead.
// A pool hidden while pending keeps that status, so is_active is checked too,
// the same rule as the dashboard's Pool requests card.
//
// Columns are spelled out as text: drizzle drops the table prefix from
// interpolated columns in a select list, which would bind them to the
// subqueries' tables instead.
const NEEDS_APPROVAL = sql<boolean>`(
  NOT (coach_notifications.payload ? '_scrubbed_at')
  AND CASE
    WHEN coach_notifications.category = 'parent_pool_added' THEN
      coach_notifications.payload->>'status' = 'pending'
      AND EXISTS (
        SELECT 1 FROM lesson_locations AS pool
        WHERE pool.id::text = coach_notifications.payload->>'poolId'
          AND pool.approval_status = 'pending'
          AND pool.is_active
      )
      AND NOT EXISTS (
        SELECT 1 FROM coach_notifications AS newer
        WHERE newer.profile_id = coach_notifications.profile_id
          AND newer.category = 'parent_pool_added'
          AND newer.payload->>'poolId' = coach_notifications.payload->>'poolId'
          AND newer.created_at > coach_notifications.created_at
      )
    WHEN coach_notifications.category = 'booking_request' AND coach_notifications.batch_id IS NOT NULL THEN
      COALESCE((coach_notifications.payload->>'pendingCount')::int, 0) > 0
      AND EXISTS (
        SELECT 1 FROM lessons AS batch_lesson
        WHERE batch_lesson.batch_id = coach_notifications.batch_id
          AND batch_lesson.status = 'pending'
          AND NOT EXISTS (
            SELECT 1 FROM coach_notifications AS moved_row
            WHERE moved_row.profile_id = coach_notifications.profile_id
              AND moved_row.lesson_id = batch_lesson.id
              AND moved_row.payload->>'changeKind' = 'rescheduled'
              AND moved_row.created_at > coach_notifications.created_at
          )
      )
    WHEN coach_notifications.category IN ('booking_request', 'request_expiring_soon')
      OR coach_notifications.payload->>'changeKind' = 'rescheduled' THEN
      EXISTS (
        SELECT 1 FROM lessons AS lesson
        WHERE lesson.id = coach_notifications.lesson_id
          AND lesson.status = 'pending'
          AND NOT EXISTS (
            SELECT 1 FROM coach_notifications AS batch_row
            WHERE batch_row.profile_id = coach_notifications.profile_id
              AND batch_row.batch_id = lesson.batch_id
              AND batch_row.category = 'booking_request'
              AND COALESCE((batch_row.payload->>'pendingCount')::int, 0) > 0
              AND NOT EXISTS (
                SELECT 1 FROM coach_notifications AS moved_row
                WHERE moved_row.profile_id = batch_row.profile_id
                  AND moved_row.lesson_id = lesson.id
                  AND moved_row.payload->>'changeKind' = 'rescheduled'
                  AND moved_row.created_at > batch_row.created_at
              )
          )
      )
      AND NOT EXISTS (
        SELECT 1 FROM coach_notifications AS newer
        WHERE newer.profile_id = coach_notifications.profile_id
          AND newer.lesson_id = coach_notifications.lesson_id
          AND (
            newer.category IN ('booking_request', 'request_expiring_soon')
            OR newer.payload->>'changeKind' = 'rescheduled'
          )
          AND newer.created_at > coach_notifications.created_at
      )
    ELSE false
  END
)`;

const FILTER_CONDITIONS: Record<CoachNotificationFilter, SQL | undefined> = {
  all: undefined,
  unread: isNull(coachNotifications.readAt),
  needs_approval: NEEDS_APPROVAL,
  bookings: inArray(coachNotifications.category, [
    "booking_request",
    "request_expiring_soon",
    "auto_approved_summary",
  ]),
  cancellations: sql`${coachNotifications.payload}->>'changeKind' IN ('canceled', 'batch_canceled_remaining')`,
};

interface NotificationPageOptions {
  profileId: string;
  filter: CoachNotificationFilter;
  order: "unread_first" | "chronological";
  offset: number;
  limit: number;
}

export async function loadNotificationPage(
  options: NotificationPageOptions,
): Promise<{ rows: NotificationRow[]; hasMore: boolean }> {
  const newestFirst = [desc(coachNotifications.createdAt), desc(coachNotifications.id)];
  const rows = await db
    .select({
      id: coachNotifications.id,
      category: coachNotifications.category,
      urgency: coachNotifications.urgency,
      payload: coachNotifications.payload,
      clickUrl: coachNotifications.clickUrl,
      createdAt: coachNotifications.createdAt,
      readAt: coachNotifications.readAt,
      lessonId: coachNotifications.lessonId,
      batchId: coachNotifications.batchId,
      needsApproval: NEEDS_APPROVAL,
    })
    .from(coachNotifications)
    .where(and(eq(coachNotifications.profileId, options.profileId), FILTER_CONDITIONS[options.filter]))
    .orderBy(
      ...(options.order === "chronological"
        ? newestFirst
        : [sql`${coachNotifications.readAt} IS NULL DESC`, ...newestFirst]),
    )
    .offset(options.offset)
    // One extra row says whether there is another page.
    .limit(options.limit + 1);

  return { rows: rows.slice(0, options.limit), hasMore: rows.length > options.limit };
}

export async function countNotifications(
  profileId: string,
): Promise<{ unreadCount: number; needsApprovalCount: number }> {
  const rows = await db
    .select({
      unreadCount: sql<number>`(count(*) FILTER (WHERE coach_notifications.read_at IS NULL))::int`,
      needsApprovalCount: sql<number>`(count(*) FILTER (WHERE ${NEEDS_APPROVAL}))::int`,
    })
    .from(coachNotifications)
    .where(eq(coachNotifications.profileId, profileId));
  return {
    unreadCount: Number(rows[0]?.unreadCount ?? 0),
    needsApprovalCount: Number(rows[0]?.needsApprovalCount ?? 0),
  };
}

// Returns a lookup from row to its live lesson facts.
export async function loadNotificationContexts(
  rows: NotificationRow[],
  profileId: string,
): Promise<(row: NotificationRow) => NotificationContext> {
  const lessonIds = rows.flatMap((row) => (row.lessonId ? [row.lessonId] : []));
  const batchIds = rows.flatMap((row) => (row.batchId ? [row.batchId] : []));

  const [lessonRows, swimmerRows] = await Promise.all([
    lessonIds.length + batchIds.length === 0
      ? []
      : db
          .select({
            id: lessons.id,
            batchId: lessons.batchId,
            status: lessons.status,
            startsAt: lessons.startsAt,
            approvedAt: lessons.approvedAt,
            approvedBy: lessons.approvedBy,
          })
          .from(lessons)
          .where(or(inArray(lessons.id, lessonIds), inArray(lessons.batchId, batchIds)))
          .orderBy(asc(lessons.startsAt)),
    batchIds.length === 0
      ? []
      : db
          .selectDistinct({
            batchId: lessons.batchId,
            swimmerId: swimmers.id,
            firstName: swimmers.firstName,
            lastName: swimmers.lastName,
          })
          .from(lessons)
          .innerJoin(lessonSwimmers, eq(lessonSwimmers.lessonId, lessons.id))
          .innerJoin(swimmers, eq(swimmers.id, lessonSwimmers.swimmerId))
          .where(and(inArray(lessons.batchId, batchIds), isNull(swimmers.archivedAt)))
          .orderBy(asc(swimmers.firstName)),
  ]);

  return (row) => {
    const rowLessons = lessonRows.filter((lesson) =>
      row.batchId ? lesson.batchId === row.batchId : lesson.id === row.lessonId,
    );
    return {
      lessons: rowLessons.map((lesson) => ({
        status: lesson.status,
        wasApproved: lesson.approvedAt !== null,
        approvedByCoach: lesson.approvedBy === profileId,
      })),
      batchSwimmerNames: swimmerRows
        .filter((swimmer) => row.batchId !== null && swimmer.batchId === row.batchId)
        .map((swimmer) =>
          swimmer.lastName ? `${swimmer.firstName} ${swimmer.lastName.charAt(0)}.` : swimmer.firstName,
        ),
      batchFirstStartsAt: row.batchId ? (rowLessons[0]?.startsAt ?? null) : null,
    };
  };
}
