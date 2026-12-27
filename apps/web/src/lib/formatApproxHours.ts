// Shared formatter for the "≈ N hours" balance-coverage line. Shared
// between the /account/balance hero, the dashboard balance tile, and
// the coverage expandable. Server hands us a half-hour-precision floor
// via approximatePrivateHours; this function only picks pluralization
// and formatting.

export function formatApproxHours(hours: number): string {
  if (hours === 0) return "\u2248 0 hours";
  const str = hours % 1 === 0 ? hours.toString() : hours.toFixed(1);
  const noun = hours === 1 ? "hour" : "hours";
  return `\u2248 ${str} ${noun}`;
}
