import Link from "next/link";
import type { ParentSwimmer } from "@swim-app/shared";
import { paletteFor } from "@/lib/avatarPalette";
import WaveDivider from "@/components/WaveDivider";
import SwimmerSwitcher from "./SwimmerSwitcher";
import type { SwimmerTab } from "./TabList";
import styles from "./SwimmerPageContent.module.css";

interface SwimmerHeaderProps {
  swimmer: ParentSwimmer;
  siblings: ParentSwimmer[];
  // Switching swimmer keeps this tab open.
  activeTab: SwimmerTab;
  // The index of the swimmer in the household's full roster, used to pick
  // the shared avatar palette so the color stays consistent with the
  // dashboard card and the progress picker.
  colorIndex: number;
  age: number;
  clubName: string | null;
  canEdit: boolean;
  // Formatted "Thu, Dec 24" label, pre-computed on the server so SSR and
  // hydration render identically. Null when no past lesson exists for this
  // swimmer — the "Last lesson …" line is hidden entirely.
  lastLessonLabel: string | null;
}

export default function SwimmerHeader({
  swimmer,
  siblings,
  activeTab,
  colorIndex,
  age,
  clubName,
  canEdit,
  lastLessonLabel,
}: SwimmerHeaderProps) {
  const palette = paletteFor(colorIndex);
  const initial = swimmer.firstName[0]?.toUpperCase() ?? "";
  const meta = clubName ? `Age ${age} · ${clubName}` : `Age ${age}`;

  return (
    <>
      <section className="bg-section text-text-on-section">
        <div className="mx-auto max-w-content px-page pt-6 pb-8 tablet:pt-10 tablet:pb-10">
        <Link
          href="/dashboard"
          className={`inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-text-secondary-on-section no-underline hover:text-text-on-section ${styles.press}`}
        >
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 6l-6 6 6 6" />
          </svg>
          Dashboard
        </Link>

        <div className="mt-4 flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-4 min-w-0">
            <div
              aria-hidden="true"
              className={`flex-none w-16 h-16 rounded-[18px] flex items-center justify-center font-heading font-bold text-3xl leading-none ${palette.light} ${palette.dark}`}
            >
              {initial}
            </div>
            <div className="min-w-0">
              {siblings.length > 0 ? (
                <SwimmerSwitcher current={swimmer} siblings={siblings} activeTab={activeTab} />
              ) : (
                <h1 className="m-0 font-heading text-4xl tablet:text-5xl leading-[1.1]">
                  {swimmer.firstName} {swimmer.lastName}
                </h1>
              )}
              <div className="mt-1 text-sm text-text-secondary-on-section">{meta}</div>
            </div>
          </div>

          {canEdit && (
            <Link
              href={`/dashboard/swimmers/${swimmer.id}/edit`}
              aria-label={`Edit ${swimmer.firstName}`}
              className={`${styles.press} flex-none inline-flex items-center justify-center gap-2 h-11 px-5 rounded-full bg-card text-text-on-section text-sm font-bold no-underline`}
            >
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4 20h4L19 9l-4-4L4 16v4z" />
                <path d="M14 6l4 4" />
              </svg>
              Edit
            </Link>
          )}
        </div>

        {lastLessonLabel && (
          <div className="mt-3 text-sm text-text-secondary-on-section">
            Last lesson {lastLessonLabel} ·{" "}
            <Link
              href="/dashboard/lessons?tab=past"
              className="inline-flex min-h-11 items-center text-text-on-section font-bold no-underline"
            >
              See lessons
            </Link>
          </div>
        )}
      </div>

      </section>
      <WaveDivider from="section" to="background" />
    </>
  );
}
