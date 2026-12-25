// Six colored tints keyed by swimmer order within a household, used to
// visually distinguish swimmer avatars across the parent surfaces. Shared
// between the dashboard swimmer cards (round avatar) and the progress
// picker (square tile + matching chip + rope fill).
//
// Each entry carries:
// - light / dark: Tailwind class strings for the tile background + text
//   color in each theme. Kept as Tailwind arbitrary values so the whole
//   set stays in one place and the Tailwind JIT picks them up.
// - fill: Tailwind class string for the "accent" color of the palette —
//   the darker foreground tone used for rope segments / progress bars.

export interface AvatarPaletteEntry {
  light: string;
  dark: string;
  fill: string;
}

export const AVATAR_PALETTE: AvatarPaletteEntry[] = [
  {
    light: "bg-[#FFE3D8] text-[#C2410C]",
    dark: "dark:bg-[#4A2A20] dark:text-[#FFB59A]",
    fill: "bg-[#C2410C] dark:bg-[#FFB59A]",
  },
  {
    light: "bg-[#DDF3E7] text-[#1C7A4A]",
    dark: "dark:bg-[#17382A] dark:text-[#7EE2B0]",
    fill: "bg-[#1C7A4A] dark:bg-[#7EE2B0]",
  },
  {
    light: "bg-[#DCE7FF] text-[#2E3A8C]",
    // Dark bg lifted from #1F2A5E so the tile reads against the new
    // #1B2C50 card (ADR 046) — the old value merged into the card.
    dark: "dark:bg-[#2A3E8A] dark:text-[#AFC0FF]",
    fill: "bg-[#2E3A8C] dark:bg-[#AFC0FF]",
  },
  {
    light: "bg-[#FBE2F4] text-[#9B1D74]",
    dark: "dark:bg-[#3F1E35] dark:text-[#F0A7D8]",
    fill: "bg-[#9B1D74] dark:bg-[#F0A7D8]",
  },
  {
    light: "bg-[#FFF3C2] text-[#8A5300]",
    dark: "dark:bg-[#3A2D0B] dark:text-[#F6CB5C]",
    fill: "bg-[#8A5300] dark:bg-[#F6CB5C]",
  },
  {
    light: "bg-[#E1F2F8] text-[#0C627A]",
    // Dark bg nudged from #15303A so the tile clears the new #1B2C50 card.
    dark: "dark:bg-[#1F4454] dark:text-[#8DD3E2]",
    fill: "bg-[#0C627A] dark:bg-[#8DD3E2]",
  },
];

export function paletteFor(colorIndex: number): AvatarPaletteEntry {
  return (
    AVATAR_PALETTE[colorIndex % AVATAR_PALETTE.length] ?? AVATAR_PALETTE[0]!
  );
}
