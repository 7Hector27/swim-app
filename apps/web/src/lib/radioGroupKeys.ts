import type { KeyboardEvent } from "react";

// Arrow-key movement for the pill choice groups (role="radiogroup"). Returns
// the index to select next, or null when the key isn't one the group handles.
// Skips disabled choices and wraps at both ends.
export function nextRadioIndex(
  key: string,
  currentIndex: number,
  isDisabled: readonly boolean[],
): number | null {
  const count = isDisabled.length;
  let index: number;
  let step: 1 | -1;
  if (key === "ArrowRight" || key === "ArrowDown") {
    index = currentIndex + 1;
    step = 1;
  } else if (key === "ArrowLeft" || key === "ArrowUp") {
    index = currentIndex - 1;
    step = -1;
  } else if (key === "Home") {
    index = 0;
    step = 1;
  } else if (key === "End") {
    index = count - 1;
    step = -1;
  } else {
    return null;
  }
  for (let attempts = 0; attempts < count; attempts += 1) {
    const wrappedIndex = (index + count) % count;
    if (!isDisabled[wrappedIndex]) return wrappedIndex;
    index = wrappedIndex + step;
  }
  return null;
}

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
  // Counts from the focused choice, because nothing may be picked yet.
  const currentIndex = Math.max(radios.indexOf(event.target as HTMLButtonElement), 0);
  const next = radios[(currentIndex + step + radios.length) % radios.length];
  next?.focus();
  next?.click();
}
