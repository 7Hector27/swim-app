"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

import {
  LENGTHS_ALLOWED_BY_GROUP,
  LESSON_DURATION_MINUTES_ORDERED,
  clampSwimmerCount,
  priceForLesson,
  type LessonDurationMinutes,
} from "@swim-app/shared";

import { formatDollars } from "@/lib/formatDollars";

interface Location {
  id: string;
  name: string;
  isHomePool: boolean;
}

interface Swimmer {
  id: string;
  firstName: string;
  lastName: string;
}

interface Props {
  locations: Location[];
  swimmers: readonly Swimmer[];
  locationId: string | null;
  defaultLocationId?: string | null;
  closedLocationIds?: ReadonlySet<string>;
  durationMinutes: 30 | 45 | 60;
  swimmerIds: string[];
  allowFourKidLessons?: boolean;
  hasHomePool?: boolean;
  swimmerErrorNonce: number;
  isLoading: boolean;
  onLocationChange: (id: string) => void;
  onDurationChange: (d: 30 | 45 | 60) => void;
  onSwimmersChange: (ids: string[]) => void;
}

// Six tints keyed by swimmer position within the household. Hex values
// line up with the orange/green shown in docs/mocks/book/v2 for the
// first two swimmers. Kept as Tailwind arbitrary values so the JIT
// picks them up; will move into shared `apps/web/src/lib/avatarPalette`
// when a sibling feature lands that same palette.
const SWIMMER_TINTS: Array<{ bg: string; fg: string; border: string; fill: string }> = [
  {
    bg: "bg-[#FFE3D8] dark:bg-[#4A2A20]",
    fg: "text-[#C2410C] dark:text-[#FFB59A]",
    border: "border-[#C2410C] dark:border-[#FFB59A]",
    fill: "bg-[#C2410C] dark:bg-[#FFB59A]",
  },
  {
    bg: "bg-[#DDF3E7] dark:bg-[#17382A]",
    fg: "text-[#1C7A4A] dark:text-[#7EE2B0]",
    border: "border-[#1C7A4A] dark:border-[#7EE2B0]",
    fill: "bg-[#1C7A4A] dark:bg-[#7EE2B0]",
  },
  {
    bg: "bg-[#DCE7FF] dark:bg-[#1F2A5E]",
    fg: "text-[#2E3A8C] dark:text-[#AFC0FF]",
    border: "border-[#2E3A8C] dark:border-[#AFC0FF]",
    fill: "bg-[#2E3A8C] dark:bg-[#AFC0FF]",
  },
  {
    bg: "bg-[#FBE2F4] dark:bg-[#3F1E35]",
    fg: "text-[#9B1D74] dark:text-[#F0A7D8]",
    border: "border-[#9B1D74] dark:border-[#F0A7D8]",
    fill: "bg-[#9B1D74] dark:bg-[#F0A7D8]",
  },
  {
    bg: "bg-[#FFF3C2] dark:bg-[#3A2D0B]",
    fg: "text-[#8A5300] dark:text-[#F6CB5C]",
    border: "border-[#8A5300] dark:border-[#F6CB5C]",
    fill: "bg-[#8A5300] dark:bg-[#F6CB5C]",
  },
  {
    bg: "bg-[#E1F2F8] dark:bg-[#15303A]",
    fg: "text-[#0C627A] dark:text-[#8DD3E2]",
    border: "border-[#0C627A] dark:border-[#8DD3E2]",
    fill: "bg-[#0C627A] dark:bg-[#8DD3E2]",
  },
];

function tintFor(index: number) {
  return SWIMMER_TINTS[index % SWIMMER_TINTS.length] ?? SWIMMER_TINTS[0]!;
}

const EYEBROW =
  "text-xs font-bold tracking-[0.08em] text-text-secondary uppercase";

