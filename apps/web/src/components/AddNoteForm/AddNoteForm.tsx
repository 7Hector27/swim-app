"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { CategoriesResponse, CoachNoteType } from "@swim-app/shared";

import { createNoteAction, type NoteActionState } from "@/lib/actions/notes";
import { buildSkillGroups } from "@/lib/skillGroups";

interface AddNoteFormProps {
  swimmerId: string;
  sessionId?: string;
  lessonId?: string;
  categories?: CategoriesResponse;
  // When provided, renders a small-label row above the controls. Omit to
  // let the containing section be the only heading (e.g. the Notes tab,
  // where a duplicate "Add note" label would read as noise).
  label?: string;
}

const NOTE_TYPES: { value: CoachNoteType; label: string }[] = [
  { value: "observation", label: "Observation" },
  { value: "correction", label: "Correction" },
  { value: "drill", label: "Drill" },
  { value: "recommendation", label: "Recommendation" },
];

const INITIAL: NoteActionState = { status: "idle" };

const selectClass =
  "rounded-lg border border-border bg-background text-text text-sm px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--color-focus-ring)] disabled:opacity-50";

export default function AddNoteForm({
  swimmerId,
  sessionId,
  lessonId,
  categories = [],
  label,
}: AddNoteFormProps) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const boundAction = createNoteAction.bind(null, swimmerId, sessionId ?? null, lessonId ?? null);
  const [state, formAction, isPending] = useActionState<NoteActionState, FormData>(boundAction, INITIAL);

  const [noteType, setNoteType] = useState<string>("observation");
  const [skillId, setSkillId] = useState<string>("");
  const [body, setBody] = useState<string>("");

  // Keep the type + skill selections after a successful save so a coach
  // writing several notes about the same skill doesn't have to repick
  // them. Only the body clears (and the controlled form state carries
  // the picks forward; formRef.reset() would wipe the <select>s).
  useEffect(() => {
    if (state.status === "success") {
      setBody("");
      router.refresh();
    }
  }, [state.status, router]);

  useEffect(() => {
    if (state.status === "error") {
      errorRef.current?.focus();
    }
  }, [state]);

  const skillGroups = useMemo(() => buildSkillGroups(categories).groups, [categories]);
  const hasAnySkills = skillGroups.some((group) => group.skills.length > 0);

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-3">
      {label !== undefined && (
        <span className="text-xs font-semibold text-text-secondary">{label}</span>
      )}

      <div className="flex gap-2 flex-wrap">
        <select
          name="noteType"
          value={noteType}
          onChange={(event) => setNoteType(event.target.value)}
          disabled={isPending}
          className={selectClass}
        >
          {NOTE_TYPES.map(({ value, label: optLabel }) => (
            <option key={value} value={value}>{optLabel}</option>
          ))}
        </select>

        {hasAnySkills && (
          <select
            name="skillId"
            value={skillId}
            onChange={(event) => setSkillId(event.target.value)}
            disabled={isPending}
            className={selectClass}
            aria-label="Tie to skill (optional)"
          >
            <option value="">No skill</option>
            {skillGroups.map((group) => (
              <optgroup key={group.categoryId} label={group.categoryName}>
                {group.skills.map((skill) => (
                  <option key={skill.id} value={skill.id}>{skill.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
        )}
      </div>

      <textarea
        name="body"
        rows={3}
        required
        disabled={isPending}
        placeholder="Write a note…"
        aria-label={label ?? "Add note"}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        className="w-full rounded-lg border border-border bg-background text-text text-sm px-3 py-2 resize-none placeholder:text-text-secondary focus:outline-none focus:ring-2 focus:ring-[var(--color-focus-ring)] disabled:opacity-50"
      />

      {state.status === "error" && (
        <p
          ref={errorRef}
          role="alert"
          aria-live="assertive"
          tabIndex={-1}
          style={{ outline: "none" }}
          className="text-sm text-danger"
        >
          {state.message}
        </p>
      )}
      {state.status === "success" && (
        <p className="text-sm text-success" role="status">Note saved.</p>
      )}

      <button
        type="submit"
        disabled={isPending}
        className="self-start inline-flex items-center justify-center px-4 min-h-[36px] text-sm font-bold rounded-[var(--radius-button)] disabled:opacity-50"
        style={{
          backgroundColor: "var(--color-button-primary-background)",
          color: "var(--color-button-primary-text)",
        }}
      >
        {isPending ? "Saving…" : "Save note"}
      </button>
    </form>
  );
}
