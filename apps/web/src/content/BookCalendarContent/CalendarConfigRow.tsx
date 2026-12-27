"use client";

// Single "choices card" that holds the three per-booking decisions, in
// the order the parent makes them: Who's swimming → Length → Pool. The
// Pool row shows the current pool and, when more than one pool is
// available, opens an inline popover listing every pool the family can
// book. A single-pool household sees the row but no Change control.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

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
  swimmers: Swimmer[];
  locationId: string | null;
  // Resolver-picked default for the currently viewed date. Tagged in the
  // picker with a DEFAULT badge so the family can see where new bookings
  // will land by default without committing to a specific pool.
  defaultLocationId?: string | null;
  // Pool ids that are closed on the currently viewed date (one-off closure
  // or yearly closure covers the LA date). Disabled in the picker with a
  // "Closed" note so parents don't attempt to book a pool the slot engine
  // would reject anyway.
  closedLocationIds?: ReadonlySet<string>;
  durationMinutes: 30 | 45 | 60;
  swimmerIds: string[];
  // ADR 043 parent length-for-group rule. Durations outside the set
  // render disabled with a hint under the chips. When undefined the
  // UI treats every duration as allowed (fallback for tests that
  // don't exercise the rule).
  allowedLengths?: ReadonlySet<30 | 45 | 60>;
  // Family-level opt-in gate. False = parent can't book a 4-swimmer
  // lesson here; show "message Coach Jason" copy when swimmerIds hits 4.
  allowFourKidLessons?: boolean;
  // Household has at least one home pool approved or pending. Drives
  // the small "Add your home pool" nudge under the Pool row; hidden
  // once they have any home pool. Defaults to true for older test
  // callers so they don't flash the nudge.
  hasHomePool?: boolean;
  // Nonce that increments every time the parent asks us to replay the
  // "no swimmer picked" feedback. Each new value re-fires the scroll +
  // highlight + focus side effects so repeated taps on Confirm or Review
  // always get fresh feedback, not just the first.
  swimmerErrorNonce: number;
  // "Who's swimming" (Single) vs "Who's swimming in new picks" (Multiple +
  // Recurring, where each pick stores its own swimmers at tap time).
  swimmerLabel?: string;
  // Label for the length chips. In Multiple and Recurring the chips only set
  // the length for the NEXT pick, so the label makes that explicit; existing
  // picks keep their own length and get edited in the pick list / pattern
  // list.
  durationLabel?: string;
  isLoading: boolean;
  onLocationChange: (id: string) => void;
  onDurationChange: (d: 30 | 45 | 60) => void;
  onSwimmersChange: (ids: string[]) => void;
}

const DURATIONS: Array<30 | 45 | 60> = [30, 45, 60];

const LABEL = "text-xs font-semibold text-text-secondary uppercase tracking-wide mb-2";

const CHIP_BASE =
  "min-h-[44px] px-3.5 rounded-full border text-sm font-semibold flex items-center gap-1.5 cursor-pointer transition-colors duration-150 motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed";

const CHIP_ACTIVE = "border-accent bg-accent/10 text-accent";
const CHIP_INACTIVE = "border-border text-text hover:bg-surface-soft";

// Length of the "please pick a swimmer" highlight pulse. The useEffect
// re-arms this timeout on every nonce bump so each tap replays the
// animation cleanly, respecting prefers-reduced-motion via the CSS
// transition-shadow + motion-reduce guard below.
const HIGHLIGHT_MS = 1600;

