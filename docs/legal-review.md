# Legal review list

Flows where personal data leaves our system, is shared with third parties, or otherwise warrants a legal review. New rows land here whenever a feature adds a privacy surface — the list is the running index; details live in the linked ADRs and docs.

## Third-party PII flows

| Flow | Data | Third party | Added in |
|---|---|---|---|
| Home-pool drive-time computation | Full street address (line 1, city, state, zip) of family-owned home pools | Google Routes API (Compute Route Matrix) | ADR 044 |
| Jason's Google Calendar event descriptions for home-pool lessons | Full street address of family-owned home pools | Google Calendar API | ADR 040 (amendment) |
| Jason's Google Calendar event titles | Swimmer first names (minors) | Google Calendar API | ADR 027 |
| All account, lesson and balance emails | Recipient email address and email contents, including swimmer names | Resend | ADR 028 |
| Checkout + refund processing | Card metadata, charge history, email | Stripe (Checkout Sessions, Refunds, Webhooks) | ADR 036 |

## Internal sensitivities

| Topic | Summary | Reference |
|---|---|---|
| Coach-created minor profiles without a parent account | A coach can register a swimmer (minor) before any parent is linked to the household. No OAuth path for the minor. Access is coach-only until a claim link is accepted. | ADR 038 |
| Minors' data in general — COPPA + California | Swimmers under 13 (COPPA) and under 18 (California AB 1584 / SOPIPA / CCPA) require special handling: no direct collection from the minor; parent is the account holder; birthdate is read at creation and NOT stored (ADR 005 / 016). | ADR 005, ADR 016, `docs/accounts.md` |
| Terms + payments / refund policy acceptance | Parents accept Terms and the payments/refund policy at checkout time. Acceptances recorded in `user_policy_acceptances` with version + timestamp. | ADR 036 Phase 8 Part B Stop 3 |
| Account deletion + refunds | Parents can delete their account; deletion hard-deletes the auth user + scrubs their personal data from the audit trail, then enqueues a cash refund for any remaining balance. | ADR 034, ADR 036 Phase 8 Part B |

## Pre-prod placeholders

Values hard-coded in the repo that must be swapped before production launch. Each row lists the constant, the current placeholder, and where it is used so a pre-prod checklist can verify the swap in one pass.

| Constant | Placeholder | Location | Used by |
|---|---|---|---|
| `siteLinks.email` | `jasonalcidesguzman@gmail.com` | `apps/web/src/lib/siteLinks.ts` | SiteFooter + ContactBlock (mailto) |
| `siteLinks.phone` | `(949) 555-0123` / `+19495550123` | `apps/web/src/lib/siteLinks.ts` | ContactBlock (tap-to-call) in footer, homepage FAQ, booking page, /account/balance |

## Waiting on Jason

Questions drafted for the FAQ redesign that still need Jason's own words before they can ship. Each row holds the question and the shape of the answer we're looking for; move the entry out of this section into `apps/web/src/content/HomepageContent/faqItems.tsx` (under the matching category) once Jason gives the answer.

| Question | Category | Needed detail |
|---|---|---|
| What happens at the first lesson? | Lessons | Jason's intake flow: assessment, how long it runs, how he sets the first goals. |
| Do I need to stay poolside? | Lessons | Expected parent presence during a lesson, by swimmer age. |
| What if it rains or the pool is cold? | Lessons | Weather and pool-temperature policy for cancellations and reschedules. |
| What fins do you recommend? | Getting ready | Preferred fin type and length (short vs long blade), plus any brands. |
| Are you certified and insured? | Safety | CPR / lifeguard / coaching certifications and liability insurance. |

## Operating rules

- Any new flow that sends PII to a third party gets a row in **Third-party PII flows** AND is noted in the owning ADR's Privacy section.
- Internal rules + obligations (COPPA, Stripe terms, refund policy) go in **Internal sensitivities** with a link to the controlling ADR or doc.
- Any new user-facing contact method, placeholder business detail, or similar value that is NOT production-ready gets a row in **Pre-prod placeholders** with the constant name, current value, and consuming surfaces.
- When a flow is removed or replaced, cross out the row with a note pointing at the replacement ADR — don't delete history.
