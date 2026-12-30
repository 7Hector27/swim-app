import {
  formatSwimTime,
  type MeetSwimResponse,
  type SwimStroke,
} from "@swim-app/shared";

import { eventName } from "@/lib/swimLabels";

import type { SaveSwimmerBatchInput } from "./actions";

export interface SwimEvent {
  eventDistance: number;
  eventStroke: SwimStroke;
}

// One line on the form. `event` is null until the coach picks one, and `saved`
// is null until the swim exists on the server.
export interface EventRow {
  clientId: string;
  event: SwimEvent | null;
  // Null when empty, or for a DQ with no measured time.
  timeHundredths: number | null;
  isDq: boolean;
  saved:
    | ({
        swimId: string;
        timeHundredths: number | null;
        isDq: boolean;
      } & SwimEvent)
    | null;
}

export interface SwimmerDraft {
  rows: EventRow[];
  // Saved swims the coach removed. They're deleted on save.
  removedSwimIds: string[];
}

export function newRow(event: SwimEvent | null): EventRow {
  return {
    clientId: crypto.randomUUID(),
    event,
    timeHundredths: null,
    isDq: false,
    saved: null,
  };
}

export function draftFromSwims(
  swims: readonly MeetSwimResponse[],
): SwimmerDraft {
  return {
    rows: swims.map((swim) => {
      const event = {
        eventDistance: swim.eventDistance,
        eventStroke: swim.eventStroke,
      };
      return {
        clientId: swim.id,
        event,
        timeHundredths: swim.timeHundredths,
        isDq: swim.isDq,
        saved: {
          ...event,
          swimId: swim.id,
          timeHundredths: swim.timeHundredths,
          isDq: swim.isDq,
        },
      };
    }),
    removedSwimIds: [],
  };
}

function isEventChanged(row: EventRow): boolean {
  return (
    row.saved !== null &&
    (row.event?.eventDistance !== row.saved.eventDistance ||
      row.event?.eventStroke !== row.saved.eventStroke)
  );
}

export function isRowChanged(row: EventRow): boolean {
  return (
    row.saved === null ||
    isEventChanged(row) ||
    row.timeHundredths !== row.saved.timeHundredths ||
    row.isDq !== row.saved.isDq
  );
}

export function hasUnsavedChanges(draft: SwimmerDraft): boolean {
  return draft.removedSwimIds.length > 0 || draft.rows.some(isRowChanged);
}

export function removeRow(draft: SwimmerDraft, clientId: string): SwimmerDraft {
  const row = draft.rows.find((candidate) => candidate.clientId === clientId);
  if (!row) return draft;
  return {
    rows: draft.rows.filter((candidate) => candidate !== row),
    removedSwimIds:
      row.saved === null
        ? draft.removedSwimIds
        : [...draft.removedSwimIds, row.saved.swimId],
  };
}

export type SaveChanges = Pick<
  SaveSwimmerBatchInput,
  "creates" | "patches" | "deletes"
>;

// What to send to the server, or what to fix first.
export function buildSaveChanges(
  draft: SwimmerDraft,
  course: SaveSwimmerBatchInput["creates"][number]["course"],
): { ok: true; changes: SaveChanges } | { ok: false; message: string } {
  const changes: SaveChanges = {
    creates: [],
    patches: [],
    deletes: [...draft.removedSwimIds],
  };
  for (const row of draft.rows) {
    if (row.event === null)
      return { ok: false, message: "Pick an event for every row." };
    if (!row.isDq && row.timeHundredths === null) {
      return {
        ok: false,
        message: `Enter a time for ${eventName(row.event)} or mark it DQ.`,
      };
    }
    const timeString =
      row.timeHundredths === null
        ? undefined
        : formatSwimTime(row.timeHundredths);
    // A save can't blank a stored time, so a DQ whose time was cleared is
    // replaced with a new one. Both happen in the same transaction.
    const isTimeCleared =
      row.saved !== null &&
      row.saved.timeHundredths !== null &&
      timeString === undefined;
    if (row.saved !== null && isTimeCleared)
      changes.deletes.push(row.saved.swimId);
    if (row.saved === null || isTimeCleared) {
      changes.creates.push({
        ...row.event,
        course,
        timeString,
        isDq: row.isDq,
      });
    } else if (isRowChanged(row)) {
      changes.patches.push({
        swimId: row.saved.swimId,
        timeString,
        isDq: row.isDq,
        ...(isEventChanged(row) && row.event),
      });
    }
  }
  return { ok: true, changes };
}

// Who to open after `currentId`: the next swimmer down the list without
// times, wrapping back to the top.
export function nextSwimmerId(
  orderedIds: readonly string[],
  needsTimes: (swimmerId: string) => boolean,
  currentId: string | null,
): string | null {
  const currentIndex = currentId === null ? -1 : orderedIds.indexOf(currentId);
  const afterThenBefore = [
    ...orderedIds.slice(currentIndex + 1),
    ...orderedIds.slice(0, Math.max(currentIndex, 0)),
  ];
  return afterThenBefore.find(needsTimes) ?? null;
}
