// LAUNCH BLOCKER: every value here must be replaced before launch. The legal
// pages render them as they are, so a missed one is obvious on the page.
// Tracked in docs/launch-checklist.md. Changing one is a policy text change:
// bump the versions in packages/shared/src/schemas/policyAcceptance.ts.
export const LEGAL_PLACEHOLDERS = {
  businessName: "[LEGAL BUSINESS NAME]",
  policyEmail: "[POLICY CONTACT EMAIL]",
  governingLaw: "[GOVERNING LAW AND JURISDICTION]",
  fullUsePolicy: "[FULL USE POLICY]",
  privacyRights: "[PRIVACY RIGHTS: DELETION, CORRECTION, PORTABILITY]",
  liability: "[LIABILITY TERMS]",
} as const;
