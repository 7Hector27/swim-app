import type { ReactNode } from "react";

import type { SwimmerTab } from "./swimmerTabs";

export type SwimmerIconName =
  | SwimmerTab
  | "arrowDown"
  | "arrowUp"
  | "calendar"
  | "chevronDown"
  | "chevronLeft"
  | "chevronRight"
  | "close"
  | "edit"
  | "eye"
  | "merge"
  | "link"
  | "lock"
  | "more"
  | "pause"
  | "person"
  | "search";

const PATHS: Record<SwimmerIconName, ReactNode> = {
  overview: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
    </>
  ),
  skills: <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z" />,
  times: (
    <>
      <circle cx="12" cy="13.5" r="7.5" />
      <path d="M12 9.5v4l2.5 1.5M9.5 2.5h5" />
    </>
  ),
  evaluations: (
    <>
      <rect x="5" y="4.5" width="14" height="16" rx="2" />
      <path d="M9 3h6v3H9zM9 11h6M9 15h4" />
    </>
  ),
  notes: (
    <>
      <path d="M19 14.5V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6.5z" />
      <path d="M13.5 20v-5.5H19M9 9h6M9 12.5h2.5" />
    </>
  ),
  achievements: (
    <>
      <circle cx="12" cy="15" r="5.5" />
      <path d="M9 10L6 3.5M15 10l3-6.5M12 13v4" />
    </>
  ),
  arrowDown: <path d="M12 5v14M5 12l7 7 7-7" />,
  arrowUp: <path d="M12 19V5M5 12l7-7 7 7" />,
  calendar: (
    <>
      <rect x="4" y="5.5" width="16" height="14.5" rx="2" />
      <path d="M4 10h16M8.5 3v4M15.5 3v4" />
    </>
  ),
  chevronDown: <path d="M6 9l6 6 6-6" />,
  chevronLeft: <path d="M15 6l-6 6 6 6" />,
  chevronRight: <path d="M9 6l6 6-6 6" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  edit: <path d="M4 20l1-4.5L16.5 4 20 7.5 8.5 19zM14 6.5l3.5 3.5" />,
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  link: (
    <path d="M10 13.5a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7l-1 1M14 10.5a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7l1-1" />
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </>
  ),
  merge: <path d="M6 4v9a3 3 0 0 0 3 3h9M14.5 12.5L18 16l-3.5 3.5" />,
  more: <path d="M6 12h.01M12 12h.01M18 12h.01" strokeWidth="3" />,
  pause: <path d="M9 6v12M15 6v12" />,
  person: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M5 20.5c.5-4 3.3-6 7-6s6.5 2 7 6" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </>
  ),
};

interface SwimmerIconProps {
  name: SwimmerIconName;
  size?: number;
}

export function SwimmerIcon({ name, size = 16 }: SwimmerIconProps) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="flex-none"
    >
      {PATHS[name]}
    </svg>
  );
}