export default function BookSetupCard({
  locations,
  swimmers,
  locationId,
  defaultLocationId = null,
  closedLocationIds,
  durationMinutes,
  swimmerIds,
  allowFourKidLessons = true,
  hasHomePool = true,
  swimmerErrorNonce,
  isLoading,
  onLocationChange,
  onDurationChange,
  onSwimmersChange,
}: Props) {
  const swimmerSectionRef = useRef<HTMLDivElement>(null);
  const firstChipRef = useRef<HTMLButtonElement>(null);
  const [swimmerErrorHighlight, setSwimmerErrorHighlight] = useState(false);
  const [poolPickerOpen, setPoolPickerOpen] = useState(false);
  const poolSectionRef = useRef<HTMLDivElement>(null);
  const errorVisible = swimmerErrorNonce > 0 && swimmerIds.length === 0;

  useEffect(() => {
    if (swimmerErrorNonce === 0 || swimmerIds.length !== 0) return;
    setSwimmerErrorHighlight(false);
    swimmerSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    firstChipRef.current?.focus({ preventScroll: true });
    const raf = requestAnimationFrame(() => setSwimmerErrorHighlight(true));
    const timer = setTimeout(() => setSwimmerErrorHighlight(false), 1600);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [swimmerErrorNonce, swimmerIds.length]);

  useEffect(() => {
    if (!poolPickerOpen) return;
    function handleOutside(event: MouseEvent) {
      const node = poolSectionRef.current;
      if (!node) return;
      if (event.target instanceof Node && node.contains(event.target)) return;
      setPoolPickerOpen(false);
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setPoolPickerOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [poolPickerOpen]);

  function toggleSwimmer(id: string) {
    if (swimmerIds.includes(id)) {
      onSwimmersChange(swimmerIds.filter((existing) => existing !== id));
    } else {
      onSwimmersChange([...swimmerIds, id]);
    }
  }

  const effectiveCount = swimmerIds.length === 0 ? 1 : clampSwimmerCount(swimmerIds.length);
  const allowedByCount = LENGTHS_ALLOWED_BY_GROUP[effectiveCount];
  const fourKidBlocked = swimmerIds.length >= 4 && !allowFourKidLessons;

  const selectedLocation = locations.find((location) => location.id === locationId) ?? null;
  const selectedLocationName =
    selectedLocation?.name ?? (locations.length > 0 ? locations[0]?.name ?? "" : "");
  const showPoolRow = locations.length >= 1;
  const canChangePool = locations.length > 1;

  const groupLabel = swimmerIds.length <= 1
    ? "Price for 1 swimmer"
    : `Price for ${swimmerIds.length} swimmers`;

  return (
    <section
      aria-label="Set up your lesson"
      className="rounded-card border border-border bg-surface-raised"
      data-testid="book-setup-card"
    >
      {swimmers.length > 0 && (
        <div
          ref={swimmerSectionRef}
          data-testid="swimmer-picker"
          className={`p-4 tablet:p-5 rounded-t-card transition-shadow duration-300 motion-reduce:transition-none ${
            swimmerErrorHighlight ? "ring-2 ring-danger bg-danger/5" : ""
          }`}
        >
          <p className={EYEBROW}>Who&rsquo;s swimming</p>
          {swimmers.length > 1 && (
            <p className="mt-1 text-sm text-text-secondary">
              Tap everyone who&rsquo;s swimming.
            </p>
          )}
          <div className="mt-2.5 flex flex-wrap gap-2">
            {swimmers.map((swimmer, index) => {
              const tint = tintFor(index);
              const active = swimmerIds.includes(swimmer.id);
              const initial = swimmer.firstName.slice(0, 1).toUpperCase();
              return (
                <button
                  key={swimmer.id}
                  ref={index === 0 ? firstChipRef : undefined}
                  type="button"
                  onClick={() => toggleSwimmer(swimmer.id)}
                  disabled={isLoading}
                  aria-pressed={active}
                  aria-label={`${swimmer.firstName} ${swimmer.lastName}`}
                  className={
                    "inline-flex items-center gap-2 h-11 pl-1.5 pr-3.5 rounded-button text-sm font-bold text-heading" +
                    " border-[1.5px] transition-[background-color,border-color,color,transform] duration-[160ms] [transition-timing-function:var(--ease-out)]" +
                    " motion-reduce:transition-none active:scale-[0.97] motion-reduce:transform-none" +
                    " disabled:opacity-40 disabled:cursor-default" +
                    (active
                      ? ` ${tint.bg} ${tint.border}`
                      : " bg-transparent border-border text-text-secondary border-dashed")
                  }
                >
                  <span
                    className={
                      "inline-flex items-center justify-center w-8 h-8 rounded-[10px] font-heading text-[15px] bg-surface-raised " +
                      (active ? tint.fg : "text-text-secondary")
                    }
                  >
                    {initial}
                  </span>
                  <span>{swimmer.firstName}</span>
                  {active && (
                    <svg
                      className={`${tint.fg}`}
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>
          {errorVisible && (
            <p
              role="alert"
              className="mt-2 text-sm font-semibold text-danger"
              data-testid="swimmer-error"
            >
              Pick who&rsquo;s swimming first.
            </p>
          )}
        </div>
      )}

      <div
        role="radiogroup"
        aria-label="Lesson length"
        className={`p-4 tablet:p-5 ${swimmers.length > 0 ? "border-t border-border" : ""}`}
      >
        <div className="flex items-baseline justify-between">
          <p className={EYEBROW}>Length</p>
          <span className="text-xs text-text-secondary">{groupLabel}</span>
        </div>
        <div className="mt-2.5 flex gap-2">
          {LESSON_DURATION_MINUTES_ORDERED.map((rawMinutes) => {
            const minutes = rawMinutes as LessonDurationMinutes;
            const allowedByGroup = allowedByCount.includes(minutes);
            const blocked = !allowedByGroup || fourKidBlocked;
            const isActive = !blocked && durationMinutes === minutes;
            const price = priceForLesson(minutes, effectiveCount);
            const reason = disabledReason({
              minutes,
              swimmerCount: swimmerIds.length,
              fourKidBlocked,
            });
            return (
              <button
                key={minutes}
                type="button"
                aria-pressed={isActive}
                aria-disabled={blocked}
                disabled={isLoading || blocked}
                onClick={() => {
                  if (blocked) return;
                  onDurationChange(minutes);
                }}
                data-length={minutes}
                data-blocked={blocked ? "true" : undefined}
                className={
                  "flex-1 h-14 rounded-[14px] flex flex-col items-center justify-center" +
                  " transition-[background-color,color,border-color,transform] duration-[160ms] [transition-timing-function:var(--ease-out)]" +
                  " motion-reduce:transition-none active:scale-[0.97] motion-reduce:transform-none" +
                  " disabled:cursor-default" +
                  (blocked
                    ? " bg-transparent border border-dashed border-border text-text-secondary/60"
                    : isActive
                      ? " bg-heading text-background"
                      : " bg-surface-soft text-heading")
                }
              >
                <span className="text-[15px] font-bold">{minutes} min</span>
                <span
                  className={`text-xs ${
                    blocked
                      ? "text-text-secondary/60"
                      : isActive
                        ? "text-background/70"
                        : "text-text-secondary"
                  }`}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {blocked ? reason : formatDollars(price)}
                </span>
              </button>
            );
          }).reverse()}
        </div>
      </div>

      {showPoolRow && (
        <div ref={poolSectionRef} className="border-t border-border relative">
          {canChangePool ? (
            <button
              type="button"
              onClick={() => setPoolPickerOpen((prev) => !prev)}
              disabled={isLoading}
              aria-haspopup="listbox"
              aria-expanded={poolPickerOpen}
              data-testid="pool-row-change"
              className={
                "w-full p-4 tablet:p-5 flex items-center gap-3 text-left" +
                " transition-colors duration-[160ms] [transition-timing-function:var(--ease-out)]" +
                " motion-reduce:transition-none hover:bg-surface-soft disabled:opacity-40 disabled:cursor-default"
              }
            >
              <PoolIcon />
              <PoolRowBody name={selectedLocationName} />
              <span className="shrink-0 text-sm font-bold text-link">Change</span>
            </button>
          ) : (
            <div className="w-full p-4 tablet:p-5 flex items-center gap-3">
              <PoolIcon />
              <PoolRowBody name={selectedLocationName} />
            </div>
          )}

          {!hasHomePool && (
            <p
              data-testid="pool-row-home-pool-nudge"
              className="px-4 tablet:px-5 pb-4 tablet:pb-5 -mt-2 text-xs text-text-secondary leading-relaxed"
            >
              Have a pool at home?{" "}
              <Link
                href="/account/pools"
                className="text-link font-semibold hover:underline"
              >
                Add your home pool
              </Link>
            </p>
          )}

          {canChangePool && poolPickerOpen && (
            <ul
              role="listbox"
              aria-label="Pool"
              data-testid="pool-picker-dialog"
              className="absolute left-3 right-3 tablet:left-4 tablet:right-4 top-full -mt-1 z-20 bg-surface-raised border border-border rounded-card shadow-lg p-1 max-h-80 overflow-y-auto flex flex-col"
            >
              {locations.map((location) => {
                const active = location.id === locationId;
                const isDefault = location.id === defaultLocationId;
                const isClosed = closedLocationIds?.has(location.id) ?? false;
                function selectPool() {
                  if (isClosed) return;
                  onLocationChange(location.id);
                  setPoolPickerOpen(false);
                }
                return (
                  <li
                    key={location.id}
                    role="option"
                    aria-selected={active}
                    aria-disabled={isClosed}
                    tabIndex={isClosed ? -1 : 0}
                    onClick={selectPool}
                    onKeyDown={(event) => {
                      if (isClosed) return;
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        selectPool();
                      }
                    }}
                    className={[
                      "w-full min-h-[48px] px-3 py-3 flex items-center gap-3 text-left rounded-md transition-colors duration-150 motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
                      isClosed
                        ? "opacity-50 cursor-not-allowed"
                        : "hover:bg-surface-soft cursor-pointer",
                    ].join(" ")}
                  >
                    <span
                      aria-hidden="true"
                      className={[
                        "w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0",
                        active ? "border-accent" : "border-border",
                      ].join(" ")}
                    >
                      <span
                        className={[
                          "block w-2.5 h-2.5 rounded-full transition-transform duration-150 motion-reduce:transition-none",
                          active ? "bg-accent scale-100" : "scale-0",
                        ].join(" ")}
                      />
                    </span>
                    <span className="flex-1 min-w-0 flex items-center gap-2">
                      <span className="text-sm font-semibold text-text truncate">
                        {location.name}
                      </span>
                      {isDefault && !isClosed && (
                        <span className="text-[10px] font-bold uppercase tracking-wider text-accent shrink-0">
                          Default
                        </span>
                      )}
                      {isClosed && (
                        <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary shrink-0">
                          Closed
                        </span>
                      )}
                      {location.isHomePool && (
                        <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary shrink-0">
                          Home
                        </span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function PoolIcon() {
  return (
    <span
      aria-hidden="true"
      className="flex-none inline-flex items-center justify-center w-10 h-10 rounded-[12px] bg-surface-soft text-heading"
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
        <circle cx="12" cy="9.5" r="2.5" />
      </svg>
    </span>
  );
}

function PoolRowBody({ name }: { name: string }) {
  return (
    <span className="flex-1 min-w-0">
      <span className={`block ${EYEBROW}`}>Pool</span>
      <span
        className="block text-base font-bold text-heading truncate"
        data-testid="pool-row-selected"
      >
        {name || "No pool selected"}
      </span>
    </span>
  );
}

function disabledReason(input: {
  minutes: LessonDurationMinutes;
  swimmerCount: number;
  fourKidBlocked: boolean;
}): string {
  if (input.fourKidBlocked) return "Contact Coach Jason";
  if (input.swimmerCount >= 3 && input.minutes !== 60) {
    return input.minutes === 30 ? "1 or 2 swimmers only" : "1 or 2 swimmers only";
  }
  if (input.swimmerCount === 2 && input.minutes === 30) {
    return "1 swimmer only";
  }
  return "Not available";
}