// Hint under the duration chips explaining the parent-only
// length-for-group rule (ADR 043). The copy mirrors the shared
// LENGTHS_ALLOWED_BY_GROUP table plus the 4-swimmer gate.
function LengthForGroupHint({
  swimmerCount,
  allowFourKidLessons,
}: {
  swimmerCount: number;
  allowFourKidLessons: boolean;
}) {
  if (swimmerCount === 2) {
    return (
      <p
        className="text-xs text-text-secondary mt-2"
        data-testid="length-for-group-hint"
      >
        With 2 swimmers you can book 45 or 60 min.
      </p>
    );
  }
  if (swimmerCount === 3) {
    return (
      <p
        className="text-xs text-text-secondary mt-2"
        data-testid="length-for-group-hint"
      >
        3 swimmers: 60 min only.
      </p>
    );
  }
  if (swimmerCount >= 4) {
    if (!allowFourKidLessons) {
      return (
        <p
          className="text-xs text-text-secondary mt-2"
          data-testid="length-for-group-hint"
        >
          4-swimmer lessons are by arrangement. Message Coach Jason to set one up.
        </p>
      );
    }
    return (
      <p
        className="text-xs text-text-secondary mt-2"
        data-testid="length-for-group-hint"
      >
        4 swimmers: 60 min only.
      </p>
    );
  }
  return null;
}

function CheckIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="1.5,6 5,9.5 10.5,2.5" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <line x1="6" y1="1" x2="6" y2="11" />
      <line x1="1" y1="6" x2="11" y2="6" />
    </svg>
  );
}

