const MONTH_ABBREV = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;

interface DateParts {
  year: number;
  month: number;
  day: number;
}

function parseIso(iso: string): DateParts {
  return {
    year: Number(iso.slice(0, 4)),
    month: Number(iso.slice(5, 7)) - 1,
    day: Number(iso.slice(8, 10)),
  };
}

// Human date range: "Dec 6" when the two dates are the same, "Dec 6 to 7"
// when same month, "Nov 30 to Dec 1" when same year different months,
// "Dec 30, 2025 to Jan 1, 2026" across years. Never emits ISO dates and
// never uses en/em dashes (CLAUDE.md copy rule).
export function formatDateRange(startIso: string, endIso: string): string {
  const start = parseIso(startIso);
  const end = parseIso(endIso);
  const startMonth = MONTH_ABBREV[start.month]!;
  const endMonth = MONTH_ABBREV[end.month]!;

  if (start.year === end.year && start.month === end.month && start.day === end.day) {
    return `${startMonth} ${start.day}`;
  }
  if (start.year === end.year && start.month === end.month) {
    return `${startMonth} ${start.day} to ${end.day}`;
  }
  if (start.year === end.year) {
    return `${startMonth} ${start.day} to ${endMonth} ${end.day}`;
  }
  return `${startMonth} ${start.day}, ${start.year} to ${endMonth} ${end.day}, ${end.year}`;
}
