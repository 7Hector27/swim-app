// Decides what search engines may list (ADR 050). Only Vercel's production
// deployment is indexable. Dev, previews and local builds are not, and neither
// is anything we can't identify, so a missing variable hides a site instead of
// exposing it.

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

export function isIndexableDeployment(vercelEnvironment: string | undefined): boolean {
  return vercelEnvironment === "production";
}

export function noindexHeaderRules(vercelEnvironment: string | undefined): HeaderRule[] {
  if (!isIndexableDeployment(vercelEnvironment)) {
    return [{ source: "/:path*", headers: [NOINDEX_HEADER] }];
  }
  return PRIVATE_PATHS.map((path) => ({
    source: `${path}/:path*`,
    headers: [NOINDEX_HEADER],
  }));
}
