import type { KeyboardEvent } from "react";

const STEP_BY_KEY: Record<string, number> = {
  ArrowLeft: -1,
  ArrowUp: -1,
  ArrowRight: 1,
  ArrowDown: 1,
};

// Arrow keys for a group of role="radio" buttons: moves focus to the next
// choice and picks it. Pair with tabIndex 0 on the chosen button and -1 on the
// rest, so the group is one Tab stop.
export function handleRadioGroupKeyDown(event: KeyboardEvent<HTMLElement>): void {
  const step = STEP_BY_KEY[event.key];
  if (step === undefined) return;
  event.preventDefault();
  const radios = [
    ...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)'),
  ];
  const currentIndex = radios.findIndex((radio) => radio.getAttribute("aria-checked") === "true");
  const next = radios[(currentIndex + step + radios.length) % radios.length];
  next?.focus();
  next?.click();
}
