import { db } from "../db/client";
import { availabilityConfig, poolClosures, poolClosuresYearly } from "../db/schema";
import type { DefaultHours } from "./effectiveHours";

function toHHMM(time: string): string {
  return time.slice(0, 5);
}

export async function fetchAvailabilityDefaults(): Promise<DefaultHours | null> {
  const rows = await db.select().from(availabilityConfig).limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    defaultTeachesDays: row.defaultTeachesDays,
    defaultStartTime: toHHMM(row.defaultStartTime),
    defaultEndTime: toHHMM(row.defaultEndTime),
  };
}

export interface PoolClosureForSlots {
  locationId: string;
  startDate: string;
  endDate: string;
  note: string | null;
}

// Loader for every slot-engine call site. Pool closures are low-cardinality
// (dozens of rows at most) so fetching the full set and filtering in-process
// is cheaper than joining per lookup.
//
// Pass `tx` on booking/reschedule write paths so the closure read sees the
// same transactional snapshot as the slot recheck; read-only callers (slot
// listing, schedule GETs) use the default `db` and don't need a transaction.
export async function fetchPoolClosures(
  conn: Pick<typeof db, "select"> = db,
): Promise<PoolClosureForSlots[]> {
  const rows = await conn.select().from(poolClosures);
  return rows.map((row) => ({
    locationId: row.locationId,
    startDate: row.startDate,
    endDate: row.endDate,
    note: row.note,
  }));
}

export function selectClosuresForLocation(
  closures: PoolClosureForSlots[],
  locationId: string,
): { startDate: string; endDate: string }[] {
  return closures
    .filter((closure) => closure.locationId === locationId)
    .map((closure) => ({ startDate: closure.startDate, endDate: closure.endDate }));
}

export interface PoolClosureYearlyForSlots {
  locationId: string;
  startMonth: number;
  startDay: number;
  endMonth: number;
  endDay: number;
  note: string | null;
}

// Companion loader for the recurring closure table. Same reasoning as
// the one-off closure loader: dozens of rows at most, cheaper to fetch
// the full set and filter in process than to join per lookup.
export async function fetchPoolClosuresYearly(
  conn: Pick<typeof db, "select"> = db,
): Promise<PoolClosureYearlyForSlots[]> {
  const rows = await conn.select().from(poolClosuresYearly);
  return rows.map((row) => ({
    locationId: row.locationId,
    startMonth: row.startMonth,
    startDay: row.startDay,
    endMonth: row.endMonth,
    endDay: row.endDay,
    note: row.note,
  }));
}

export function selectYearlyClosuresForLocation(
  yearlyClosures: PoolClosureYearlyForSlots[],
  locationId: string,
): { startMonth: number; startDay: number; endMonth: number; endDay: number }[] {
  return yearlyClosures
    .filter((closure) => closure.locationId === locationId)
    .map((closure) => ({
      startMonth: closure.startMonth,
      startDay: closure.startDay,
      endMonth: closure.endMonth,
      endDay: closure.endDay,
    }));
}
