// Whole-dollar price formatter for public marketing surfaces. Rounds to
// the nearest dollar and drops decimals so rate cards and package tiles
// read as "$60", "$1,944" rather than "$60.00", "$1,944.00".
//
// The shared pricing rate card lands on whole-dollar cents at every
// supported (swimmer-count × duration) and (swimmer-count × package)
// combination, so the round is cosmetic defense rather than a real
// rounding step. For receipts and the balance ledger, keep using
// `formatDollars`, which preserves cents.

export function formatPrice(cents: number): string {
  return `$${Math.round(cents / 100).toLocaleString("en-US")}`;
}
