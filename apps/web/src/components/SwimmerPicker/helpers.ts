import type { CoachSwimmer } from "@swim-app/shared";

export type PickerSwimmer = Pick<
  CoachSwimmer,
  "id" | "firstName" | "lastName" | "sex" | "birthMonthYear"
>;

// Leaves family and lesson details on the server.
export function toPickerSwimmer(swimmer: CoachSwimmer): PickerSwimmer {
  const { id, firstName, lastName, sex, birthMonthYear } = swimmer;
  return { id, firstName, lastName, sex, birthMonthYear };
}

// Locked swimmers, then the ones in `firstIds`, then the rest, each alphabetical
// by last name. Narrowed to a name search.
export function swimmersInOrder(
  swimmers: readonly PickerSwimmer[],
  query: string,
  lockedIds: ReadonlySet<string> = new Set(),
  firstIds: readonly string[] = [],
): PickerSwimmer[] {
  const words = query.trim().toLowerCase();
  function sectionOf(swimmer: PickerSwimmer): number {
    if (lockedIds.has(swimmer.id)) return 0;
    return firstIds.includes(swimmer.id) ? 1 : 2;
  }
  return swimmers
    .filter((swimmer) =>
      `${swimmer.firstName} ${swimmer.lastName}`.toLowerCase().includes(words),
    )
    .sort(
      (left, right) =>
        sectionOf(left) - sectionOf(right) ||
        left.lastName.localeCompare(right.lastName) ||
        left.firstName.localeCompare(right.firstName),
    );
}

// Adds everyone in the group, or removes them when they're all picked already.
// Locked swimmers always stay picked.
export function toggleGroup(
  selectedIds: ReadonlySet<string>,
  groupIds: readonly string[],
  lockedIds: ReadonlySet<string> = new Set(),
): Set<string> {
  const next = new Set(selectedIds);
  const isFullyPicked = groupIds.every((swimmerId) =>
    selectedIds.has(swimmerId),
  );
  for (const swimmerId of groupIds) {
    if (!isFullyPicked) next.add(swimmerId);
    else if (!lockedIds.has(swimmerId)) next.delete(swimmerId);
  }
  return next;
}
