"use client";

import { useId } from "react";

// A pill segmented control backed by real <input type="radio"> elements.
// The visible labels sit on top of visually-hidden (but focusable) inputs,
// so the browser gives us free Left/Right/Up/Down arrow-key navigation
// between options, free focus-visible outlining on tab, and real name=
// value in FormData on form submit. That last part is the reason we
// aren't reusing the inline <button role="radio"> pattern the swimmer
// page's chart toggles use — those are client-state only and can't ride
// a <form action={...}> to the server.
//
// The three existing button-radio toggles (TimesPanel's Close up / From
// 0, StrokesCard's two toggles, BalanceCoverage's group-size) stay on
// their current pattern for now because they never submit a value. A
// future task can migrate them once there's appetite.

export interface SegmentedControlOption<T extends string> {
  value: T;
  label: string;
  // Optional override used when the visible label differs from what
  // assistive tech should hear (e.g. a short "F" / "M" with
  // aria-label "Female" / "Male"). Falls back to `label`.
  ariaLabel?: string;
}

interface CommonProps<T extends string> {
  name: string;
  // Legend is visible by default. Pass `visuallyHiddenLegend` to hide
  // it visually while keeping it available to screen readers.
  legend: string;
  visuallyHiddenLegend?: boolean;
  helper?: string;
  // Longer explanation, such as a list, between the helper and the choices.
  details?: React.ReactNode;
  options: SegmentedControlOption<T>[];
  required?: boolean;
  disabled?: boolean;
  // Rendered under the control. `id` is attached so form errors can
  // reference it via aria-describedby.
  errorMessage?: string;
  errorId?: string;
  describedById?: string;
}

interface ControlledProps<T extends string> extends CommonProps<T> {
  value: T | null;
  onChange: (next: T) => void;
  defaultValue?: never;
}

interface UncontrolledProps<T extends string> extends CommonProps<T> {
  value?: never;
  onChange?: never;
  defaultValue?: T;
}

export type SegmentedControlProps<T extends string> =
  | ControlledProps<T>
  | UncontrolledProps<T>;

export default function SegmentedControl<T extends string>(props: SegmentedControlProps<T>) {
  const {
    name,
    legend,
    visuallyHiddenLegend,
    helper,
    details,
    options,
    required,
    disabled,
    errorMessage,
    errorId,
    describedById,
  } = props;

  const controlledValue: T | null | undefined = "value" in props ? props.value : undefined;
  const controlledOnChange: ((next: T) => void) | undefined =
    "onChange" in props ? props.onChange : undefined;
  const generatedHelperId = useId();
  const helperId = helper ? generatedHelperId : undefined;
  const generatedDetailsId = useId();
  const detailsId = details ? generatedDetailsId : undefined;
  const describedBy = [helperId, detailsId, errorMessage ? errorId : null, describedById]
    .filter(Boolean)
    .join(" ")
    .trim();

  return (
    <fieldset className="m-0 p-0 border-0 flex flex-col gap-1.5" disabled={disabled}>
      <legend
        className={
          visuallyHiddenLegend
            ? "sr-only"
            : "text-sm font-semibold text-text px-0"
        }
      >
        {legend}
      </legend>
      {helper && (
        <p id={helperId} className="text-xs text-text-secondary">
          {helper}
        </p>
      )}
      {details && (
        <div id={detailsId} className="mb-2">
          {details}
        </div>
      )}
      <div
        className="inline-flex p-1 rounded-full bg-surface-soft border border-border self-start"
        role="group"
      >
        {options.map((option) => {
          const checked = controlledOnChange ? controlledValue === option.value : undefined;
          const defaultValue = !controlledOnChange && "defaultValue" in props ? props.defaultValue : undefined;
          const defaultChecked = defaultValue === option.value ? true : undefined;
          return (
            <label
              key={option.value}
              className="relative inline-flex items-center justify-center min-h-11 px-4 rounded-full text-sm font-bold cursor-pointer select-none text-text-secondary has-[:checked]:bg-section has-[:checked]:text-text-on-section has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus-ring has-[:focus-visible]:outline-offset-2"
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                aria-label={option.ariaLabel ?? option.label}
                {...(controlledOnChange
                  ? { checked, onChange: () => controlledOnChange(option.value) }
                  : { defaultChecked })}
                required={required}
                {...(describedBy && { "aria-describedby": describedBy })}
                className="sr-only"
              />
              {option.label}
            </label>
          );
        })}
      </div>
      {errorMessage && (
        <p id={errorId} role="alert" className="text-sm text-danger">
          {errorMessage}
        </p>
      )}
    </fieldset>
  );
}
