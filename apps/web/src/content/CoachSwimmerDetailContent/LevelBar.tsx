import type { SkillGrade } from "@swim-app/shared";

interface LevelBarProps {
  grade: SkillGrade;
  levelCount: number;
}

// Decorative: always sits next to the level written out.
export default function LevelBar({ grade, levelCount }: LevelBarProps) {
  const filled = typeof grade === "number" ? grade : 0;
  return (
    <span aria-hidden="true" className="inline-flex gap-1">
      {Array.from({ length: levelCount }, (_, index) => (
        <span
          key={index}
          className={`h-1.5 w-5 rounded-full ${index < filled ? "bg-accent" : "bg-surface-soft"}`}
        />
      ))}
    </span>
  );
}
