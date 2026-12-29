"use client";

import { useEffect, useState } from "react";

import {
  formatDateShort,
  formatLessonTime,
  laDateOfIso,
} from "@/components/CoachTimePicker/helpers";
import styles from "./ActionToast.module.css";

// Confirmation toast shown after the approve / decline / no-show / move
// server actions redirect back to the lesson detail page with
// ?action=<kind>. Mounts on page load, renders at the bottom of the
// viewport with a short slide-up + fade (220ms enter / 180ms exit via
// data-state attribute). Transitions, not keyframes — if the coach
// chains actions back-to-back the second toast retargets smoothly
// instead of restarting from zero. Auto-dismisses after 2.6 seconds, or 6
// for the longer moved message.
// Reduced motion drops the translate and keeps opacity.
//
// No undo affordance per spec. Live region so screen readers announce
// the outcome.

const COPY: Record<Exclude<ActionToastKind, "moved">, string> = {
  approved: "Lesson approved.",
  declined: "Lesson declined.",
  no_show: "Marked as no-show.",
};

const DISMISS_MS = 2600;
const MOVED_DISMISS_MS = 6000;

export type ActionToastKind = "approved" | "declined" | "no_show" | "moved";

interface Props {
  action: ActionToastKind;
  // The lesson's start. After a move, that's the new time.
  startsAt: string;
}

function toastCopy(action: ActionToastKind, startsAt: string): string {
  if (action !== "moved") return COPY[action];
  const date = formatDateShort(laDateOfIso(startsAt));
  return `Moved to ${date} at ${formatLessonTime(startsAt)}. The family got an email.`;
}

export default function ActionToast({ action, startsAt }: Props) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timeout = window.setTimeout(
      () => setVisible(false),
      action === "moved" ? MOVED_DISMISS_MS : DISMISS_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [action]);

  return (
    <div
      role="status"
      aria-live="polite"
      data-state={visible ? "open" : "closed"}
      data-testid="coach-action-toast"
      className={`${styles.toast} pointer-events-none fixed inset-x-0 bottom-[calc(var(--tab-bar-height)_+_env(safe-area-inset-bottom,_0px)_+_1rem)] z-50 tablet:bottom-6 flex justify-center px-4`}
    >
      <p className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-heading text-background font-body font-semibold text-sm px-5 py-3 shadow-lg">
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M3.5 8.5 7 12l6-7"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {toastCopy(action, startsAt)}
      </p>
    </div>
  );
}
