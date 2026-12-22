"use client";

import { useActionState } from "react";

import { addCoachSwimmer, type AddCoachSwimmerState } from "./actions";

const initialState: AddCoachSwimmerState = { status: "idle" };

export default function AddCoachSwimmerContent() {
  const [state, action, pending] = useActionState(addCoachSwimmer, initialState);
  const fieldErrors =
    state.status === "field_errors" ? state.errors : undefined;
  const generalError = state.status === "error" ? state.message : null;

  return (
    <form action={action} className="flex flex-col gap-4 max-w-md">
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-semibold text-text">First name</span>
        <input
          type="text"
          name="firstName"
          autoComplete="off"
          required
          className="rounded-button border border-border bg-background text-text px-3 min-h-[44px]"
        />
        {fieldErrors?.firstName && (
          <span className="text-error text-xs">{fieldErrors.firstName}</span>
        )}
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-semibold text-text">Last name</span>
        <input
          type="text"
          name="lastName"
          autoComplete="off"
          required
          className="rounded-button border border-border bg-background text-text px-3 min-h-[44px]"
        />
        {fieldErrors?.lastName && (
          <span className="text-error text-xs">{fieldErrors.lastName}</span>
        )}
      </label>

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-semibold text-text">Birth date</span>
        <input
          type="date"
          name="birthDate"
          required
          className="rounded-button border border-border bg-background text-text px-3 min-h-[44px]"
        />
        {fieldErrors?.birthDate && (
          <span className="text-error text-xs">{fieldErrors.birthDate}</span>
        )}
      </label>

      <fieldset className="flex flex-col gap-2 text-sm">
        <legend className="font-semibold text-text">Gender</legend>
        <p className="text-xs text-text-secondary">
          Swim meets group events by gender, so this helps us compare your swimmer&rsquo;s times
          to the right standards.
        </p>
        <label className="inline-flex items-center gap-2">
          <input type="radio" name="sex" value="male" required />
          <span>Male</span>
        </label>
        <label className="inline-flex items-center gap-2">
          <input type="radio" name="sex" value="female" required />
          <span>Female</span>
        </label>
        {fieldErrors?.sex && (
          <span className="text-error text-xs">{fieldErrors.sex}</span>
        )}
      </fieldset>

      {generalError && <p className="text-error text-sm">{generalError}</p>}

      <div className="flex gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-button px-4 min-h-[44px] text-sm font-semibold bg-button-primary-background text-button-primary-text disabled:opacity-60"
        >
          {pending ? "Adding." : "Add swimmer"}
        </button>
        <a
          href="/coach/swimmers"
          className="rounded-button px-4 min-h-[44px] text-sm font-semibold border border-border text-text inline-flex items-center"
        >
          Cancel
        </a>
      </div>
    </form>
  );
}
