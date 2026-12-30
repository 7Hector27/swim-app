"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { TimelineNote } from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import { deleteNoteAction } from "@/lib/actions/notes";
import { evaluationEditHref } from "@/lib/evaluationEditHref";
import type { SkillGroup } from "@/lib/skillGroups";
import ActionMenu from "../ActionMenu";
import { formatDayMonth, formatTimeOfDay, losAngelesDate } from "../helpers";
import { SwimmerIcon } from "../icons";
import { swimmerTabHref } from "../swimmerTabs";
import NoteForm from "./NoteForm";

interface NoteEntryProps {
  swimmerId: string;
  note: TimelineNote;
  skillGroups: SkillGroup[];
  skillLabels: ReadonlyMap<string, string>;
}

export default function NoteEntry({ swimmerId, note, skillGroups, skillLabels }: NoteEntryProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const time = formatTimeOfDay(note.createdAt);
  const links = noteLinks(note, swimmerId, skillLabels);

  function handleDelete() {
    setErrorMessage(null);
    startTransition(async () => {
      const result = await deleteNoteAction(swimmerId, note.id, { status: "idle" }, new FormData());
      if (result.status === "error") {
        setErrorMessage(result.message);
        return;
      }
      dialogRef.current?.close();
      router.refresh();
    });
  }

  if (isEditing) {
    return (
      <li>
        <NoteForm
          swimmerId={swimmerId}
          skillGroups={skillGroups}
          note={note}
          onDone={() => setIsEditing(false)}
        />
      </li>
    );
  }

  return (
    <li className="flex items-start gap-2">
      <div className="min-w-0 flex-1 pt-1">
        <p className="text-base break-words whitespace-pre-line text-text">{note.body}</p>
        <p className="flex flex-wrap items-center gap-x-4 text-sm text-text-secondary">
          {links.map((link) => (
            <Link
              key={link.label}
              href={link.href}
              className="inline-flex min-h-11 items-center gap-1.5 font-bold text-accent no-underline hover:text-link-hover tablet:min-h-8"
            >
              <SwimmerIcon name="link" size={14} />
              {link.label}
            </Link>
          ))}
          <time dateTime={note.createdAt}>{time}</time>
        </p>
      </div>
      <ActionMenu
        label={`Actions for the ${time} note`}
        surface="page"
        items={[
          { label: "Edit", onSelect: () => setIsEditing(true) },
          { label: "Delete", isDanger: true, onSelect: () => dialogRef.current?.showModal() },
        ]}
      />
      <ConfirmDialog
        dialogRef={dialogRef}
        title="Delete note?"
        description="This note will be permanently removed."
        confirmLabel="Delete"
        confirmDanger
        isPending={isPending}
        {...(errorMessage !== null && { errorMessage })}
        onConfirm={handleDelete}
        onCancel={() => dialogRef.current?.close()}
      />
    </li>
  );
}

function noteLinks(
  note: TimelineNote,
  swimmerId: string,
  skillLabels: ReadonlyMap<string, string>,
): { label: string; href: string }[] {
  const skillLabel = note.skillId === null ? undefined : skillLabels.get(note.skillId);
  return [
    ...(skillLabel === undefined
      ? []
      : [{ label: skillLabel, href: swimmerTabHref(swimmerId, "skills") }]),
    ...(note.lesson === null
      ? []
      : [
          {
            label: `Lesson ${formatDayMonth(losAngelesDate(note.lesson.startsAt))}`,
            href: `/coach/lessons/${note.lesson.id}`,
          },
        ]),
    ...(note.evaluation === null
      ? []
      : [
          {
            label: `Evaluation ${formatDayMonth(note.evaluation.sessionDate)}`,
            href: evaluationEditHref(
              { swimmerId, returnTo: swimmerTabHref(swimmerId, "notes") },
              note.evaluation.id,
            ),
          },
        ]),
  ];
}
