// Internal types for the batch-booking email path (ADR 030). The outbox
// row's payload column stores this shape for batch-scoped events. Not
// exported through @swim-app/shared -- API-only, mirroring ./types.ts for
// per-lesson rows.
//
// Per-lesson emails use ./types.ts's LessonEmailPayload; batch emails use
// this file. The two namespaces never share a row (CHECK: lesson_id XOR
// batch_id on lesson_email_outbox), so there is no mixed shape.
//
// The pattern pair type is re-exported from the shared Zod schema so the
// stored payload and this declaration cannot drift (durationMinutes etc.
// come along for free).

import type { LessonDurationMinutes, BatchPatternPair as SharedBatchPatternPair } from "@swim-app/shared";
import type { LessonEmailLocation } from "./types";

export type BatchEmailEvent = "batch_booked" | "batch_approved" | "batch_canceled";

// What the email is about. A coach declining a whole batch is stored as a
// batch_canceled row whose payload carries `declined`: the outbox event CHECK
// has no batch decline value.
export type BatchEmailKind = BatchEmailEvent | "batch_declined";

export type BatchLessonStatus = "pending" | "approved" | "canceled" | "declined";

export interface BatchEmailLesson {
  lessonId: string;
  // Full ISO string. Rendering formats to LA display at send time.
  startsAtUtc: string;
  durationMinutes: LessonDurationMinutes;
  status: BatchLessonStatus;
  // This lesson's own pool: one lesson of a batch can be moved. Missing on rows
  // written before this was stored; those fall back to the payload's location.
  location?: LessonEmailLocation;
  // Per-lesson swimmer first names, alphabetical. Snapshotted at outbox-
  // write time (ADR 030 phase 2). Lets the summary email render which
  // kids are on each lesson when a batch mixes swimmer sets.
  swimmerFirstNames: string[];
  // The SEQUENCE value that was issued for this lesson's VEVENT in the
  // triggering outbox write. For batch_booked and batch_approved, this is
  // the pre-bump value (what the invite's SEQUENCE: line should be). For
  // batch_canceled, it is the pre-bump value for the CANCEL. The sender's
  // filter compares current_calendar_sequence to this value + 1 to detect
  // "has this lesson been changed since we wrote this payload."
  calendarSequence: number;
  // Only present on batch_canceled rows. True when the lesson had a prior
  // REQUEST invite shipped (calendar_invite_sent_at is non-null); the sender
  // emits a CANCEL VEVENT for it so the parent's calendar app removes the
  // original entry. False means the lesson was pending-only and never had
  // an invite: it still appears in the email body but gets no VEVENT. See
  // ADR 030.
  wasInvited?: boolean;
}

// The embedded weekly block is an archival snapshot of the pattern as stored
// in booking_batches. Nothing re-expands it, so swimmerIds is optional here
// to match rows written before ADR 030 phase 2 that don't carry per-pair
// swimmer sets. New writes always include it.
export type BatchPatternPair = Omit<SharedBatchPatternPair, "swimmerIds"> & {
  swimmerIds?: string[];
};

export interface BatchEmailPayload {
  batchId: string;
  mode: "manual" | "weekly";
  // Present only for mode='weekly'.
  weekly?: {
    pattern: BatchPatternPair[];
    startDate: string;
    weeks: number;
  };
  location: LessonEmailLocation;
  swimmerFirstNames: string[];
  lessons: BatchEmailLesson[];
  // ADR 029 coach-attribution for batch emails. Parent batch leaves these
  // at "parent" / null. Coach batch sets both so the subject + body render
  // "<coachFirstName> scheduled X lessons for you" rather than hardcoding
  // the coach's name. `coachFirstName` is null-safe for both: a missing
  // coach name falls back to "Jason" (the current single-coach stub) in
  // the renderer rather than crashing the send.
  initiatedBy?: "parent" | "coach";
  coachFirstName?: string | null;
  // Signed-token URL for the "Add all to calendar" button in the batch
  // email. Covers only the confirmed lessons on this batch and expires
  // 24 h after the last of them. Null when no lesson is confirmed (every
  // lesson is still pending Jason). See lib/calendarToken.ts.
  calendarToken?: string | null;
  // Set only when the coach declined the batch's requests. Refund fields are
  // null when nothing was refunded.
  declined?: {
    reason: string | null;
    refundAmountCents: number | null;
    newBalanceCents: number | null;
  };
}

export function batchLessonLocation(
  payload: BatchEmailPayload,
  lesson: Pick<BatchEmailLesson, "location">,
): LessonEmailLocation {
  return lesson.location ?? payload.location;
}

// " at Egret Park" when every lesson is there, nothing when they differ.
export function atBatchPool(payload: BatchEmailPayload, lessons: BatchEmailLesson[]): string {
  const names = new Set(lessons.map((lesson) => batchLessonLocation(payload, lesson).name));
  return names.size === 1 ? ` at ${Array.from(names)[0]}` : "";
}

export function batchEmailKind(event: BatchEmailEvent, payload: BatchEmailPayload): BatchEmailKind {
  return event === "batch_canceled" && payload.declined ? "batch_declined" : event;
}
