import { useCallback, useRef, useState } from "react";
import type { Course, StandardSetSummary } from "@swim-app/shared";

import { loadCutSets } from "@/lib/actions/cutSets";

export interface MeetDetails {
  name: string;
  startDate: string;
  endDate: string;
  course: Course;
  standardSetId: string;
}

export type CutSetOption = Pick<StandardSetSummary, "id" | "key" | "name"> & {
  validTo: string | null;
};

const DEFAULT_SET_KEY = "usa-swimming";

export function pickDefaultSetId(sets: readonly CutSetOption[]): string {
  return (sets.find((set) => set.key === DEFAULT_SET_KEY) ?? sets[0])?.id ?? "";
}

// State for the meet details form, shared by the new-meet page and the edit
// dialog. The cut set follows the date until the coach picks one.
export function useMeetDetails(
  initial: MeetDetails,
  initialSets: CutSetOption[],
  startsAutoPicked: boolean,
) {
  const [details, setDetails] = useState(initial);
  const [cutSets, setCutSets] = useState(initialSets);
  const [isSetAutoPicked, setIsSetAutoPicked] = useState(startsAutoPicked);
  const latestRequest = useRef(0);

  function update(changes: Partial<MeetDetails>): void {
    setDetails((current) => ({ ...current, ...changes }));
  }

  async function changeStartDate(startDate: string): Promise<void> {
    setDetails((current) => ({
      ...current,
      startDate,
      // One-day meets stay one day; a last day before the first follows it.
      endDate:
        current.endDate === current.startDate || current.endDate < startDate
          ? startDate
          : current.endDate,
    }));
    if (startDate === "") return;

    latestRequest.current += 1;
    const request = latestRequest.current;
    const sets = await loadCutSets(startDate).catch(() => null);
    // Ignore a slow answer for a date the coach has since changed.
    if (sets === null || request !== latestRequest.current) return;
    setCutSets(sets);
    if (sets.some((set) => set.id === details.standardSetId)) return;
    setIsSetAutoPicked(true);
    update({ standardSetId: pickDefaultSetId(sets) });
  }

  // Adds the sets for a saved meet's date, keeping its own set as a choice
  // even if that set has since expired.
  const addSets = useCallback((sets: CutSetOption[]): void => {
    setCutSets((current) => [
      ...sets,
      ...current.filter((option) => !sets.some((set) => set.id === option.id)),
    ]);
  }, []);

  function chooseSet(standardSetId: string): void {
    setIsSetAutoPicked(false);
    update({ standardSetId });
  }

  return { details, cutSets, isSetAutoPicked, update, changeStartDate, chooseSet, addSets };
}

export type MeetDetailsState = ReturnType<typeof useMeetDetails>;

// The first thing to fix before saving, or null when the form is ready.
export function meetDetailsError(details: MeetDetails): string | null {
  if (details.name.trim() === "") return "Add a meet name.";
  if (details.startDate === "") return "Pick a date.";
  if (details.endDate < details.startDate) {
    return "The last day must be on or after the first day.";
  }
  if (details.standardSetId === "") return "No cuts cover this date. Pick another date.";
  return null;
}
