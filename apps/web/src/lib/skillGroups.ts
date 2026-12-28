import type { CategoriesResponse, Stroke } from "@swim-app/shared";

// Per-stroke skills share names across the catalog (e.g. "Breath timing"
// lives in Freestyle, Backstroke, and Breaststroke). A flat select list
// shows the same visible label two or three times with no context, so
// any repeated name is disambiguated with the stroke in parentheses.
// Used by the Swimmer Timeline skill selector / filter chip and by the
// Add Note form's skill select so both surfaces read the same label.
const STROKE_LABELS: Record<Stroke, string> = {
  free: "Freestyle",
  back: "Backstroke",
  breast: "Breaststroke",
  fly: "Butterfly",
};

export interface SkillOption {
  id: string;
  label: string;
}

export interface SkillGroup {
  categoryId: string;
  categoryName: string;
  skills: SkillOption[];
}

export interface BuildSkillGroupsResult {
  labels: Map<string, string>;
  groups: SkillGroup[];
}

export function buildSkillGroups(categories: CategoriesResponse): BuildSkillGroupsResult {
  const nameCounts = new Map<string, number>();
  for (const category of categories) {
    for (const skill of category.skills) {
      nameCounts.set(skill.name, (nameCounts.get(skill.name) ?? 0) + 1);
    }
  }
  const labels = new Map<string, string>();
  const groups: SkillGroup[] = categories.map((category) => ({
    categoryId: category.id,
    categoryName: category.name,
    skills: category.skills.map((skill) => {
      const needsStroke = (nameCounts.get(skill.name) ?? 0) > 1 && skill.stroke !== null;
      const label = needsStroke
        ? `${skill.name} (${STROKE_LABELS[skill.stroke as Stroke]})`
        : skill.name;
      labels.set(skill.id, label);
      return { id: skill.id, label };
    }),
  }));
  return { labels, groups };
}
