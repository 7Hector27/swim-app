// Single source of truth for the family-size lesson label. The server
// stores lesson.type as "private" | "family", but the display we want is
// finer-grained: 1 = "private", 2 = "semi-private", 3+ = "N swimmers"
// (which reads better than "family" once the count is 3 or 4). Keeping
// this here means the ledger row, the lesson detail page, the schedule
// row, and emails all stay in lockstep.

export function lessonTypeLabel(swimmerCount: number): string {
  if (swimmerCount <= 1) return "private";
  if (swimmerCount === 2) return "semi-private";
  return `${swimmerCount} swimmers`;
}
