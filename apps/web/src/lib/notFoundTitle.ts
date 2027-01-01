// For a page whose swimmer or lesson doesn't exist. The "not found" screen can't
// change the browser tab itself, because the page's title has already been sent.
export const NOT_FOUND_TITLE = "Page not found · Axiom Aquatics";

// The API answers 404 for something missing and 422 for an ID that could
// never be real, such as a mistyped address.
export function isMissing(status: number): boolean {
  return status === 404 || status === 422;
}