export default function CalendarConfigRow({
  locations,
  swimmers,
  locationId,
  defaultLocationId = null,
  closedLocationIds,
  durationMinutes,
  swimmerIds,
  allowedLengths,
  allowFourKidLessons = true,
  hasHomePool = true,
  swimmerErrorNonce,
  swimmerLabel = "Who\u2019s swimming",
  durationLabel = "Length",
  isLoading,
  onLocationChange,
  onDurationChange,
  onSwimmersChange,
}: Props) {
  const swimmerSectionRef = useRef<HTMLDivElement>(null);
  const firstSwimmerChipRef = useRef<HTMLButtonElement>(null);
  const poolSectionRef = useRef<HTMLDivElement>(null);
  const [highlight, setHighlight] = useState(false);
  const [poolPickerOpen, setPoolPickerOpen] = useState(false);
  const errorVisible = swimmerErrorNonce > 0 && swimmerIds.length === 0;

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

  useEffect(() => {
    if (swimmerErrorNonce === 0) return;
    if (swimmerIds.length !== 0) return;
    // Flip highlight off before on so a repeat tap with the same nonce-after-
    // selection pattern still restarts the transition. React batches both
    // state updates, so this still fires exactly once per nonce bump.
    setHighlight(false);
    swimmerSectionRef.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    firstSwimmerChipRef.current?.focus({ preventScroll: true });
    const start = requestAnimationFrame(() => setHighlight(true));
    const timer = setTimeout(() => setHighlight(false), HIGHLIGHT_MS);
    return () => {
      cancelAnimationFrame(start);
      clearTimeout(timer);
    };
  }, [swimmerErrorNonce, swimmerIds.length]);

  function toggleSwimmer(id: string) {
    if (swimmerIds.includes(id)) {
      onSwimmersChange(swimmerIds.filter((existing) => existing !== id));
    } else {
      onSwimmersChange([...swimmerIds, id]);
    }
  }

  const isFamilyLesson = swimmerIds.length >= 2;
  const selectedLocation =
    locations.find((location) => location.id === locationId) ?? null;
  const selectedLocationName =
    selectedLocation?.name ?? (locations.length > 0 ? locations[0]?.name ?? "" : "");
  const showPoolRow = locations.length >= 1;
  const canChangePool = locations.length > 1;

  return (
    <div className="rounded-card border border-border bg-background">
      {swimmers.length > 0 && (
        <div
          ref={swimmerSectionRef}
          data-highlight={highlight ? "true" : undefined}
          data-testid="swimmer-picker"
          className={`p-4 tablet:p-5 transition-shadow duration-300 motion-reduce:transition-none ${
            highlight ? "ring-2 ring-danger bg-danger/5 rounded-card" : ""
          }`}
        >
          <p className={LABEL}>{swimmerLabel}</p>
          {swimmers.length > 1 && (
            <p className="text-xs text-text-secondary mb-2 -mt-1">
              Tap everyone who&rsquo;s swimming
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {swimmers.map((swimmer, index) => {
              const isActive = swimmerIds.includes(swimmer.id);
              return (
                <button
                  key={swimmer.id}
                  ref={index === 0 ? firstSwimmerChipRef : undefined}
                  type="button"
                  onClick={() => toggleSwimmer(swimmer.id)}
                  disabled={isLoading}
                  aria-pressed={isActive}
                  className={[
                    CHIP_BASE,
                    isActive
                      ? CHIP_ACTIVE
                      : "border-dashed border-border text-text-secondary hover:bg-surface-soft",
                  ].join(" ")}
                >
                  {isActive ? <CheckIcon /> : <PlusIcon />}
                  {swimmer.firstName} {swimmer.lastName}
                </button>
              );
            })}
          </div>
          {isFamilyLesson && (
            <p className="text-xs text-text-secondary mt-2">
              Family lesson &middot; {swimmerIds.length}
            </p>
          )}
          {errorVisible && (
            <p
              role="alert"
              className="text-sm font-semibold text-danger mt-2"
              data-testid="swimmer-error"
            >
              Pick who&rsquo;s swimming first.
            </p>
          )}
        </div>
      )}

      <div
        className={`p-4 tablet:p-5 ${swimmers.length > 0 ? "border-t border-border" : ""}`}
      >
        <p className={LABEL}>{durationLabel}</p>
        <div className="flex flex-wrap gap-2">
          {DURATIONS.map((minutes) => {
            const lengthBlocked =
              allowedLengths !== undefined && !allowedLengths.has(minutes);
            return (
              <button
                key={minutes}
                type="button"
                onClick={() => onDurationChange(minutes)}
                disabled={isLoading || lengthBlocked}
                aria-disabled={lengthBlocked}
                data-blocked={lengthBlocked ? "true" : undefined}
                className={`${CHIP_BASE} ${durationMinutes === minutes ? CHIP_ACTIVE : CHIP_INACTIVE}`}
              >
                {minutes} min
              </button>
            );
          })}
        </div>
        <LengthForGroupHint
          swimmerCount={swimmerIds.length}
          allowFourKidLessons={allowFourKidLessons}
        />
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
              className="w-full p-4 tablet:p-5 flex items-center justify-between gap-3 text-left cursor-pointer transition-colors duration-150 motion-reduce:transition-none hover:bg-surface-soft disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide">
                  Pool
                </p>
                <p
                  className="text-sm font-semibold text-text mt-1 truncate"
                  data-testid="pool-row-selected"
                >
                  {selectedLocationName || "No pool selected"}
                </p>
              </div>
              <span className="shrink-0 text-sm font-semibold text-link flex items-center gap-1">
                Change
                <span
                  aria-hidden="true"
                  className={`inline-block transition-transform duration-150 motion-reduce:transition-none ${poolPickerOpen ? "rotate-90" : ""}`}
                >
                  ›
                </span>
              </span>
            </button>
          ) : (
            <div className="p-4 tablet:p-5">
              <p className="text-xs font-semibold text-text-secondary uppercase tracking-wide">
                Pool
              </p>
              <p
                className="text-sm font-semibold text-text mt-1 truncate"
                data-testid="pool-row-selected"
              >
                {selectedLocationName || "No pool selected"}
              </p>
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
              className="absolute left-3 right-3 tablet:left-4 tablet:right-4 top-full -mt-1 z-20 bg-background border border-border rounded-card shadow-lg p-1 max-h-80 overflow-y-auto flex flex-col"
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
                        <span className="text-xs font-bold uppercase tracking-wider text-accent shrink-0">
                          Default
                        </span>
                      )}
                      {isClosed && (
                        <span className="text-xs font-bold uppercase tracking-wider text-text-secondary shrink-0">
                          Closed
                        </span>
                      )}
                      {location.isHomePool && (
                        <span className="text-xs font-bold uppercase tracking-wider text-text-secondary shrink-0">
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
    </div>
  );
}
