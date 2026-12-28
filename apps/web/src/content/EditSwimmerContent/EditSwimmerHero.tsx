import type { ParentSwimmer } from "@swim-app/shared";

import SwimmerFormHero from "@/components/SwimmerFormHero";
import { paletteFor } from "@/lib/avatarPalette";

interface EditSwimmerHeroProps {
  swimmer: ParentSwimmer;
  colorIndex: number;
  age: number;
}

export default function EditSwimmerHero({ swimmer, colorIndex, age }: EditSwimmerHeroProps) {
  const palette = paletteFor(colorIndex);
  const initial = swimmer.firstName[0]?.toUpperCase() ?? "";

  return (
    <SwimmerFormHero
      backHref={`/dashboard/swimmers/${swimmer.id}`}
      backLabel={`${swimmer.firstName}\u2019s progress`}
      title={`Edit ${swimmer.firstName}`}
      subtitle={`${swimmer.firstName} ${swimmer.lastName} \u00B7 Age ${age}`}
      tile={
        <div
          aria-hidden="true"
          className={`flex-shrink-0 flex items-center justify-center w-16 h-16 rounded-[18px] font-heading font-bold text-3xl ${palette.light} ${palette.dark}`}
        >
          {initial}
        </div>
      }
    />
  );
}
