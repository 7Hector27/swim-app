import type { CoachSwimmer } from "@swim-app/shared";

// Alphabetical by last name, narrowed to a name search.
export function swimmersInOrder(
  swimmers: readonly CoachSwimmer[],
  query: string,
): CoachSwimmer[] {
  const words = query.trim().toLowerCase();
  return swimmers
    .filter((swimmer) =>
      `${swimmer.firstName} ${swimmer.lastName}`.toLowerCase().includes(words),
    )
    .sort(
      (left, right) =>
        left.lastName.localeCompare(right.lastName) ||
        left.firstName.localeCompare(right.firstName),
    );
}

// Adds everyone in the group, or removes them when they're all picked already.
export function toggleGroup(
  selectedIds: ReadonlySet<string>,
  groupIds: readonly string[],
): Set<string> {
  const next = new Set(selectedIds);
  const isFullyPicked = groupIds.every((swimmerId) =>
    selectedIds.has(swimmerId),
  );
  for (const swimmerId of groupIds) {
    if (isFullyPicked) next.delete(swimmerId);
    else next.add(swimmerId);
  }
  return next;
}
