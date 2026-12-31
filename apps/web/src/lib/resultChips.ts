import type { MeetListItem } from "@swim-app/shared";

import type { StatChipTone } from "@/components/StatChip/StatChip";

export interface ResultChip {
  tone: StatChipTone;
  label: string;
}

export function counted(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

// "2 PBs", "1 new cut", "1 first swim". Used for a whole meet and for one
// swimmer at it. Zero counts are left out.
export function resultChips(
  counts: Pick<MeetListItem, "pbCount" | "newCutCount" | "firstSwimCount">,
): ResultChip[] {
  const chips: {
    count: number;
    tone: StatChipTone;
    names: [string, string];
  }[] = [
    { count: counts.pbCount, tone: "pb", names: ["PB", "PBs"] },
    {
      count: counts.newCutCount,
      tone: "cut",
      names: ["new cut", "new cuts"],
    },
    {
      count: counts.firstSwimCount,
      tone: "neutral",
      names: ["first swim", "first swims"],
    },
  ];
  return chips
    .filter(({ count }) => count > 0)
    .map(({ count, tone, names: [one, many] }) => ({
      tone,
      label: counted(count, one, many),
    }));
}
