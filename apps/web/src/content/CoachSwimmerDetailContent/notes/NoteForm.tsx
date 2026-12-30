"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { TimelineNote } from "@swim-app/shared";

import { createNoteAction, updateNoteAction } from "@/lib/actions/notes";
import type { SkillGroup } from "@/lib/skillGroups";
import SkillLinkSelect from "./SkillLinkSelect";

interface NoteFormProps {
  swimmerId: string;
  skillGroups: SkillGroup[];
  // Set to edit a note. Left out to write a new one.
  note?: TimelineNote;
  onDone?: () => void;
}

export default function NoteForm({ swimmerId, skillGroups, note, onDone }: NoteFormProps) {
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [body, setBody] = useState(note?.body ?? "");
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
    // The notebook has no types. An older note keeps the one it has.
    formData.set("noteType", note?.noteType ?? "observation");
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
        setIsSaved(true);
      }
      router.refresh();
      onDone?.();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2">
      <div
        className={`flex flex-col gap-3 ${isEditing ? "" : "rounded-card border border-border bg-surface-raised p-3 tablet:flex-row tablet:items-center"}`}
      >
        <textarea
          ref={textareaRef}
          name="body"
          rows={1}
          required
          value={body}
          onChange={(event) => {
            setBody(event.target.value);
            setIsSaved(false);
          }}
          disabled={isPending}
          aria-label={isEditing ? "Edit note" : "New note"}
          placeholder="What did you notice today?"
          className="field-sizing-content min-h-12 min-w-0 flex-1 resize-none rounded-xl border border-border bg-surface-soft px-4 py-3 text-base text-text placeholder:text-text-secondary focus-visible:outline-2 focus-visible:outline-focus-ring"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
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
                className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-bold text-text-secondary hover:text-heading"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={isPending}
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-button-primary-background px-5 text-sm font-bold text-button-primary-text transition-transform duration-150 ease-out active:scale-[0.97] disabled:opacity-60"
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
        <p role="status" className="text-sm text-success">
          Note saved.
        </p>
      )}
    </form>
  );
}
