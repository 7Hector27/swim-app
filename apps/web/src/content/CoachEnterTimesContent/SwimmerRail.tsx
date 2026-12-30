import { useEffect, useRef } from "react";
import type { CoachSwimmer } from "@swim-app/shared";

interface SwimmerRailProps {
  swimmers: CoachSwimmer[];
  swimCounts: ReadonlyMap<string, number>;
  activeId: string | null;
  canAdd: boolean;
  onSelect: (swimmerId: string) => void;
  onAdd: () => void;
}

function StatusDot({
  isDone,
  isActive,
}: {
  isDone: boolean;
  isActive: boolean;
}) {
  if (isDone) {
    return (
      <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-success text-surface-raised">
        <svg
          width="12"
          height="10"
          viewBox="0 0 12 10"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M1.5 5.5l3 3 6-7"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="sr-only">Done:</span>
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`h-6 w-6 flex-none rounded-full border-2 ${
        isActive ? "border-accent bg-accent" : "border-border"
      }`}
    />
  );
}

// A list beside the form on desktop, a swipe row above it on phones.
export default function SwimmerRail({
  swimmers,
  swimCounts,
  activeId,
  canAdd,
  onSelect,
  onAdd,
}: SwimmerRailProps) {
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [activeId]);

  const doneCount = swimmers.filter((swimmer) =>
    swimCounts.has(swimmer.id),
  ).length;

  return (
    <nav
      aria-label="Swimmers"
      className="desktop:rounded-card desktop:border desktop:border-border desktop:bg-surface-raised desktop:p-2.5"
    >
      <div className="hidden items-baseline justify-between gap-3 px-1.5 pt-1 pb-2 desktop:flex">
        <h2 className="font-body text-sm font-bold text-text">Swimmers</h2>
        <p className="text-xs text-text-secondary">
          {doneCount} of {swimmers.length} done
        </p>
      </div>
      <ul className="relative -mx-(--page-padding) flex gap-1 overflow-x-auto px-(--page-padding) [scrollbar-width:none] desktop:mx-0 desktop:max-h-[34rem] desktop:flex-col desktop:overflow-x-visible desktop:overflow-y-auto desktop:px-0">
        {swimmers.map((swimmer) => {
          const isActive = swimmer.id === activeId;
          const swimCount = swimCounts.get(swimmer.id) ?? 0;
          return (
            <li key={swimmer.id} className="flex-none">
              <button
                ref={isActive ? activeRef : undefined}
                type="button"
                aria-current={isActive ? "true" : undefined}
                onClick={() => onSelect(swimmer.id)}
                className={`flex min-h-12 w-full items-center gap-2.5 rounded-xl px-3 text-left whitespace-nowrap text-text desktop:whitespace-normal ${
                  isActive
                    ? "bg-pill-manager-background font-bold"
                    : "font-semibold"
                }`}
              >
                <StatusDot isDone={swimCount > 0} isActive={isActive} />
                <span className="min-w-0 flex-1 text-sm">
                  {swimmer.firstName} {swimmer.lastName}
                </span>
                {swimCount > 0 && (
                  <span className="hidden flex-none text-xs font-normal text-text-secondary desktop:inline">
                    {swimCount} {swimCount === 1 ? "swim" : "swims"}
                  </span>
                )}
              </button>
            </li>
          );
        })}
        {canAdd && (
          <li className="flex-none">
            <button
              type="button"
              onClick={onAdd}
              className="min-h-12 px-3 text-sm font-bold whitespace-nowrap text-link"
            >
              + Add swimmer
            </button>
          </li>
        )}
      </ul>
    </nav>
  );
}
