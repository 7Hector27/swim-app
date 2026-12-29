// Pure builder for one in-app coach notification row (bell dropdown and
// /coach/notifications). Titles describe what happened, so an auto-approved
// booking never reads as a "request". The lock-screen push copy stays in
// renderPushBody.ts.

import type { CoachNotificationCategory, CoachNotificationListItem } from "@swim-app/shared";

import type { lessonStatusEnum } from "../../db/schema";
import { joinNames, renderPushBody } from "./renderPushBody";
import type { CoachNotificationPayload } from "./types";

export type LessonStatus = (typeof lessonStatusEnum.enumValues)[number];

export interface NotificationRow {
  id: string;
  category: string;
  urgency: string;
  payload: unknown;
  clickUrl: string;
  createdAt: Date;
  readAt: Date | null;
  lessonId: string | null;
  batchId: string | null;
  needsApproval: boolean;
}

export interface NotificationLesson {
  status: LessonStatus;
  // Stays true after the lesson is canceled, so an old booking keeps its title.
  wasApproved: boolean;
  // False when the system approved it.
  approvedByCoach: boolean;
}

// Live facts the frozen payload doesn't carry.
export interface NotificationContext {
  // The row's lesson, or every lesson in the row's batch.
  lessons: NotificationLesson[];
  // First name + last initial, batch rows only.
  batchSwimmerNames: string[];
  batchFirstStartsAt: Date | null;
}

type RowContent = Pick<CoachNotificationListItem, "icon" | "title" | "body" | "subject" | "context">;

const LA_TIME_ZONE = "America/Los_Angeles";

function lessonCountLabel(count: number): string {
  return `${count} ${count === 1 ? "lesson" : "lessons"}`;
}

// Payload displays read "Thu, Jan 7, 2027 at 4:00 PM"; rows drop the year.
function withoutYear(display: string): string {
  return display.replace(/, \d{4}(?= at )/, "");
}

function joinParts(parts: string[]): string {
  return parts.filter((part) => part.length > 0).join(" · ");
}

function closedRequestTitle(lessons: NotificationLesson[]): string {
  const statuses = lessons.map((lesson) => lesson.status);
  if (statuses.length > 0 && statuses.every((status) => status === "declined")) return "Request declined";
  if (statuses.length > 0 && statuses.every((status) => status === "expired")) return "Request expired";
  return "Request closed";
}

function buildContent(
  payload: CoachNotificationPayload,
  needsApproval: boolean,
  context: NotificationContext,
): RowContent {
  const isPending = context.lessons.some((lesson) => lesson.status === "pending");
  const bookedCount = context.lessons.filter((lesson) => lesson.wasApproved).length;
  const approvalNote = context.lessons.some((lesson) => lesson.approvedByCoach) ? "approved by you" : "";

  switch (payload.kind) {
    case "booking_request_lesson": {
      const subject = joinNames(payload.swimmerFirstNamesWithInitial);
      const body = joinParts([subject, withoutYear(payload.startsAtLocalDisplay)]);
      const pool = payload.locationName;
      if (isPending) return { icon: "request", title: "Lesson requested", subject, body, context: pool };
      if (bookedCount > 0) {
        return { icon: "booked", title: "Lesson booked", subject, body, context: joinParts([pool, approvalNote]) };
      }
      return { icon: "other", title: closedRequestTitle(context.lessons), subject, body, context: pool };
    }
    case "booking_request_batch": {
      const subject = joinNames(context.batchSwimmerNames);
      const body = joinParts([subject, `first ${withoutYear(payload.firstStartsAtLocalDisplay)}`]);
      const pool = payload.locationName;
      if (payload.pendingCount === 0) {
        return {
          icon: "batch_booked",
          title: `${lessonCountLabel(payload.lessonCount)} booked`,
          subject,
          body,
          context: joinParts([pool, "auto-approved"]),
        };
      }
      // needsApproval first: a lesson moved later can be pending again long
      // after this request was answered.
      if (needsApproval || (isPending && bookedCount === 0)) {
        return {
          icon: needsApproval ? "request" : "other",
          title: `${lessonCountLabel(payload.lessonCount)} requested`,
          subject,
          body,
          context: pool,
        };
      }
      if (bookedCount > 0) {
        return {
          icon: "batch_booked",
          title: `${lessonCountLabel(bookedCount)} booked`,
          subject,
          body,
          context: joinParts([pool, approvalNote]),
        };
      }
      return { icon: "other", title: closedRequestTitle(context.lessons), subject, body, context: pool };
    }
    case "auto_approved": {
      const subject = joinNames(payload.swimmerFirstNamesWithInitial);
      return {
        icon: "booked",
        title: "Lesson booked",
        subject,
        body: joinParts([subject, withoutYear(payload.startsAtLocalDisplay)]),
        context: joinParts([payload.locationName, "auto-approved"]),
      };
    }
    case "parent_change_lesson": {
      const subject = joinNames(payload.swimmerFirstNamesWithInitial);
      const when = withoutYear(payload.startsAtLocalDisplay);
      const contextLine = joinParts([payload.locationName, "by the family"]);
      if (payload.changeKind === "canceled") {
        return { icon: "canceled", title: "Lesson canceled", subject, body: joinParts([subject, when]), context: contextLine };
      }
      return {
        icon: needsApproval ? "request" : "moved",
        title: "Lesson moved",
        subject,
        body: joinParts([subject, `now ${when}`]),
        context: contextLine,
      };
    }
    case "parent_change_batch": {
      const subject = joinNames(context.batchSwimmerNames);
      const batchStart = context.batchFirstStartsAt?.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: LA_TIME_ZONE,
      });
      return {
        icon: "canceled",
        title: payload.lessonCount === 1 ? "Lesson canceled" : `${lessonCountLabel(payload.lessonCount)} canceled`,
        subject,
        body: joinParts([subject, batchStart ? `batch from ${batchStart}` : ""]),
        context: joinParts([payload.locationName, "by the family"]),
      };
    }
    case "request_expiring_soon": {
      const subject = joinNames(payload.swimmerFirstNamesWithInitial);
      return {
        icon: isPending ? "request" : "other",
        title: isPending || context.lessons.length === 0 ? payload.listTitle : "Request reminder",
        subject,
        body: joinParts([subject, withoutYear(payload.startsAtLocalDisplay)]),
        context: joinParts([
          payload.locationName,
          isPending ? `expires ${withoutYear(payload.expiresAtLocalDisplay)}` : "",
        ]),
      };
    }
    case "parent_pool_added": {
      const isResolvedRequest = payload.status === "pending" && !needsApproval;
      return {
        icon: needsApproval ? "request" : "other",
        title: isResolvedRequest ? "Home pool request" : payload.listTitle,
        subject: payload.poolName,
        body: isResolvedRequest ? payload.poolName : renderPushBody(payload, "first_initial").body,
        context: null,
      };
    }
    case "calendar_disconnected":
    case "daily_summary":
    case "account_deleted":
    case "cash_refund_needs_manual_handling":
      return {
        icon: "other",
        title: payload.listTitle,
        subject: null,
        body: renderPushBody(payload, "first_initial").body,
        context: null,
      };
  }
}

