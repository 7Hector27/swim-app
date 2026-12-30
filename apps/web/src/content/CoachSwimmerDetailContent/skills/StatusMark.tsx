import { STATUS_ORDER, STATUS_WORDING, type SkillStatusKind } from "../skillWording";

// Each status has its own shape, so color is never the only difference.
const STATUS_MARK: Record<SkillStatusKind, string> = {
  slipped: "rounded-full bg-danger",
  holding: "rounded-[1px] bg-text-secondary",
  waiting: "rounded-full border-2 border-accent",
};

export default function StatusMark({ kind }: { kind: SkillStatusKind }) {
  return (
    <span
      title={STATUS_WORDING[kind].meaning}
      className={`${STATUS_MARK[kind]} inline-block h-2 w-2 flex-none`}
    >
      <span className="sr-only">{STATUS_WORDING[kind].label}</span>
    </span>
  );
}

// Goes inside a wrapping flex row.
export function StatusLegend() {
  return STATUS_ORDER.map((kind) => (
    <span key={kind} className="inline-flex items-center gap-1.5">
      <i aria-hidden="true" className={`${STATUS_MARK[kind]} h-2 w-2`} />
      {STATUS_WORDING[kind].label}
    </span>
  ));
}
