"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
  type ClaimLinkInfo,
  type CoachHouseholdSearchResult,
  COACH_HOUSEHOLD_SEARCH_MIN_LENGTH,
} from "@swim-app/shared";

import ClaimLinkCard from "./ClaimLinkCard";
import {
  deleteCoachSwimmer,
  linkCoachSwimmer,
  searchHouseholdsForLinkAction,
} from "./unlinkedActions";

type Panel = "none" | "link" | "claim" | "delete";
type LinkStep = "search" | "confirm";

interface Props {
  swimmerId: string;
  swimmerFirstName: string;
  initialClaimLink: ClaimLinkInfo | null;
}

const DEBOUNCE_MS = 220;

function familyDisplayName(household: CoachHouseholdSearchResult): string {
  const [firstMember] = household.memberFullNames;
  if (firstMember) return firstMember;
  return household.householdName;
}

export default function NotLinkedCard({
  swimmerId,
  swimmerFirstName,
  initialClaimLink,
}: Props) {
  const [panel, setPanel] = useState<Panel>("none");

  // Link flow state.
  const [linkStep, setLinkStep] = useState<LinkStep>("search");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CoachHouseholdSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchErrored, setSearchErrored] = useState(false);
  const [selected, setSelected] = useState<CoachHouseholdSearchResult | null>(null);
  const searchTokenRef = useRef(0);

  // Delete flow state.
  const [confirmFirstName, setConfirmFirstName] = useState("");

  // Shared.
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (panel !== "link" || linkStep !== "search") return;
    const trimmed = query.trim();
    if (trimmed.length < COACH_HOUSEHOLD_SEARCH_MIN_LENGTH) {
      setResults([]);
      setIsSearching(false);
      setSearchErrored(false);
      return;
    }
    setIsSearching(true);
    setSearchErrored(false);
    const token = ++searchTokenRef.current;
    const timer = setTimeout(async () => {
      const result = await searchHouseholdsForLinkAction(trimmed);
      if (token !== searchTokenRef.current) return;
      if (result.ok) {
        setResults(result.data);
      } else {
        setResults([]);
        setSearchErrored(true);
      }
      setIsSearching(false);
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, panel, linkStep]);

  const resetLink = () => {
    setLinkStep("search");
    setQuery("");
    setResults([]);
    setSelected(null);
    setActionError(null);
  };

  const confirmLink = () => {
    if (!selected) return;
    setActionError(null);
    startTransition(async () => {
      const result = await linkCoachSwimmer(swimmerId, selected.householdId);
      if (result.ok) {
        window.location.reload();
        return;
      }
      setActionError(result.message);
    });
  };

  const onDelete = () => {
    setActionError(null);
    const expected = swimmerFirstName.trim().toLowerCase();
    if (confirmFirstName.trim().toLowerCase() !== expected) {
      setActionError(`Type ${swimmerFirstName} to confirm.`);
      return;
    }
    startTransition(async () => {
      const result = await deleteCoachSwimmer(swimmerId);
      if (result.ok) {
        window.location.assign("/coach/swimmers");
        return;
      }
      setActionError(result.message);
    });
  };

  const trimmed = query.trim();
  const showMinLengthHint =
    trimmed.length > 0 && trimmed.length < COACH_HOUSEHOLD_SEARCH_MIN_LENGTH;
  const showEmptyResults =
    trimmed.length >= COACH_HOUSEHOLD_SEARCH_MIN_LENGTH &&
    !isSearching &&
    !searchErrored &&
    results.length === 0;

  return (
    <section
      aria-label="Not linked to a family"
      className="rounded-lg border border-accent bg-accent-weak p-4 flex flex-col gap-3"
    >
      <h2 className="text-sm font-bold text-text">Not linked to a family</h2>
      <p className="text-sm text-text-secondary">
        This swimmer is tracked but not yet connected to a household. Link them
        now if the family already has an account, or delete this profile.
      </p>

      {panel === "none" && (
        <div className="flex gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setPanel("link");
              resetLink();
            }}
            className="rounded-button px-3 min-h-[40px] text-sm font-semibold bg-button-primary-background text-button-primary-text"
          >
            Link to a family
          </button>
          <button
            type="button"
            onClick={() => {
              setPanel("claim");
              setActionError(null);
            }}
            className="rounded-button px-3 min-h-[40px] text-sm font-semibold border border-border text-text"
          >
            {initialClaimLink ? "Manage claim link" : "Create claim link"}
          </button>
          <a
            href={`/coach/swimmers/${swimmerId}/merge`}
            className="inline-flex items-center justify-center rounded-button px-3 min-h-[40px] text-sm font-semibold border border-border text-text"
          >
            Merge into a family&apos;s swimmer
          </a>
          <button
            type="button"
            onClick={() => {
              setPanel("delete");
              setActionError(null);
            }}
            className="rounded-button px-3 min-h-[40px] text-sm font-semibold border border-error text-error"
          >
            Delete swimmer
          </button>
        </div>
      )}

      {panel === "claim" && (
        <div className="flex flex-col gap-3">
          <ClaimLinkCard swimmerId={swimmerId} initialLink={initialClaimLink} />
          <div>
            <button
              type="button"
              onClick={() => setPanel("none")}
              className="text-sm text-text-secondary underline"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {panel === "link" && linkStep === "search" && (
        <div className="flex flex-col gap-3">
          <label htmlFor="link-household-search" className="sr-only">
            Search families
          </label>
          <input
            id="link-household-search"
            type="search"
            inputMode="search"
            autoComplete="off"
            placeholder="Search by swimmer or parent name"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-11 px-3 rounded-button border border-border bg-background text-text text-base focus:outline focus:outline-2 focus:outline-focus-ring"
          />

          {isSearching && (
            <p className="text-sm text-text-secondary" aria-live="polite">
              Searching.
            </p>
          )}
          {showMinLengthHint && (
            <p className="text-sm text-text-secondary">
              Keep typing: at least 2 characters.
            </p>
          )}
          {showEmptyResults && (
            <p className="text-sm text-text-secondary">
              No households found. Try a parent name.
            </p>
          )}
          {searchErrored && !isSearching && (
            <p className="text-sm text-error">Could not run that search. Try again.</p>
          )}

          <ul className="flex flex-col gap-2">
            {results.map((household) => (
              <li key={household.householdId}>
                <button
                  type="button"
                  onClick={() => {
                    setSelected(household);
                    setLinkStep("confirm");
                    setActionError(null);
                  }}
                  className="w-full text-left rounded-card border border-border bg-background hover:bg-surface-soft p-3 transition-colors"
                >
                  <p className="font-semibold text-text text-sm">
                    {household.householdName}
                  </p>
                  {household.memberFullNames.length > 0 && (
                    <p className="text-xs text-text-secondary mt-0.5">
                      {household.memberFullNames.join(", ")}
                    </p>
                  )}
                </button>
              </li>
            ))}
          </ul>

          <div>
            <button
              type="button"
              onClick={() => setPanel("none")}
              className="text-sm text-text-secondary underline"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {panel === "link" && linkStep === "confirm" && selected && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-text">
            Link <span className="font-bold">{swimmerFirstName}</span> to{" "}
            <span className="font-bold">{selected.householdName}</span>
            {selected.memberFullNames.length > 0 && (
              <>
                {" "}
                <span className="text-text-secondary">
                  ({familyDisplayName(selected)})
                </span>
              </>
            )}
            ?
          </p>
          <p className="text-sm text-text-secondary">
            The household&apos;s owner and managers will receive an email letting
            them know you added this swimmer to their family.
          </p>
          {actionError && <p className="text-error text-xs">{actionError}</p>}
          <div className="flex gap-2 flex-wrap">
            <button
              type="button"
              onClick={confirmLink}
              disabled={pending}
              className="rounded-button px-3 min-h-[40px] text-sm font-semibold bg-button-primary-background text-button-primary-text disabled:opacity-60"
            >
              {pending ? "Linking." : "Confirm link"}
            </button>
            <button
              type="button"
              onClick={() => {
                setLinkStep("search");
                setActionError(null);
              }}
              className="rounded-button px-3 min-h-[40px] text-sm font-semibold border border-border text-text"
            >
              Back
            </button>
            <button
              type="button"
              onClick={() => setPanel("none")}
              className="rounded-button px-3 min-h-[40px] text-sm font-semibold border border-border text-text"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {panel === "delete" && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-text">
            Type <span className="font-bold">{swimmerFirstName}</span> to
            permanently delete this swimmer and all its evaluations, notes,
            and meet times. This cannot be undone.
          </p>
          <input
            type="text"
            value={confirmFirstName}
            onChange={(event) => setConfirmFirstName(event.target.value)}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="rounded-button border border-border bg-background text-text px-3 min-h-[40px]"
          />
          {actionError && <p className="text-error text-xs">{actionError}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onDelete}
              disabled={pending}
              className="rounded-button px-3 min-h-[40px] text-sm font-semibold border border-error text-error disabled:opacity-60"
            >
              {pending ? "Deleting." : "Delete permanently"}
            </button>
            <button
              type="button"
              onClick={() => {
                setPanel("none");
                setActionError(null);
              }}
              className="rounded-button px-3 min-h-[40px] text-sm font-semibold border border-border text-text"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
