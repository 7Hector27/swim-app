// Shared input styling for the two auth pages. Kept in the AuthShell
// folder so LoginContent and SignupContent import a single source of
// truth — a token or sizing tweak lands in one place.

export const AUTH_INPUT_CLASSES =
  "h-[52px] w-full px-4 rounded-[14px] border border-border bg-surface-raised text-text placeholder:text-text-secondary transition-[border-color,box-shadow] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring";

export const AUTH_PASSWORD_INPUT_CLASSES =
  "h-[52px] pl-4 pr-12 w-full rounded-[14px] border border-border bg-surface-raised text-text placeholder:text-text-secondary transition-[border-color,box-shadow] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring";
