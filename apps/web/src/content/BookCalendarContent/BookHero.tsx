import type { BookingMode } from "./batchHelpers";

interface BookHeroTabsVisible {
  showTabs?: true;
  mode: BookingMode;
  onChange: (mode: BookingMode) => void;
}

interface BookHeroTabsHidden {
  showTabs: false;
  mode?: never;
  onChange?: never;
}

type Props = BookHeroTabsVisible | BookHeroTabsHidden;

export default function BookHero(props: Props) {
  const { showTabs = true } = props;

  return (
    <section
      aria-labelledby="book-hero-title"
      className="bg-section text-text-on-section px-page pt-6 pb-14 tablet:pt-10 tablet:pb-20 desktop:pt-10 desktop:pb-24"
    >
      <div className="mx-auto max-w-content">
        <h1
          id="book-hero-title"
          className="font-heading text-[1.75rem] leading-[1.1] tablet:text-[2.25rem] desktop:text-[2.5rem]"
        >
          Book a lesson.
        </h1>
        {showTabs && (
          <HeroTabs
            mode={(props as BookHeroTabsVisible).mode}
            onChange={(props as BookHeroTabsVisible).onChange}
          />
        )}
      </div>
    </section>
  );
}

const TAB_BASE =
  "flex-1 inline-flex items-center justify-center h-11 rounded-button text-sm font-bold" +
  " transition-[background-color,color] duration-[160ms] [transition-timing-function:var(--ease-out)]" +
  " motion-reduce:transition-none active:scale-[0.97] motion-reduce:transform-none";

interface HeroTabsProps {
  mode: BookingMode;
  onChange: (mode: BookingMode) => void;
}

function HeroTabs({ mode, onChange }: HeroTabsProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Booking mode"
      data-testid="mode-switch"
      className="mt-3.5 flex gap-1 p-1 rounded-button bg-white/10 desktop:max-w-[440px]"
    >
      <HeroTab
        label="Single"
        testId="mode-single"
        active={mode === "single"}
        onClick={() => onChange("single")}
      />
      <HeroTab
        label="Multiple dates"
        testId="mode-multiple"
        active={mode === "multiple"}
        onClick={() => onChange("multiple")}
      />
      <HeroTab
        label="Recurring"
        testId="mode-recurring"
        active={mode === "recurring"}
        onClick={() => onChange("recurring")}
      />
    </div>
  );
}

interface HeroTabProps {
  label: string;
  testId: string;
  active: boolean;
  onClick: () => void;
}

function HeroTab({ label, testId, active, onClick }: HeroTabProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      data-testid={testId}
      onClick={onClick}
      className={
        active
          ? `${TAB_BASE} bg-text-on-section text-section`
          : `${TAB_BASE} text-text-secondary-on-section`
      }
    >
      {label}
    </button>
  );
}
