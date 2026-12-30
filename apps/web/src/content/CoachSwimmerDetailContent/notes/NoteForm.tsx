"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { CoachNoteType, TimelineNote } from "@swim-app/shared";

import { createNoteAction, updateNoteAction } from "@/lib/actions/notes";
import { NOTE_TYPES } from "@/lib/noteTypes";
import type { SkillGroup } from "@/lib/skillGroups";
import { PRESS } from "../cardStyles";
import PillSelect from "../PillSelect";
import SkillLinkSelect from "./SkillLinkSelect";

export interface SavedNote {
  noteType: CoachNoteType;
  skillId: string | null;
}

interface NoteFormProps {
  swimmerId: string;
  skillGroups: SkillGroup[];
  // Set to edit a note. Left out to write a new one.
  note?: TimelineNote;
  onDone?: () => void;
  // Called after a new note is saved, before the page reloads its notes.
  onSaved?: (saved: SavedNote) => void;
}

export default function NoteForm({ swimmerId, skillGroups, note, onDone, onSaved }: NoteFormProps) {
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [body, setBody] = useState(note?.body ?? "");
  const [noteType, setNoteType] = useState<CoachNoteType>(note?.noteType ?? "observation");
  const [skillId, setSkillId] = useState(note?.skillId ?? "");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const [isPending, startTransition] = useTransition();
  const isEditing = note !== undefined;

  useEffect(() => {
    if (isEditing) textareaRef.current?.focus();
  }, [isEditing]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setIsSaved(false);
    const formData = new FormData();
    formData.set("body", body);
    formData.set("skillId", skillId);
    formData.set("noteType", noteType);
    startTransition(async () => {
      const result = isEditing
        ? await updateNoteAction(swimmerId, note.id, { status: "idle" }, formData)
        : await createNoteAction(swimmerId, null, null, { status: "idle" }, formData);
      if (result.status === "error") {
        setErrorMessage(result.message);
        return;
      }
      if (!isEditing) {
        setBody("");
        setNoteType("observation");
        setSkillId("");
        setIsSaved(true);
        onSaved?.({ noteType, skillId: skillId === "" ? null : skillId });
      }
      router.refresh();
      onDone?.();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2">
      <div className="rounded-xl border border-accent p-2 has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-focus-ring">
        <textarea
          ref={textareaRef}
          name="body"
          rows={2}
          required
          value={body}
          onChange={(event) => {
            setBody(event.target.value);
            setIsSaved(false);
          }}
          disabled={isPending}
          aria-label={isEditing ? "Edit note" : "New note"}
          placeholder="What did you notice today?"
          className="block field-sizing-content min-h-20 w-full resize-none bg-transparent px-2 py-1.5 text-base text-text outline-none placeholder:text-text-secondary"
        />
        <div className="flex flex-wrap items-center gap-2">
          <PillSelect
            label="Note type"
            tone="soft"
            options={NOTE_TYPES}
            value={noteType}
            onChange={setNoteType}
            disabled={isPending}
          />
          {skillGroups.length > 0 && (
            <SkillLinkSelect
              skillGroups={skillGroups}
              value={skillId}
              onChange={setSkillId}
              disabled={isPending}
            />
          )}
          <div className="ml-auto flex gap-2">
            {isEditing && (
              <button
                type="button"
                onClick={onDone}
                disabled={isPending}
                className={`${PRESS} inline-flex min-h-11 items-center rounded-full px-4 text-sm font-bold text-text-secondary hover:text-heading`}
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={isPending}
              className={`${PRESS} inline-flex min-h-11 items-center justify-center rounded-full bg-button-primary-background px-5 text-sm font-bold text-button-primary-text disabled:opacity-60`}
            >
              {isPending ? "Saving…" : "Save note"}
            </button>
          </div>
        </div>
      </div>
      {errorMessage !== null && (
        <p role="alert" className="text-sm text-danger">
          {errorMessage}
        </p>
      )}
      {isSaved && (
        <p role="status" className="sr-only">
          Note saved.
        </p>
      )}
    </form>
  );
}
