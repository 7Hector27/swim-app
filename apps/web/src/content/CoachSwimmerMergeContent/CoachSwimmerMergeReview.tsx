"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import type { League, MergePreviewResponse } from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";

import { performMergeAction } from "./actions";

interface Props {
  sourceId: string;
  preview: MergePreviewResponse;
}

const LEAGUE_LABELS: Record<League, string> = {
  club: "Club",
  summer_league: "Summer League",
};

function MovesSection({ counts }: { counts: MergePreviewResponse["counts"] }) {
  const rows: { label: string; count: number }[] = [
    { label: "evaluation sessions", count: counts.evaluationSessions },
    { label: "skill ratings", count: counts.skillRatings },
    { label: "coach notes", count: counts.coachNotes },
    { label: "meet times", count: counts.meetSwims },
    { label: "league registrations", count: counts.leagueRegistrations },
    { label: "club memberships", count: counts.swimmerClubs },
    { label: "evaluation drafts", count: counts.evaluationDrafts },
  ].filter((row) => row.count > 0);

  if (rows.length === 0) {
    return (
      <p className="text-sm text-text-secondary">
        Nothing to move. The source swimmer has no history yet.
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-1 text-sm text-text">
      {rows.map((row) => (
        <li key={row.label}>
          <span className="font-semibold">{row.count}</span> {row.label}
        </li>
      ))}
    </ul>
  );
}

function ConflictsSection({ conflicts }: { conflicts: MergePreviewResponse["conflicts"] }) {
  const rows: { label: string; count: number }[] = [
    { label: "league registrations", count: conflicts.skippedLeagueRegs },
    { label: "clubs", count: conflicts.skippedClubs },
    { label: "drafts", count: conflicts.skippedDrafts },
  ].filter((row) => row.count > 0);
  if (rows.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
        Skipped as duplicate (the family&apos;s row wins)
      </p>
      <ul className="flex flex-col gap-1 text-sm text-text">
        {rows.map((row) => (
          <li key={row.label}>
            <span className="font-semibold">{row.count}</span> {row.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SummaryPanel({
  title,
  firstName,
  lastName,
  birthDate,
  sex,
  clubNames,
  currentLeagues,
  secondaryLine,
  memberNames,
}: {
  title: string;
  firstName: string;
  lastName: string;
  birthDate: string;
  sex: "female" | "male";
  clubNames: string[];
  currentLeagues: League[];
  secondaryLine?: string;
  memberNames?: string[];
}) {
  return (
    <section
      aria-label={title}
      className="flex-1 min-w-0 rounded-lg border border-border bg-background p-4 flex flex-col gap-3"
    >
      <p className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
        {title}
      </p>
      <div>
        <p className="font-semibold text-text text-base">{firstName} {lastName}</p>
        {secondaryLine && (
          <p className="text-xs text-text-secondary">{secondaryLine}</p>
        )}
      </div>
      <dl className="flex flex-col gap-1 text-sm">
        <div className="flex gap-2">
          <dt className="text-text-secondary w-24">Birth date</dt>
          <dd className="text-text">{birthDate}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-text-secondary w-24">Sex</dt>
          <dd className="text-text capitalize">{sex}</dd>
        </div>
        {clubNames.length > 0 && (
          <div className="flex gap-2">
            <dt className="text-text-secondary w-24">Clubs</dt>
            <dd className="text-text">{clubNames.join(", ")}</dd>
          </div>
        )}
        {currentLeagues.length > 0 && (
          <div className="flex gap-2">
            <dt className="text-text-secondary w-24">Leagues</dt>
            <dd className="text-text">
              {currentLeagues.map((league) => LEAGUE_LABELS[league]).join(", ")}
            </dd>
          </div>
        )}
        {memberNames && memberNames.length > 0 && (
          <div className="flex gap-2">
            <dt className="text-text-secondary w-24">Parents</dt>
            <dd className="text-text">{memberNames.join(", ")}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}

export default function CoachSwimmerMergeReview({ sourceId, preview }: Props) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [confirmInput, setConfirmInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const expected = preview.destination.firstName.trim().toLowerCase();
  const typedMatches = confirmInput.trim().toLowerCase() === expected;

  const onConfirm = () => {
    if (!typedMatches) {
      setError(`Type ${preview.destination.firstName} to confirm.`);
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await performMergeAction(sourceId, preview.destination.id);
      if (result.ok) {
        router.push(`/coach/swimmers/${result.destinationId}`);
        return;
      }
      setError(result.message);
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <a
          href={`/coach/swimmers/${sourceId}`}
          className="text-sm text-link underline hover:text-link-hover"
        >
          <span aria-hidden>←</span> Back to {preview.source.firstName}
        </a>
      </div>

      <div>
        <h1 className="text-heading">Merge into a family&apos;s swimmer</h1>
        <p className="text-sm text-text-secondary mt-1">
          Confirm both profiles are the same kid. The source profile is
          deleted; the family&apos;s profile (name, birth date, household,
          balance, lessons) is not changed.
        </p>
      </div>

      <div className="flex flex-col tablet:flex-row gap-4">
        <SummaryPanel
          title="Source (unlinked)"
          firstName={preview.source.firstName}
          lastName={preview.source.lastName}
          birthDate={preview.source.birthDate}
          sex={preview.source.sex}
          clubNames={preview.source.clubNames}
          currentLeagues={preview.source.currentLeagues}
        />
        <SummaryPanel
          title="Destination (family)"
          firstName={preview.destination.firstName}
          lastName={preview.destination.lastName}
          birthDate={preview.destination.birthDate}
          sex={preview.destination.sex}
          clubNames={preview.destination.clubNames}
          currentLeagues={preview.destination.currentLeagues}
          secondaryLine={preview.destination.householdName}
          memberNames={preview.destination.memberNames}
        />
      </div>

      <section
        aria-label="Merge effect"
        className="rounded-lg border border-border bg-background p-4 flex flex-col gap-4"
      >
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-text-secondary mb-2">
            What will move
          </p>
          <MovesSection counts={preview.counts} />
        </div>
        <ConflictsSection conflicts={preview.conflicts} />
        <p className="text-xs text-danger font-semibold">
          This cannot be undone.
        </p>
      </section>

      <div>
        <button
          type="button"
          onClick={() => {
            setConfirmInput("");
            setError(null);
            dialogRef.current?.showModal();
          }}
          className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-button text-sm font-bold bg-button-primary-background text-button-primary-text"
        >
          Merge
        </button>
      </div>

      <ConfirmDialog
        dialogRef={dialogRef}
        title="Confirm merge"
        description={`Merging ${preview.source.firstName} ${preview.source.lastName} into ${preview.destination.firstName} ${preview.destination.lastName} (household ${preview.destination.householdName}).`}
        confirmLabel="Merge permanently"
        confirmPendingLabel="Merging…"
        confirmDanger
        isPending={pending}
        {...(error && { errorMessage: error })}
        onCancel={() => {
          dialogRef.current?.close();
        }}
        onConfirm={onConfirm}
      >
        <label
          htmlFor="merge-confirm-input"
          className="flex flex-col gap-2 text-sm text-text mt-2"
        >
          <span>
            Type the family swimmer&apos;s first name to confirm:{" "}
            <span className="font-bold">{preview.destination.firstName}</span>
          </span>
          <input
            id="merge-confirm-input"
            type="text"
            value={confirmInput}
            onChange={(event) => setConfirmInput(event.target.value)}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="h-11 px-3 rounded-button border border-border bg-background text-text text-base focus:outline focus:outline-2 focus:outline-focus-ring"
          />
        </label>
      </ConfirmDialog>
    </div>
  );
}
