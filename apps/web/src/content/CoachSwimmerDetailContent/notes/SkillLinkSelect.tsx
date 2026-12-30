import type { SkillGroup } from "@/lib/skillGroups";
import { SwimmerIcon } from "../icons";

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
    <label className="relative inline-flex min-w-0 items-center rounded-full border border-border bg-surface-raised text-sm font-bold text-heading has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus-ring">
      <span className="sr-only">Link a skill (optional)</span>
      <span className="pointer-events-none absolute left-4 text-accent">
        <SwimmerIcon name="link" size={14} />
      </span>
      <select
        name="skillId"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className={`min-h-11 max-w-52 appearance-none truncate bg-transparent pr-4 pl-10 font-bold outline-none ${value === "" ? "w-36" : ""}`}
      >
        <option value="" className="bg-surface-raised text-text">
          {value === "" ? "Link a skill" : "No skill"}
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
