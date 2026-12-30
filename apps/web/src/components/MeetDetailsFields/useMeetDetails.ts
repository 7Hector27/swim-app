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

// Date inputs report years like 0002 while a year is being typed.
const EARLIEST_START_DATE = "2000-01-01";

// State for the meet details form, shared by the new-meet page and the edit
// dialog. A cut set the coach chose stays while it covers the date; otherwise
// the default for that date is used.
export function useMeetDetails(
  { standardSetId: initialSetId, ...initialFields }: MeetDetails,
  initialSets: CutSetOption[],
  startsAutoPicked: boolean,
) {
  const [fields, setFields] = useState(initialFields);
  const [cutSets, setCutSets] = useState(initialSets);
  const [chosenSetId, setChosenSetId] = useState(
    startsAutoPicked ? null : initialSetId,
  );
  const latestRequest = useRef(0);

  const isSetAutoPicked = !cutSets.some((set) => set.id === chosenSetId);
  const details: MeetDetails = {
    ...fields,
    standardSetId:
      isSetAutoPicked || chosenSetId === null
        ? pickDefaultSetId(cutSets)
        : chosenSetId,
  };

  function update(changes: Partial<Omit<MeetDetails, "standardSetId">>): void {
    setFields((current) => ({ ...current, ...changes }));
  }

  async function changeStartDate(startDate: string): Promise<void> {
    setFields((current) => ({
      ...current,
      startDate,
      // One-day meets stay one day; a last day before the first follows it.
      endDate:
        current.endDate === current.startDate || current.endDate < startDate
          ? startDate
          : current.endDate,
    }));

    latestRequest.current += 1;
    const request = latestRequest.current;
    if (startDate < EARLIEST_START_DATE) return;
    const sets = await loadCutSets(startDate).catch(() => null);
    // Ignore a slow answer for a date the coach has since changed.
    if (sets !== null && request === latestRequest.current) setCutSets(sets);
  }

  // Adds the sets for a saved meet's date, keeping its own set as a choice
  // even if that set has since expired.
  const addSets = useCallback((sets: CutSetOption[]): void => {
    setCutSets((current) => [
      ...sets,
      ...current.filter((option) => !sets.some((set) => set.id === option.id)),
    ]);
  }, []);

  return {
    details,
    cutSets,
    isSetAutoPicked,
    update,
    changeStartDate,
    chooseSet: setChosenSetId,
    addSets,
  };
}

export type MeetDetailsState = ReturnType<typeof useMeetDetails>;

// The first thing to fix before saving, or null when the form is ready.
export function meetDetailsError(details: MeetDetails): string | null {
  if (details.name.trim() === "") return "Add a meet name.";
  if (details.startDate < EARLIEST_START_DATE) return "Pick a date.";
  if (details.endDate < details.startDate) {
    return "The last day must be on or after the first day.";
  }
  if (details.standardSetId === "")
    return "No cuts cover this date. Pick another date.";
  return null;
}
