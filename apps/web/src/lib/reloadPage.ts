// On its own so tests can replace it: a test browser can't really reload.
export function reloadPage(): void {
  window.location.reload();
}
