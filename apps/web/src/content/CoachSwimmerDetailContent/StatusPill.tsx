import { STATUS_WORDING, type SkillStatusKind } from "./skillWording";

export const STATUS_TONE: Record<SkillStatusKind, string> = {
  slipped: "bg-danger/15 text-danger",
  holding: "bg-pill-viewer-background text-pill-viewer-text",
  waiting: "bg-pill-manager-background text-pill-manager-text",
};

interface StatusPillProps {
  kind: SkillStatusKind;
}

export default function StatusPill({ kind }: StatusPillProps) {
  const { label, meaning } = STATUS_WORDING[kind];
  return (
    <span
      title={meaning}
      className={`${STATUS_TONE[kind]} inline-flex flex-none items-center rounded-full px-2 py-0.5 text-xs font-bold`}
    >
      {label}
    </span>
  );
}
