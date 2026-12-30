import type { MeetListItem } from "@swim-app/shared";

export interface MeetStatChip {
  tone: "neutral" | "pb" | "cut" | "dq";
  label: string;
}

function counted(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

// Zero counts are left out, except that a meet with no swims says so.
export function meetStatChips(meet: MeetListItem): MeetStatChip[] {
  if (meet.swimCount === 0) return [{ tone: "neutral", label: "No times yet" }];
  const chips: MeetStatChip[] = [
    { tone: "neutral", label: counted(meet.swimCount, "swim", "swims") },
  ];
  if (meet.pbCount > 0)
    chips.push({ tone: "pb", label: counted(meet.pbCount, "PB", "PBs") });
  if (meet.newCutCount > 0) {
    chips.push({
      tone: "cut",
      label: counted(meet.newCutCount, "new cut", "new cuts"),
    });
  }
  if (meet.dqCount > 0)
    chips.push({ tone: "dq", label: counted(meet.dqCount, "DQ", "DQs") });
  return chips;
}

export function newestFirst(meets: readonly MeetListItem[]): MeetListItem[] {
  return [...meets].sort((left, right) =>
    right.startDate.localeCompare(left.startDate),
  );
}

// The latest meet that has started and still has swimmers without a time.
export function meetNeedingTimes(
  meets: readonly MeetListItem[],
  todayIso: string,
): MeetListItem | null {
  return (
    newestFirst(meets).find(
      (meet) =>
        meet.startDate <= todayIso && meet.enteredCount < meet.swimmerCount,
    ) ?? null
  );
}

// The meet in the "Times needed" card isn't repeated below it, unless the
// coach searches for it.
export function listedMeets(
  meets: readonly MeetListItem[],
  highlighted: MeetListItem | null,
  query: string,
): MeetListItem[] {
  const words = query.trim().toLowerCase();
  if (words === "")
    return newestFirst(meets).filter((meet) => meet.id !== highlighted?.id);
  return newestFirst(meets).filter((meet) =>
    meet.name.toLowerCase().includes(words),
  );
}
