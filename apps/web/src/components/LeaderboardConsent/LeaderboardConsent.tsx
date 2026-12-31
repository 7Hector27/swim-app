"use client";

import { useId } from "react";

import { pronounsFor } from "@/lib/pronouns";

// Shared 3-bullet + consent-checkbox block used by both the Edit
// swimmer page's confirm box and the Add swimmer page's Privacy card.
// Rendered as a Fragment so each caller wraps it in whatever shell
// makes sense: the Edit flow puts it inside a <div role="region"
// aria-labelledby> alongside its own heading + Submit/Cancel buttons;
// the Add flow drops it into the Privacy card body when the parent
// picks "Yes."
//
// Copy is shared verbatim so parents see the same promises on both
// pages. Bullet 3 intentionally stays "anytime. It takes about a
// minute." (rather than naming the Edit page) because the sentence is
// accurate from either entry point, and the minute note doubles as the
// propagation hint the leaderboard needs anyway.

export interface LeaderboardConsentProps {
  // Swimmer's first name. Pass "" before the parent has typed one — the
  // component falls back to "your swimmer" in the sentences that
  // address the swimmer by name.
  firstName: string;
  // Last initial for the "<First> <L>." preview in bullet 1. Empty
  // string is fine; the component drops the initial segment in that
  // case so we never render "Lily ." or similar.
  lastName: string;
  sex: "female" | "male" | null | undefined;
  checked: boolean;
  onChange: (next: boolean) => void;
  // Stable id for the checkbox so a surrounding form or label can
  // reference it via aria-labelledby. Defaults to a generated id.
  checkboxId?: string;
}

export default function LeaderboardConsent({
  firstName,
  lastName,
  sex,
  checked,
  onChange,
  checkboxId,
}: LeaderboardConsentProps) {
  const pronouns = pronounsFor({ sex });
  const trimmedFirst = firstName.trim();
  const displayName = trimmedFirst || "your swimmer";
  const lastInitial = lastName[0]?.toUpperCase() ?? "";
  // "Lily C." when both parts are present; "Lily" when the parent has
  // typed a first name but not a last; "your swimmer" when neither.
  const quotedPreview = trimmedFirst
    ? lastInitial
      ? `${trimmedFirst} ${lastInitial}.`
      : trimmedFirst
    : displayName;

  const generatedId = useId();
  const id = checkboxId ?? generatedId;

  return (
    <>
      <ul className="m-0 pl-5 flex flex-col gap-1.5 text-sm text-text-secondary">
        <li>
          Anyone can see &ldquo;{quotedPreview}&rdquo;, {pronouns.possessive} age group and{" "}
          {pronouns.possessive} meet times.
        </li>
        <li>
          {capitalize(pronouns.possessive)} full name, birthday, photo and club details stay
          private.
        </li>
        <li>You can remove {pronouns.object} anytime. It takes about a minute.</li>
      </ul>
      <label htmlFor={id} className="flex items-start gap-3 text-sm text-text cursor-pointer">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          className="mt-0.5 w-5 h-5 flex-shrink-0 accent-accent"
        />
        <span>
          I&rsquo;m {displayName}&rsquo;s parent or guardian and I agree to show{" "}
          {pronouns.object} on public leaderboards.
        </span>
      </label>
    </>
  );
}

function capitalize(input: string): string {
  if (input.length === 0) return input;
  return input[0]!.toUpperCase() + input.slice(1);
}
