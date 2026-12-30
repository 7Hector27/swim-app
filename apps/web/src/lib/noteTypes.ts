import type { CoachNoteType } from "@swim-app/shared";

export const NOTE_TYPES: { value: CoachNoteType; label: string }[] = [
  { value: "observation", label: "Observation" },
  { value: "correction", label: "Correction" },
  { value: "drill", label: "Drill" },
  { value: "recommendation", label: "Recommendation" },
];

export function noteTypeLabel(noteType: CoachNoteType): string {
  return NOTE_TYPES.find((option) => option.value === noteType)?.label ?? noteType;
}
