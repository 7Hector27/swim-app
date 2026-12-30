export const SWIMMER_TABS = [
  { key: "overview", label: "Overview" },
  { key: "skills", label: "Skills" },
  { key: "times", label: "Times" },
  { key: "evaluations", label: "Evaluations" },
  { key: "notes", label: "Notes" },
  { key: "achievements", label: "Achievements" },
] as const;

export type SwimmerTab = (typeof SWIMMER_TABS)[number]["key"];

export function parseSwimmerTab(value: string | string[] | undefined): SwimmerTab {
  const raw = Array.isArray(value) ? value[0] : value;
  return SWIMMER_TABS.find((tab) => tab.key === raw)?.key ?? "overview";
}

export function swimmerTabHref(swimmerId: string, tab: SwimmerTab): string {
  const base = `/coach/swimmers/${swimmerId}`;
  return tab === "overview" ? base : `${base}?tab=${tab}`;
}
