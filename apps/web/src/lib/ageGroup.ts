// Short age-bracket label used in the Leaderboard preview rows on the
// Edit + Add swimmer pages. These brackets mirror the USA Swimming
// motivational set the leaderboard displays swimmers under, so the
// preview reads the same bucket the public leaderboard will show.
//
// The brackets are a rounded-down approximation of the standards set's
// age groups. The real `ageTodayLabel` on the times-view response is
// server-computed against the actual standards table — we can't call
// that endpoint here (Add has no swimmer yet; Edit's hero shouldn't do
// a side fetch for a preview chip). The approximation is close enough
// for a "this is roughly where you'll appear" hint; the live page will
// show the authoritative label.

export function leaderboardAgeGroupLabel(age: number | null): string {
  if (age === null) return "age group";
  if (age <= 10) return "10 & under";
  if (age <= 12) return "11-12";
  if (age <= 14) return "13-14";
  if (age <= 16) return "15-16";
  if (age <= 18) return "17-18";
  return "Open";
}
