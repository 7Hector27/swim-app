import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import {
  ageGroupForSwimmer,
  type CutLookup,
  type MeetListItem,
  type ResolvedSet,
  type Sex,
} from "@swim-app/shared";

import { db } from "../db/client";
import { meetEntries, meetSwims, meets, swimmers } from "../db/schema";
import { meetSwimOutcome, type OutcomeSwim } from "./meetSwimOutcome";
import { loadStandards } from "./standards";

type MeetRow = typeof meets.$inferSelect;

export interface MeetListSwim extends OutcomeSwim {
  meetId: string | null;
  swimmerId: string;
  swumOn: string;
  birthDate: string;
  sex: Sex;
}

export interface MeetListStandards {
  setNameById: ReadonlyMap<string, string>;
  resolvedSets: ResolvedSet[];
  cutsBySet: ReadonlyMap<string, CutLookup>;
}

function eventKey(swim: MeetListSwim): string {
  return [
    swim.swimmerId,
    swim.eventDistance,
    swim.eventStroke,
    swim.course,
  ].join("|");
}

// `swims` is every swim by an active swimmer, not only the listed meets':
// each meet's PBs are measured against everything swum before it started.
export function buildMeetList(input: {
  meetRows: readonly MeetRow[];
  swims: readonly MeetListSwim[];
  entries: readonly { meetId: string; swimmerId: string }[];
  standards: MeetListStandards;
}): MeetListItem[] {
  const { meetRows, swims, entries, standards } = input;
  const setById = new Map(standards.resolvedSets.map((set) => [set.id, set]));

  const swimsByMeet = new Map<string, MeetListSwim[]>();
  const swimsByEvent = new Map<string, MeetListSwim[]>();
  for (const swim of swims) {
    if (swim.meetId !== null) {
      swimsByMeet.set(swim.meetId, [
        ...(swimsByMeet.get(swim.meetId) ?? []),
        swim,
      ]);
    }
    if (!swim.isDq && swim.timeHundredths !== null) {
      const key = eventKey(swim);
      swimsByEvent.set(key, [...(swimsByEvent.get(key) ?? []), swim]);
    }
  }

  function bestBefore(swim: MeetListSwim, meet: MeetRow): number | null {
    const times = (swimsByEvent.get(eventKey(swim)) ?? []).flatMap((earlier) =>
      earlier.meetId !== meet.id &&
      earlier.swumOn < meet.startDate &&
      earlier.timeHundredths !== null
        ? [earlier.timeHundredths]
        : [],
    );
    return times.length === 0 ? null : Math.min(...times);
  }

  return meetRows.map((meet) => {
    const meetSwimRows = swimsByMeet.get(meet.id) ?? [];
    const set = setById.get(meet.standardSetId);
    const cuts = standards.cutsBySet.get(meet.standardSetId);
    const outcomes =
      set && cuts
        ? meetSwimRows.map((swim) =>
            meetSwimOutcome({
              swim,
              bestBeforeHundredths: bestBefore(swim, meet),
              ageGroup: ageGroupForSwimmer(swim.birthDate, meet.startDate, set),
              sex: swim.sex,
              set,
              cuts,
            }),
          )
        : [];
    const enteredIds = new Set(meetSwimRows.map((swim) => swim.swimmerId));
    const listedIds = entries
      .filter((entry) => entry.meetId === meet.id)
      .map((entry) => entry.swimmerId);

    return {
      id: meet.id,
      name: meet.name,
      startDate: meet.startDate,
      endDate: meet.endDate,
      course: meet.course,
      standardSetId: meet.standardSetId,
      standardSetName: standards.setNameById.get(meet.standardSetId) ?? "",
      swimCount: meetSwimRows.length,
      pbCount: outcomes.filter((outcome) => outcome.isPbAtThisMeet).length,
      newCutCount: outcomes.filter((outcome) => outcome.isNewCut).length,
      dqCount: meetSwimRows.filter((swim) => swim.isDq).length,
      swimmerCount: new Set([...enteredIds, ...listedIds]).size,
      enteredCount: enteredIds.size,
      createdAt: meet.createdAt.toISOString(),
      updatedAt: meet.updatedAt.toISOString(),
    };
  });
}

export async function loadMeetList(): Promise<MeetListItem[]> {
  const meetRows = await db.select().from(meets).orderBy(asc(meets.startDate));
  if (meetRows.length === 0) return [];

  const setIds = [...new Set(meetRows.map((meet) => meet.standardSetId))];
  const [swims, entries, standards] = await Promise.all([
    db
      .select({
        meetId: meetSwims.meetId,
        swimmerId: meetSwims.swimmerId,
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: meetSwims.timeHundredths,
        isDq: meetSwims.isDq,
        swumOn: meetSwims.swumOn,
        birthDate: swimmers.birthDate,
        sex: swimmers.sex,
      })
      .from(meetSwims)
      .innerJoin(swimmers, eq(swimmers.id, meetSwims.swimmerId))
      // Old practice rows never count toward a PB.
      .where(and(eq(meetSwims.swimType, "meet"), isNull(swimmers.archivedAt))),
    db
      .select({ meetId: meetEntries.meetId, swimmerId: meetEntries.swimmerId })
      .from(meetEntries)
      .innerJoin(swimmers, eq(swimmers.id, meetEntries.swimmerId))
      .where(
        and(
          inArray(
            meetEntries.meetId,
            meetRows.map((meet) => meet.id),
          ),
          isNull(swimmers.archivedAt),
        ),
      ),
    loadStandards(setIds),
  ]);

  return buildMeetList({
    meetRows,
    swims,
    entries,
    standards: {
      setNameById: new Map(standards.setRows.map((set) => [set.id, set.name])),
      resolvedSets: standards.resolvedSets,
      cutsBySet: standards.cutsBySetLookup,
    },
  });
}
