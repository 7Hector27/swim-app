"use client";

import { useId, useState } from "react";

interface RoleRow {
  label: string;
  description: string;
  pillClass: string;
}

const ROLE_ROWS: RoleRow[] = [
  {
    label: "Owner",
    description: "Everything, plus invites, roles, leaderboards and removing swimmers.",
    pillClass: "bg-pill-owner-background text-pill-owner-text",
  },
  {
    label: "Manager",
    description: "Books and cancels lessons, adds and edits swimmers.",
    pillClass: "bg-pill-manager-background text-pill-manager-text",
  },
  {
    label: "Viewer",
    description: "Sees swimmers, lessons, times and progress.",
    pillClass: "bg-pill-viewer-background text-pill-viewer-text",
  },
];

export default function RolesDisclosure() {
  const [isOpen, setIsOpen] = useState(false);
  const regionId = useId();

  return (
    <div className="mt-2">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={regionId}
        onClick={() => setIsOpen((open) => !open)}
        className="inline-flex items-center gap-1.5 min-h-11 text-sm font-bold text-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised rounded-sm"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 8h.01" />
        </svg>
        What can each role do?
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`transition-transform duration-150 ${isOpen ? "rotate-180" : ""}`}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {isOpen && (
        <ul
          id={regionId}
          className="mt-1 px-4 rounded-[14px] bg-background border border-border list-none"
        >
          {ROLE_ROWS.map((row, index) => (
            <li
              key={row.label}
              className={`flex gap-3 items-start py-2.5 ${index > 0 ? "border-t border-border" : ""}`}
            >
              <span className="flex-none w-[76px]">
                <span
                  className={`inline-block px-2.5 py-[3px] rounded-button text-xs font-extrabold ${row.pillClass}`}
                >
                  {row.label}
                </span>
              </span>
              <span className="text-sm text-text leading-snug">{row.description}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
