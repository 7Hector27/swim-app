// Single source of truth for the family-size lesson label. The server
// stores lesson.type as "private" | "family", but the display we want is
// finer-grained: 1 = "private", 2/3/4 = "N-kid". Keeping this here means
// the ledger row, the lesson detail page, the schedule row, and emails
// all stay in lockstep.

export function lessonTypeLabel(swimmerCount: number): string {
  if (swimmerCount <= 1) return "private";
  return `${swimmerCount}-kid`;
}
