"use client";

import { useActionState } from "react";

import { renameHouseholdAction } from "./actions";

interface Props {
  name: string;
  isOwner: boolean;
}

export default function RenameForm({ name, isOwner }: Props) {
  const [state, formAction, isPending] = useActionState(renameHouseholdAction, { status: "idle" });

  if (!isOwner) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-base text-text">{name}</p>
        <p className="text-sm text-text-secondary">Only the owner can rename the household.</p>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <p className="text-sm text-text-secondary">Shows on invite links.</p>

      <div className="flex flex-col tablet:flex-row gap-3 tablet:items-end">
        <div className="flex-1">
          <label htmlFor="household-name" className="sr-only">
            Household name
          </label>
          <input
            id="household-name"
            name="name"
            type="text"
            defaultValue={name}
            maxLength={50}
            required
            className="w-full h-[52px] px-4 rounded-[14px] border border-border bg-background text-text text-base focus:outline-none focus:ring-2 focus:ring-focus-ring focus:ring-offset-2 focus:ring-offset-surface-raised"
          />
        </div>
        <button
          type="submit"
          disabled={isPending}
          className="inline-flex items-center justify-center h-[52px] px-7 rounded-button bg-button-primary-background text-button-primary-text font-bold text-sm transition-opacity hover:opacity-90 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised"
        >
          {isPending ? "Saving\u2026" : "Save"}
        </button>
      </div>

      {state.status === "error" && (
        <p role="alert" aria-live="polite" className="text-sm text-danger">
          {state.message}
        </p>
      )}
      {state.status === "success" && (
        <p role="status" aria-live="polite" className="text-sm text-success">
          Name updated.
        </p>
      )}
    </form>
  );
}
