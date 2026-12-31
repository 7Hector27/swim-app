import { ageOnDate, type AgeGroup } from "./cuts";

// An age group as swimmers know it, tied to the cuts it uses.
export interface SwimmerAgeGroup {
  // "9-10"
  key: string;
  label: string;
  minAge: number | null;
  maxAge: number | null;
  // The set's own group, which may be wider ("10 & under").
  standard: AgeGroup;
}

const TEN_AND_UNDER = [
  { label: "5-6", minAge: null, maxAge: 6 },
  { label: "7-8", minAge: 7, maxAge: 8 },
  { label: "9-10", minAge: 9, maxAge: 10 },
] as const;

// USA Swimming has one set of cuts for everyone 10 and under, but coaches
// group those swimmers by two years like everyone else. Every other group is
// used as the set defines it.
export function swimmerAgeGroups(
  ageGroups: readonly AgeGroup[],
): SwimmerAgeGroup[] {
  return ageGroups.flatMap((standard) =>
    standard.minAge === null && standard.maxAge === 10
      ? TEN_AND_UNDER.map((group) => ({ key: group.label, ...group, standard }))
      : [
          {
            key: standard.key,
            label: standard.label,
            minAge: standard.minAge,
            maxAge: standard.maxAge,
            standard,
          },
        ],
  );
}

export function swimmerAgeGroupOn(
  birthDate: string,
  onDate: string,
  ageGroups: readonly AgeGroup[],
): SwimmerAgeGroup | null {
  const age = ageOnDate(birthDate, onDate);
  return (
    swimmerAgeGroups(ageGroups).find(
      (group) =>
        (group.minAge === null || age >= group.minAge) &&
        (group.maxAge === null || age <= group.maxAge),
    ) ?? null
  );
}
