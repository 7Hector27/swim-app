"use client";

import { useRef, useState, useTransition } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { TimelineNote } from "@swim-app/shared";

import ConfirmDialog from "@/components/ConfirmDialog";
import { deleteNoteAction } from "@/lib/actions/notes";
import { noteTypeLabel } from "@/lib/noteTypes";
import type { SkillGroup } from "@/lib/skillGroups";
import ActionMenu from "../ActionMenu";
import { formatDayMonth, formatTimeOfDay, losAngelesDate } from "../helpers";
import NoteForm from "./NoteForm";
import styles from "./NoteRow.module.css";

interface NoteRowProps {
  swimmerId: string;
  note: TimelineNote;
  skillGroups: SkillGroup[];
  skillTag: ReactNode;
  isJustSaved: boolean;
}

export default function NoteRow({
  swimmerId,
  note,
  skillGroups,
  skillTag,
  isJustSaved,
}: NoteRowProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const writtenAt = `${formatDayMonth(losAngelesDate(note.createdAt))}, ${formatTimeOfDay(note.createdAt)}`;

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
    <li
      className={`${isJustSaved ? styles.saved : ""} flex items-start gap-2 py-3 pr-2 pl-4`}
    >
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-text-secondary">{noteTypeLabel(note.noteType)}</p>
        <p className="mt-1 text-base break-words whitespace-pre-line text-text">{note.body}</p>
        {skillTag}
      </div>
      <ActionMenu
        label={`Actions for the ${writtenAt} note`}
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
