// Unauthenticated .ics server for the "Add to calendar" button in parent
// booking emails. Signed-token link scoped to one booking's lessons (one
// or many) and expires after the last lesson. Invalid / expired / unknown
// tokens get a plain 404 — attackers learn nothing about which tokens
// have been minted.
//
// Lives outside the lessonsRouter mount because lessonsRouter.use
// (requireUser) would gate this one too. See app.ts.
//
// Forwarding threat model: the token is HMAC-signed but not bound to a
// household at mint time, so this route cannot tell whether the caller is
// the household the email was sent to. Anyone with a valid token — chiefly
// a parent forwarding the booking email — can read back the lesson times,
// pool address, and swimmer first names (via the .ics SUMMARY). This
// matches the disclosure the email body itself carries, so forwarding
// reveals nothing beyond what the forward recipient already had, but there
// is no revocation path once the token leaves the parent's inbox. See
// docs/accounts.md ("The /calendar/:token link is only as private as the
// email it rides in") for the accepted threat model and the stronger
// options available if the model needs to tighten later.

import type { Response } from "express";
import { Router } from "express";
import { eq, inArray } from "drizzle-orm";
import { db } from "../db/client";
import { lessonLocations, lessonSwimmers, lessons, swimmers } from "../db/schema";
import { asyncHandler } from "../middleware/asyncHandler";
import { validate } from "../middleware/validate";
import { verifyCalendarToken } from "../lib/calendarToken";
import {
  buildIcsFromEvents,
  formatLessonSummary,
  formatLocation,
  ICS_UID_DOMAIN,
  type IcsEvent,
} from "../services/emails/ics";
import { buildDeepLink } from "../services/emails/format";
import { getEnv } from "../lib/env";

export const publicCalendarRouter = Router();

// Only confirmed lessons appear in the body. Pending / canceled / declined /
// expired are filtered out; a token that covers only non-confirmed lessons
// returns 404 because the file would otherwise be an empty VCALENDAR.
const INCLUDABLE_STATUSES = ["approved", "completed"] as const;

publicCalendarRouter.get(
  "/:token.ics",
  validate({}),
  asyncHandler(async (req, res) => {
    const { token } = req.params as { token: string };
    const verified = verifyCalendarToken(token);
    if (!verified.ok) {
      sendNotFound(res);
      return;
    }
    const { lessonIds } = verified.payload;
    if (lessonIds.length === 0) {
      sendNotFound(res);
      return;
    }

    const rows = await db
      .select({
        id: lessons.id,
        status: lessons.status,
        startsAt: lessons.startsAt,
        durationMinutes: lessons.durationMinutes,
        calendarSequence: lessons.calendarSequence,
        locationName: lessonLocations.name,
        locationAddress: lessonLocations.address,
        locationCity: lessonLocations.city,
        locationState: lessonLocations.state,
        locationZip: lessonLocations.zip,
      })
      .from(lessons)
      .innerJoin(lessonLocations, eq(lessons.locationId, lessonLocations.id))
      .where(inArray(lessons.id, lessonIds));

    const confirmed = rows.filter((row) =>
      (INCLUDABLE_STATUSES as readonly string[]).includes(row.status),
    );
    if (confirmed.length === 0) {
      sendNotFound(res);
      return;
    }

    const swimmerRows = await db
      .select({ lessonId: lessonSwimmers.lessonId, firstName: swimmers.firstName })
      .from(lessonSwimmers)
      .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
      .where(
        inArray(
          lessonSwimmers.lessonId,
          confirmed.map((row) => row.id),
        ),
      );
    const namesByLesson = new Map<string, string[]>();
    for (const row of swimmerRows) {
      const list = namesByLesson.get(row.lessonId) ?? [];
      list.push(row.firstName);
      namesByLesson.set(row.lessonId, list);
    }

    const siteUrl = getEnv().siteUrl;
    const events: IcsEvent[] = confirmed.map((row) => {
      const startsAt = row.startsAt;
      const endsAt = new Date(startsAt.getTime() + row.durationMinutes * 60_000);
      return {
        uid: `${row.id}@${ICS_UID_DOMAIN}`,
        sequence: row.calendarSequence,
        startsAtUtc: startsAt.toISOString(),
        endsAtUtc: endsAt.toISOString(),
        summary: formatLessonSummary(namesByLesson.get(row.id) ?? []),
        location: formatLocation({
          id: "",
          name: row.locationName,
          address: row.locationAddress,
          city: row.locationCity,
          state: row.locationState,
          zip: row.locationZip,
          isHomePool: false,
        }),
        description: `View in Axiom Aquatics: ${buildDeepLink(siteUrl, row.id)}`,
      };
    });

    const built = buildIcsFromEvents({ method: "PUBLISH", events });
    if (!built) {
      sendNotFound(res);
      return;
    }

    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    // `inline` (not `attachment`) so iPhone Safari pops the native "Add
    // All" sheet instead of a download prompt. Desktop browsers still
    // save the file when the user chooses Save As. Filename is a stable
    // "lessons.ics" rather than the builder's method-derived name so
    // the download has a readable label when it does land on disk.
    res.setHeader("Content-Disposition", `inline; filename="lessons.ics"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.send(built.body);
  }),
);

function sendNotFound(res: Response): void {
  // No-store on the error path too — a user whose token just expired or
  // got rotated must see the live state, never a cached 404 from a
  // shared proxy.
  res.setHeader("Cache-Control", "private, no-store");
  res.status(404).type("text/plain").send("This calendar link is no longer valid.");
}
