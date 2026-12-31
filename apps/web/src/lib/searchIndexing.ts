// Decides what search engines may list (ADR 050). Only a deployment that sets
// NEXT_PUBLIC_APP_ENV=prod is indexable. Everything else is hidden, so a missing
// variable hides a site instead of exposing it.

interface HeaderRule {
  source: string;
  headers: Array<{ key: string; value: string }>;
}

const NOINDEX_HEADER = { key: "X-Robots-Tag", value: "noindex, nofollow" };

// Signed-in areas, plus links that carry a token or belong to one person.
export const PRIVATE_PATHS = [
  "/account",
  "/api",
  "/auth",
  "/calendar",
  "/claim",
  "/coach",
  "/dashboard",
  "/forgot-password",
  "/household",
  "/invite",
  "/policy-updated",
] as const;

export const PUBLIC_PATHS = [
  "/",
  "/lessons",
  "/pricing",
  "/faq",
  "/privacy",
  "/terms",
  "/refund-policy",
] as const;

export function isIndexableDeployment(appEnvironment: string | undefined): boolean {
  return appEnvironment === "prod";
}

export function noindexHeaderRules(appEnvironment: string | undefined): HeaderRule[] {
  if (!isIndexableDeployment(appEnvironment)) {
    return [{ source: "/:path*", headers: [NOINDEX_HEADER] }];
  }
  return PRIVATE_PATHS.map((path) => ({
    source: `${path}/:path*`,
    headers: [NOINDEX_HEADER],
  }));
}
