// Returns the id of the season whose [startDate, endDate] range contains
// today, with a latest-start tie-break if two seasons overlap. Both
// endpoints are inclusive — a season is still active on its last day.
//
// The old implementation only compared `startDate`, which left an
// already-ended season flagged current until the next one started. Any
// consumer that cares about whether today is still inside the range must
// see `null` once the season ends — in particular the coach Seasons
// endpoints and the hero meta on /coach/availability.
export function findActiveSeasonId(
  seasons: readonly { id: string; startDate: string; endDate: string }[],
  today: string,
): string | null {
  let activeId: string | null = null;
  let activeStart = "";
  for (const season of seasons) {
    if (season.startDate <= today && today <= season.endDate) {
      if (season.startDate > activeStart) {
        activeStart = season.startDate;
        activeId = season.id;
      }
    }
  }
  return activeId;
}
