import type { SkillGroup } from "@/lib/skillGroups";
import { PRESS } from "../cardStyles";

interface SkillLinkSelectProps {
  skillGroups: SkillGroup[];
  value: string;
  onChange: (skillId: string) => void;
  disabled: boolean;
}

export default function SkillLinkSelect({
  skillGroups,
  value,
  onChange,
  disabled,
}: SkillLinkSelectProps) {
  return (
    <label
      className={`${PRESS} relative inline-flex min-w-0 items-center rounded-full border border-border text-sm font-bold text-heading has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus-ring`}
    >
      <span className="sr-only">Link a skill (optional)</span>
      <select
        name="skillId"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className="field-sizing-content min-h-11 max-w-52 appearance-none truncate bg-transparent px-4 font-bold outline-none"
      >
        <option value="" className="bg-surface-raised text-text">
          {value === "" ? "+ Skill" : "No skill"}
        </option>
        {skillGroups.map((group) => (
          <optgroup
            key={group.categoryId}
            label={group.categoryName}
            className="bg-surface-raised text-text"
          >
            {group.skills.map((skill) => (
              <option key={skill.id} value={skill.id}>
                {skill.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
