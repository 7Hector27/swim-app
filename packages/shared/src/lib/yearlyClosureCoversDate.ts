// Does a yearly pool closure cover the given LA calendar date?
//
// The rule is keyed on (month, day) pairs so Jason enters the closure
// once and it applies every year. Two shapes:
//
//   Non-wrap: (start_month, start_day) <= (end_month, end_day)
//     Covers a single-year window, e.g. Jun 1 to Sep 30. Inclusive on
//     both ends.
//
//   Wrap: (start_month, start_day) > (end_month, end_day)
//     The window crosses the year boundary, e.g. Nov 1 to Feb 28. It
//     covers Nov 1 through Dec 31 AND Jan 1 through Feb 28. Same rule
//     every year — no need to anchor to a specific calendar year.
//
// Leap-year nuance: when the end pair is (2, 28), a date of (2, 29) in
// a leap year sits "at the last day of February" semantically, so we
// treat it as inside the closure. This keeps Feb 29 from slipping
// through the Egret winter rule four years out of a hundred. All
// other February-28 boundaries behave the same way — if you want Feb
// 29 excluded, end the window on Feb 27 instead.

export interface YearlyClosureRule {
  startMonth: number;
  startDay: number;
  endMonth: number;
  endDay: number;
}

// dateIsoLA is a bare YYYY-MM-DD string interpreted as an LA calendar
// date; the function does not touch timezones.
export function yearlyClosureCoversDate(
  rule: YearlyClosureRule,
  dateIsoLA: string,
): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIsoLA);
  if (!match) return false;
  const year = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  const day = Number.parseInt(match[3]!, 10);

  const target = toOrdinal(month, day);
  const start = toOrdinal(rule.startMonth, rule.startDay);
  const end = toOrdinal(rule.endMonth, rule.endDay);
  const wraps = start > end;

  const inside = wraps ? target >= start || target <= end : target >= start && target <= end;
  if (inside) return true;

  // Leap-year Feb 29 falls through the end=(2, 28) boundary above
  // because (2, 29) > (2, 28). Pull it back in explicitly so a rule
  // that ends on Feb 28 also covers Feb 29 in a leap year.
  if (month === 2 && day === 29 && isLeapYear(year)) {
    const feb28 = toOrdinal(2, 28);
    const feb28Inside = wraps ? feb28 >= start || feb28 <= end : feb28 >= start && feb28 <= end;
    return feb28Inside;
  }

  return false;
}

// Pack (month, day) into a single sortable integer (MMDD). Comparisons
// against this value match calendar order within a single year so
// start/end ranges work with lexicographic <=.
function toOrdinal(month: number, day: number): number {
  return month * 100 + day;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}
