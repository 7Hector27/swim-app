import { labelSkills, type CategoriesResponse } from "@swim-app/shared";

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

// Skills grouped by category for the note form and notebook, with repeated
// names told apart by their stroke.
export function buildSkillGroups(categories: CategoriesResponse): BuildSkillGroupsResult {
  const labels = labelSkills(categories.flatMap((category) => category.skills));
  const groups: SkillGroup[] = categories.map((category) => ({
    categoryId: category.id,
    categoryName: category.name,
    skills: category.skills.map((skill) => ({
      id: skill.id,
      label: labels.get(skill.id) ?? skill.name,
    })),
  }));
  return { labels, groups };
}
