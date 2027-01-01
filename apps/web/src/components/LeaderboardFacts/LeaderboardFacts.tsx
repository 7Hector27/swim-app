import { pronounsFor } from "@/lib/pronouns";

interface LeaderboardFactsProps {
  // Empty while the parent is still typing, or on a claim link.
  firstName: string;
  lastName: string;
  sex: "female" | "male" | null | undefined;
}

// What being on public leaderboards means. Always shown next to the question on
// the add, edit and claim pages, so parents read it before they choose. Keep it in step
// with what the public boards return (toPublicList in the API).
export default function LeaderboardFacts({ firstName, lastName, sex }: LeaderboardFactsProps) {
  const { possessive } = pronounsFor({ sex });
  const trimmedFirst = firstName.trim();
  const lastInitial = lastName.trim()[0]?.toUpperCase();
  const shownName =
    trimmedFirst && lastInitial ? (
      <>&ldquo;{`${trimmedFirst} ${lastInitial}.`}&rdquo;</>
    ) : (
      <>a first name and last initial, like &ldquo;Sam T.&rdquo;</>
    );

  return (
    <ul className="m-0 pl-5 list-disc flex flex-col gap-1.5 text-sm text-text-secondary">
      <li>
        Anyone can see {shownName}, {possessive} gender, age group, meet times, rank and time
        standards. No account is needed.
      </li>
      <li>
        {possessive[0]!.toUpperCase() + possessive.slice(1)} full name, birthday and photo stay
        private.
      </li>
      <li>You can turn this off anytime. It takes about a minute.</li>
    </ul>
  );
}
