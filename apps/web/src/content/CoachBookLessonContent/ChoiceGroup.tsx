"use client";

import { useId, type ReactNode } from "react";

export interface Choice<Value extends string> {
  value: Value;
  label: string;
  // Small extra after the label, like the HOME tag.
  tag?: ReactNode;
  isDisabled?: boolean;
}

interface Props<Value extends string> {
  label: string;
  // Segments fill the full width of one track. Chips wrap.
  look: "segments" | "chips";
  choices: readonly Choice<Value>[];
  value: Value | null;
  onChange: (value: Value) => void;
}

const SHARED =
  "relative flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-button text-center font-bold transition-[background-color,color,border-color,transform] duration-150 active:scale-[0.97] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus-ring has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 has-[:disabled]:active:scale-100 motion-reduce:transition-none motion-reduce:active:scale-100";

// Pick-one control on native radios, so arrow keys work without extra code.
export default function ChoiceGroup<Value extends string>({
  label,
  look,
  choices,
  value,
  onChange,
}: Props<Value>) {
  const groupName = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={
        look === "segments"
          ? "flex w-full gap-1 rounded-button bg-card-inset-bg p-1"
          : "flex flex-wrap gap-2"
      }
    >
      {choices.map((choice) => {
        const isSelected = choice.value === value;
        const surface =
          look === "segments"
            ? `min-w-0 flex-1 whitespace-nowrap px-1 text-[13px] tablet:px-2 tablet:text-sm ${
                isSelected
                  ? "bg-card-raised-bg text-heading"
                  : "text-text-secondary hover:text-heading"
              }`
            : `border px-4 text-sm ${
                isSelected
                  ? "border-accent bg-accent text-on-accent"
                  : "border-card-raised-border text-heading hover:bg-card-inset-bg"
              }`;
        return (
          <label key={choice.value} className={`${SHARED} ${surface}`}>
            <input
              type="radio"
              name={groupName}
              value={choice.value}
              checked={isSelected}
              disabled={choice.isDisabled ?? false}
              onChange={() => onChange(choice.value)}
              className="sr-only"
            />
            {choice.label}
            {choice.tag}
          </label>
        );
      })}
    </div>
  );
}
