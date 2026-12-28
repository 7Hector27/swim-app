"use client";

import type { LessonStatus } from "@swim-app/shared";

interface Props {
  status: LessonStatus;
  viewer: "coach" | "parent";
}

const BASE = "inline-flex items-center rounded-full text-xs font-semibold px-2.5 py-1";
const SOFT = "bg-surface-soft text-text-secondary border border-border";
const DANGER = "bg-danger/10 text-danger border border-danger/20";
const SUCCESS = "bg-success/10 text-success border border-success/20";
// Amber pending pill mirrors the dash4 + sched2 mocks: a warm,
// attention-y chip that reads distinctly from the neutral "Canceled"
// pill but isn't an error.
const PENDING_COACH =
  "bg-[color-mix(in_srgb,#F59E0B_16%,var(--color-card))] text-[#92400E] dark:text-[#FCD34D] border border-[color-mix(in_srgb,#F59E0B_35%,var(--color-card))]";

export default function LessonStatusBadge({ status, viewer }: Props) {
  if (status === "approved") return null;

  if (status === "pending") {
    // Coach-side pending reads as a to-do ("Needs approval") and uses
    // the amber attention pill. Parent-side still reads as a wait.
    if (viewer === "coach") {
      return <span className={`${BASE} ${PENDING_COACH}`}>Needs approval</span>;
    }
    return <span className={`${BASE} ${SOFT}`}>Waiting for Jason</span>;
  }

  if (status === "canceled") {
    return <span className={`${BASE} ${SOFT}`}>Canceled</span>;
  }

  if (status === "declined") {
    return <span className={`${BASE} ${DANGER}`}>Declined</span>;
  }

  if (status === "completed") {
    // Coach "Done" = neutral soft pill (dash4). Parents still see
    // the warmer "Completed" success pill as positive confirmation.
    if (viewer === "coach") {
      return <span className={`${BASE} ${SOFT}`}>Done</span>;
    }
    return <span className={`${BASE} ${SUCCESS}`}>Completed</span>;
  }

  if (status === "no_show") {
    const label = viewer === "coach" ? "No-show" : "Missed";
    return <span className={`${BASE} ${DANGER}`}>{label}</span>;
  }

  return <span className={`${BASE} ${SOFT}`}>Expired</span>;
}
