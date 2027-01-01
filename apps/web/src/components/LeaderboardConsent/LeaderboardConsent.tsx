"use client";

import { useId } from "react";

import { pronounsFor } from "@/lib/pronouns";

// The parent or guardian checkbox for public leaderboards. Used by the add page
// after "Yes", by the edit page after "Show on leaderboards" and by the claim page
// after its switch is turned on. What they agree to is explained by
// LeaderboardFacts, which is always on screen.

export interface LeaderboardConsentProps {
  // Pass "" before the parent has typed a name; it reads "your swimmer" then.
  firstName: string;
  sex: "female" | "male" | null | undefined;
  checked: boolean;
  onChange: (next: boolean) => void;
}

export default function LeaderboardConsent({
  firstName,
  sex,
  checked,
  onChange,
}: LeaderboardConsentProps) {
  const pronouns = pronounsFor({ sex });
  const displayName = firstName.trim() || "your swimmer";
  const id = useId();

  return (
    <label htmlFor={id} className="flex items-start gap-3 text-sm text-text cursor-pointer">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 w-5 h-5 flex-shrink-0 accent-accent"
      />
      <span>
        I&rsquo;m {displayName}&rsquo;s parent or guardian and I agree to show {pronouns.object} on
        public leaderboards.
      </span>
    </label>
  );
}
