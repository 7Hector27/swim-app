export type HideSwimmerState =
  | { status: "idle" }
  | { status: "error"; message: string };

export function mapHideApiResponse(httpStatus: number): HideSwimmerState {
  if (httpStatus === 204) return { status: "idle" };
  if (httpStatus === 404) return { status: "error", message: "Swimmer not found." };
  return { status: "error", message: "Something went wrong. Please try again." };
}

const LA = "America/Los_Angeles";

export function formatWeekdayDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

export function formatMonthYear(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

// "Wed" from a date with no time.
export function formatWeekdayShort(date: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: LA, weekday: "short" }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

// "Dec 6" from a date with no time. Noon UTC is the same calendar day in Los
// Angeles all year.
export function formatDayMonth(date: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    month: "short",
    day: "numeric",
  }).format(new Date(`${date}T12:00:00Z`));
}
