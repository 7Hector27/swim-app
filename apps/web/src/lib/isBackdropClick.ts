import type { MouseEvent } from "react";

// True when a click on a native <dialog> landed on its backdrop. The target
// check matters: pressing Enter on a button inside the dialog fires a click at
// 0,0, which would otherwise count as outside and close the dialog.
export function isBackdropClick(event: MouseEvent<HTMLDialogElement>): boolean {
  if (event.target !== event.currentTarget) return false;
  const rect = event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}
