// The API scales what the lesson was charged, not today's price list, so a family
// on a special rate keeps it. Every price on this page has to match that.
export function chargeForLength(
  currentCharge: { cents: number; durationMinutes: number },
  newDurationMinutes: number,
): number {
  return Math.round(
    (currentCharge.cents * newDurationMinutes) / currentCharge.durationMinutes,
  );
}