// Lesson and batch rows open their detail page. The stored click_url can
// differ (a pending batch push opens the dashboard) and stays push-only.
function listClickUrl(row: NotificationRow): string {
  if (row.batchId) return `/coach/batches/${row.batchId}`;
  if (row.lessonId) return `/coach/lessons/${row.lessonId}`;
  return row.clickUrl;
}

function rowBase(row: NotificationRow) {
  return {
    id: row.id,
    category: row.category as CoachNotificationCategory,
    urgency: row.urgency as CoachNotificationListItem["urgency"],
    createdAt: row.createdAt.toISOString(),
    readAt: row.readAt?.toISOString() ?? null,
    lessonId: row.lessonId,
    batchId: row.batchId,
  };
}

function isScrubbedPayload(payload: unknown): boolean {
  return payload !== null && typeof payload === "object" && "_scrubbed_at" in payload;
}

// Placeholder for rows whose payload was scrubbed or can't be rendered.
export function buildUnavailableListItem(row: NotificationRow): CoachNotificationListItem {
  return {
    ...rowBase(row),
    icon: "other",
    title: categoryFallbackLabel(row.category),
    // The created date anchors the row in time without implying any detail survives.
    body: `No longer available · ${row.createdAt.toISOString().slice(0, 10)}`,
    subject: null,
    context: null,
    clickUrl: "",
    needsApproval: false,
    scrubbed: true,
  };
}

// Throws on a payload kind it doesn't know; the route falls back to
// buildUnavailableListItem so one bad row can't take down the list.
export function buildListItem(
  row: NotificationRow,
  context: NotificationContext,
): CoachNotificationListItem {
  if (isScrubbedPayload(row.payload)) return buildUnavailableListItem(row);
  return {
    ...rowBase(row),
    ...buildContent(row.payload as CoachNotificationPayload, row.needsApproval, context),
    clickUrl: listClickUrl(row),
    needsApproval: row.needsApproval,
    scrubbed: false,
  };
}

function categoryFallbackLabel(category: string): string {
  switch (category) {
    case "booking_request":
      return "Booking request";
    case "request_expiring_soon":
      return "Request expiring";
    case "parent_change":
      return "Lesson change";
    case "calendar_disconnected":
      return "Calendar disconnected";
    case "auto_approved_summary":
      return "Auto-approved booking";
    case "daily_summary":
      return "Daily summary";
    case "account_deleted":
      return "A family deleted their account";
    case "cash_refund_needs_manual_handling":
      return "Refund needs your attention";
    case "parent_pool_added":
      return "Home pool request";
    default:
      return "Notification";
  }
}
