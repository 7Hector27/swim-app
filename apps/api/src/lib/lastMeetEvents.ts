import { and, eq, inArray, lt } from "drizzle-orm";
import type { PbsBeforeMeetRow } from "@swim-app/shared";

import { db } from "../db/client";
import { meetSwims, meets } from "../db/schema";

type LastMeetEvent = PbsBeforeMeetRow["lastMeetEvents"][number];

export interface DatedMeetEvent extends LastMeetEvent {
  swimmerId: string;
  meetId: string;
  meetStartDate: string;
}

// Each swimmer's events at their most recent meet. Repeats (heat and final)
// collapse to one.
export function lastMeetEventsBySwimmer(
  rows: readonly DatedMeetEvent[],
): Map<string, LastMeetEvent[]> {
  const latest = new Map<string, DatedMeetEvent>();
  for (const row of rows) {
    const current = latest.get(row.swimmerId);
    if (!current || row.meetStartDate > current.meetStartDate)
      latest.set(row.swimmerId, row);
  }

  const events = new Map<string, LastMeetEvent[]>();
  for (const row of rows) {
    if (latest.get(row.swimmerId)?.meetId !== row.meetId) continue;
    const list = events.get(row.swimmerId) ?? [];
    const alreadyListed = list.some(
      (event) =>
        event.eventDistance === row.eventDistance &&
        event.eventStroke === row.eventStroke,
    );
    if (!alreadyListed) {
      list.push({
        eventDistance: row.eventDistance,
        eventStroke: row.eventStroke,
      });
    }
    events.set(row.swimmerId, list);
  }
  return events;
}

export async function loadLastMeetEvents(
  swimmerIds: string[],
  beforeDate: string,
): Promise<Map<string, LastMeetEvent[]>> {
  if (swimmerIds.length === 0) return new Map();
  const rows = await db
    .select({
      swimmerId: meetSwims.swimmerId,
      meetId: meets.id,
      meetStartDate: meets.startDate,
      eventDistance: meetSwims.eventDistance,
      eventStroke: meetSwims.eventStroke,
    })
    .from(meetSwims)
    .innerJoin(meets, eq(meets.id, meetSwims.meetId))
    .where(
      and(
        inArray(meetSwims.swimmerId, swimmerIds),
        lt(meets.startDate, beforeDate),
      ),
    )
    .orderBy(meetSwims.eventDistance, meetSwims.eventStroke);
  return lastMeetEventsBySwimmer(rows);
}
