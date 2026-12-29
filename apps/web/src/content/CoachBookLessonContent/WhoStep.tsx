"use client";

import { useEffect, useState } from "react";
import {
  COACH_HOUSEHOLD_SEARCH_MIN_LENGTH,
  type CoachHouseholdSearchResult,
} from "@swim-app/shared";

import InlineError from "@/components/InlineError";
import { formatDollars } from "@/lib/formatDollars";
import BookingCard from "./BookingCard";
import { searchHouseholdsAction } from "./actions";
import {
  activeSwimmers,
  familyLabel,
  matchedSwimmerId,
  MAX_SWIMMERS,
  pickedSwimmers,
  swimmerFullName,
  type FamilyDetails,
} from "./helpers";

interface Props {
  selectedHousehold: CoachHouseholdSearchResult | null;
  selectedSwimmerIds: string[];
  familyDetails: Readonly<Record<string, FamilyDetails>>;
  onResults: (householdIds: string[]) => void;
  // `matchedId` is the swimmer the search pointed at, if any.
  onSelectHousehold: (household: CoachHouseholdSearchResult, matchedId: string | null) => void;
  onToggleSwimmer: (swimmerId: string) => void;
  onContinue: () => void;
}

const DEBOUNCE_MS = 220;

export default function WhoStep({
  selectedHousehold,
  selectedSwimmerIds,
  familyDetails,
  onResults,
  onSelectHousehold,
  onToggleSwimmer,
  onContinue,
}: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CoachHouseholdSearchResult[]>([]);
  // Which search the results answer. A failed search stays distinct from an
  // empty one, so a broken server never reads as "no families".
  const [status, setStatus] = useState<"idle" | "searching" | "ready" | "error">("idle");
  const [retryCount, setRetryCount] = useState(0);

  const trimmedQuery = query.trim();
  const isSearchable = trimmedQuery.length >= COACH_HOUSEHOLD_SEARCH_MIN_LENGTH;

  useEffect(() => {
    if (!isSearchable) {
      setStatus("idle");
      return;
    }
    let cancelled = false;
    setStatus("searching");
    const timer = setTimeout(async () => {
      const result = await searchHouseholdsAction(trimmedQuery).catch(() => null);
      if (cancelled) return;
      if (result === null || !result.ok) {
        setStatus("error");
        return;
      }
      setResults(result.data);
      setStatus("ready");
      onResults(result.data.map((household) => household.householdId));
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmedQuery, isSearchable, retryCount, onResults]);

  // With no search running, keep the family already picked on screen.
  const shownHouseholds = !isSearchable
    ? selectedHousehold === null
      ? []
      : [selectedHousehold]
    : status === "error"
      ? []
      : results;
  const pickedNames =
    selectedHousehold === null
      ? ""
      : pickedSwimmers(selectedHousehold, selectedSwimmerIds).map(swimmerFullName).join(", ");

  return (
    <BookingCard labelledBy="who-heading" className="mx-auto w-full max-w-[720px]">
      <h2 id="who-heading" tabIndex={-1} className="text-2xl text-heading outline-none">
        Who&apos;s the lesson for?
      </h2>
      <label htmlFor="family-search" className="mt-1.5 block text-sm text-text-secondary">
        Search a swimmer or family. Archived swimmers don&apos;t show.
      </label>
      <div className="relative mt-3">
        <SearchIcon />
        <input
          id="family-search"
          type="search"
          autoComplete="off"
          placeholder="Swimmer or family name"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-[52px] w-full rounded-[14px] border border-accent bg-card-raised-bg pl-11 pr-4 text-base text-heading placeholder:text-text-secondary"
        />
      </div>

      <div aria-live="polite" className="text-sm text-text-secondary">
        {status === "searching" && <p className="mt-3">Searching…</p>}
        {trimmedQuery.length > 0 && !isSearchable && (
          <p className="mt-3">Keep typing: at least {COACH_HOUSEHOLD_SEARCH_MIN_LENGTH} characters.</p>
        )}
        {status === "ready" && results.length === 0 && (
          <p className="mt-3">No families found. Try a swimmer&apos;s first name.</p>
        )}
      </div>
      {status === "error" && (
        <InlineError
          className="mt-3"
          message="Couldn't run that search."
          onRetry={() => setRetryCount((count) => count + 1)}
        />
      )}

      {shownHouseholds.length > 0 && (
        <ul className="mt-3 flex flex-col gap-3">
          {shownHouseholds.map((household) => (
            <li key={household.householdId}>
              <FamilyCard
                household={household}
                details={familyDetails[household.householdId] ?? null}
                isSelected={household.householdId === selectedHousehold?.householdId}
                selectedSwimmerIds={selectedSwimmerIds}
                onSelect={() =>
                  onSelectHousehold(household, matchedSwimmerId(household, trimmedQuery))
                }
                onToggleSwimmer={onToggleSwimmer}
              />
            </li>
          ))}
        </ul>
      )}

      <div className="mt-5 flex items-center justify-between gap-4 border-t border-card-raised-border pt-4">
        <p className="min-w-0 text-sm text-text-secondary">{pickedNames || "No swimmer picked yet"}</p>
        <button
          type="button"
          disabled={pickedNames === ""}
          onClick={onContinue}
          className="inline-flex min-h-12 flex-none items-center gap-2 rounded-button bg-button-primary-background px-6 text-sm font-bold text-button-primary-text transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100 motion-reduce:transition-none"
        >
          Pick a time
          <ChevronIcon />
        </button>
      </div>
    </BookingCard>
  );
}

interface FamilyCardProps {
  household: CoachHouseholdSearchResult;
  details: FamilyDetails | null;
  isSelected: boolean;
  selectedSwimmerIds: string[];
  onSelect: () => void;
  onToggleSwimmer: (swimmerId: string) => void;
}

function FamilyCard({
  household,
  details,
  isSelected,
  selectedSwimmerIds,
  onSelect,
  onToggleSwimmer,
}: FamilyCardProps) {
  const swimmers = activeSwimmers(household);
  const header = (
    <span className="flex w-full items-start justify-between gap-4">
      <span className="min-w-0">
        <span className="block text-base font-bold text-heading">
          {familyLabel(household.householdName)}
        </span>
        {details !== null && details.ownerFullName !== null && (
          <span className="block text-sm text-text-secondary">{details.ownerFullName} · Owner</span>
        )}
        {!isSelected && (
          <span className="block text-sm text-text-secondary">
            {swimmers.length === 0
              ? "No active swimmers"
              : swimmers.map((swimmer) => swimmer.firstName).join(", ")}
          </span>
        )}
      </span>
      {details !== null && (
        <span className="flex-none text-right">
          <span className="block text-base font-bold tabular-nums text-heading">
            {formatDollars(details.balanceCents)}
          </span>
          <span className="block text-xs text-text-secondary">balance</span>
        </span>
      )}
    </span>
  );

  if (!isSelected) {
    return (
      <button
        type="button"
        onClick={onSelect}
        className="flex min-h-11 w-full rounded-[14px] border border-card-raised-border p-4 text-left transition-[background-color,transform] duration-150 hover:bg-card-inset-bg active:scale-[0.99] motion-reduce:transition-none"
      >
        {header}
      </button>
    );
  }

  const isFull = selectedSwimmerIds.length >= MAX_SWIMMERS;
  return (
    <div className="rounded-[14px] border border-accent p-4">
      {header}
      <div className="mt-3 border-t border-card-raised-border pt-3">
        {swimmers.length === 0 ? (
          <p className="text-sm text-text-secondary">This family has no active swimmers.</p>
        ) : (
          <>
            <p className="text-sm text-text-secondary">
              <span className="font-bold text-heading">Who&apos;s swimming?</span> Up to {MAX_SWIMMERS}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {swimmers.map((swimmer) => {
                const isPicked = selectedSwimmerIds.includes(swimmer.id);
                return (
                  <button
                    key={swimmer.id}
                    type="button"
                    aria-pressed={isPicked}
                    disabled={!isPicked && isFull}
                    onClick={() => onToggleSwimmer(swimmer.id)}
                    className={`inline-flex min-h-11 items-center gap-2 rounded-button border pr-4 text-sm font-bold transition-[background-color,color,transform] duration-150 active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100 motion-reduce:transition-none ${
                      isPicked
                        ? "border-accent bg-accent pl-2 text-on-accent"
                        : "border-card-raised-border pl-4 text-heading hover:bg-card-inset-bg"
                    }`}
                  >
                    {isPicked && <CheckIcon />}
                    {swimmer.firstName}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function SearchIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
      className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-text-secondary"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </svg>
  );
}

// Disc in the chip's text color with the chip's fill showing through as the
// check, so it contrasts in both themes.
function CheckIcon() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 28 28"
      aria-hidden="true"
      data-testid="picked-check"
      className="flex-none"
    >
      <circle cx="14" cy="14" r="14" fill="currentColor" />
      <path
        d="M8.75 14.4l3.5 3.5 7-7.4"
        fill="none"
        stroke="var(--color-accent)"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}
