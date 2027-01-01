import { inArray } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import type * as schema from "../../db/schema";
import { lessonLocations } from "../../db/schema";
import type { LessonEmailLocation } from "./types";

type Tx = PostgresJsDatabase<typeof schema>;

// Lessons booked together can be moved one by one, so a batch email looks up
// each lesson's own pool. Throws if one is missing.
export async function loadEmailLocations(
  tx: Tx,
  locationIds: string[],
): Promise<(locationId: string) => LessonEmailLocation> {
  const rows = await tx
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
    .where(inArray(lessonLocations.id, Array.from(new Set(locationIds))));
  const byId = new Map(
    rows.map(({ householdId, ...location }) => [
      location.id,
      { ...location, isHomePool: householdId !== null },
    ]),
  );
  return (locationId) => {
    const location = byId.get(locationId);
    if (!location) throw new Error(`loadEmailLocations: pool ${locationId} not found`);
    return location;
  };
}
