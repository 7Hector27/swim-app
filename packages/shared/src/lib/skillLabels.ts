import type { Stroke } from "../schemas/skills";

const STROKE_LABELS: Record<Stroke, string> = {
  free: "Freestyle",
  back: "Backstroke",
  breast: "Breaststroke",
  fly: "Butterfly",
};

export interface NamedSkill {
  id: string;
  name: string;
  stroke: Stroke | null;
}

// Several skills share a name across strokes ("Breakout" is in all four). Those
// get the stroke in parentheses; every other skill keeps its plain name.
export function labelSkills(skills: NamedSkill[]): Map<string, string> {
  const nameCounts = new Map<string, number>();
  for (const skill of skills) {
    nameCounts.set(skill.name, (nameCounts.get(skill.name) ?? 0) + 1);
  }
  return new Map(
    skills.map((skill) => {
      const isRepeated = (nameCounts.get(skill.name) ?? 0) > 1;
      return [
        skill.id,
        isRepeated && skill.stroke !== null
          ? `${skill.name} (${STROKE_LABELS[skill.stroke]})`
          : skill.name,
      ];
    }),
  );
}
