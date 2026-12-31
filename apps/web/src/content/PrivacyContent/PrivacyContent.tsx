import { PRIVACY_VERSION } from "@swim-app/shared";

import PolicyMeta from "@/components/PolicyMeta";
import { LEGAL_PLACEHOLDERS } from "@/lib/legalPlaceholders";

export default function PrivacyContent() {
  return (
    <div className="flex flex-col flex-1">
      <main className="flex-1 px-page py-16">
        <div className="mx-auto max-w-content">
          <div className="max-w-2xl">
            <div className="mb-8 px-4 py-3 rounded-lg border border-border bg-surface-soft">
              <p className="text-sm text-text-secondary">
                <strong className="text-text font-semibold">Draft, not in effect.</strong>{" "}
                This policy is a work in progress and has not been reviewed by a lawyer. It does not create any legal obligations until a final version is published.
              </p>
            </div>

            <h1 className="text-heading mb-2">Privacy Policy</h1>
            <PolicyMeta version={PRIVACY_VERSION} />

            <div className="flex flex-col gap-10 text-text">
              <section>
                <h2 className="text-xl font-bold text-heading mb-3">Who we are</h2>
                <p className="text-text-secondary leading-relaxed">
                  {LEGAL_PLACEHOLDERS.businessName} operates the Axiom Aquatics website at axiomaquatics.io. Coach Jason teaches private swim lessons, for one swimmer or for siblings from the same family together. This policy describes how we handle information collected through this site.
                </p>
              </section>

              <section>
                <h2 className="text-xl font-bold text-heading mb-3">Who can create an account</h2>
                <p className="text-text-secondary leading-relaxed">
                  Accounts may only be created by adults aged 18 or older. Children under 18 do not create accounts on this site. A parent or guardian may create an account to manage lesson bookings on behalf of a child.
                </p>
              </section>

              <section>
                <h2 className="text-xl font-bold text-heading mb-3">Information we collect</h2>
                <p className="text-text-secondary leading-relaxed mb-3">
                  When you create an account we collect your name, email address, and phone number (optional). We ask for your date of birth to check that you are at least 18. We don&apos;t keep the date, only a record that you confirmed your age.
                </p>
                <p className="text-text-secondary leading-relaxed mb-3">
                  For each swimmer in your family we store:
                </p>
                <ul className="flex flex-col gap-2 text-text-secondary list-disc list-inside leading-relaxed mb-3">
                  <li>First and last name, birth date, and gender. We use the birth date and gender to work out age groups and qualifying times.</li>
                  <li>Swim clubs, league registrations, meets, and swim times.</li>
                  <li>Skill ratings, evaluations, and the coaching priority from each evaluation.</li>
                  <li>Notes Coach Jason writes about the swimmer.</li>
                </ul>
                <p className="text-text-secondary leading-relaxed mb-3">
                  For your family we also store:
                </p>
                <ul className="flex flex-col gap-2 text-text-secondary list-disc list-inside leading-relaxed">
                  <li>The name and full address of any home pool you add.</li>
                  <li>Each lesson you book, cancel, or attend.</li>
                  <li>Who belongs to your household, what each person is allowed to do, and a history of changes to the account.</li>
                  <li>Which version of each policy you accepted, and when.</li>
                </ul>
              </section>

              <section>
                <h2 className="text-xl font-bold text-heading mb-3">Payments and Stripe</h2>
                <p className="text-text-secondary leading-relaxed mb-3">
                  Card payments are processed by <strong className="text-text">Stripe</strong>. Your card number, CVV, and expiry are entered on Stripe&apos;s own pages and <strong className="text-text">never touch our servers</strong>. We don&apos;t see them, store them, or log them. Stripe is the payment processor and the party responsible for card data. Our integration is PCI SAQ A, meaning we don&apos;t handle card details at all.
                </p>
                <p className="text-text-secondary leading-relaxed mb-3">
                  On our side we store, for each payment you make:
                </p>
                <ul className="flex flex-col gap-2 text-text-secondary list-disc list-inside leading-relaxed mb-3">
                  <li>The amount, in cents.</li>
                  <li>The Stripe checkout session and payment identifiers (opaque strings like <code className="text-sm">cs_…</code> and <code className="text-sm">pi_…</code>) that let us look the payment up in Stripe if we need to.</li>
                  <li>The date and time the payment was received.</li>
                  <li>What the payment was for: a card top-up, a specific package, or a refund.</li>
                </ul>
                <p className="text-text-secondary leading-relaxed">
                  Stripe retains the full payment record (card brand, last four digits, issuer, billing address if you provided one), subject to Stripe&apos;s own privacy practices. Those details are out of our reach.
                </p>
              </section>

              <section>
                <h2 className="text-xl font-bold text-heading mb-3">How we use your information</h2>
                <p className="text-text-secondary leading-relaxed mb-3">
                  We use the information you provide to manage your account, schedule and track lessons, and communicate with you about your lessons. We do not sell your personal information.
                </p>
                <p className="text-text-secondary leading-relaxed">
                  {LEGAL_PLACEHOLDERS.fullUsePolicy}
                </p>
              </section>

              <section>
                <h2 className="text-xl font-bold text-heading mb-3">Who can see your swimmer&apos;s information</h2>
                <p className="text-text-secondary leading-relaxed">
                  Coach Jason can see everything in your family&apos;s account. Everyone in your household can see your swimmers, their lessons, swim times, skill ratings, and coaching priorities. The notes Coach Jason writes about a swimmer are visible only to him.
                </p>
              </section>

              <section>
                <h2 className="text-xl font-bold text-heading mb-3">Public leaderboards</h2>
                <p className="text-text-secondary leading-relaxed mb-3">
                  Our leaderboards are public, and anyone can view them. A swimmer appears only if the household owner agrees to it. We then show the swimmer&apos;s first name, last initial, gender, age group, rank, swim time, qualifying standard, and how close the time is to that standard or how far past it. We never show a birth date, exact age, or meet name.
                </p>
                <p className="text-text-secondary leading-relaxed">
                  Anyone in your household, or Coach Jason, can take a swimmer off the leaderboards at any time.
                </p>
              </section>

              <section>
                <h2 className="text-xl font-bold text-heading mb-3">Companies that help us run the service</h2>
                <p className="text-text-secondary leading-relaxed mb-3">
                  We share only what each company needs to do its job:
                </p>
                <ul className="flex flex-col gap-2 text-text-secondary list-disc list-inside leading-relaxed">
                  <li><strong className="text-text">Google</strong> receives the address of your home pool to calculate drive times between lessons. Lessons are also added to Coach Jason&apos;s Google Calendar with your swimmers&apos; first names and the pool&apos;s address.</li>
                  <li><strong className="text-text">Resend</strong> delivers our emails, so it handles your email address and what each email says, such as lesson and balance details.</li>
                  <li><strong className="text-text">Stripe</strong> processes payments, as described above.</li>
                  <li><strong className="text-text">Supabase, Railway, and Vercel</strong> host our database, sign-in, and website.</li>
                </ul>
              </section>

              <section>
                <h2 className="text-xl font-bold text-heading mb-3">Data retention after account deletion</h2>
                <p className="text-text-secondary leading-relaxed mb-3">
                  When you delete your account, we remove your profile. If no one else manages your household, we also remove the household, your swimmers, and every evaluation and note tied to them. If someone else does, the household and its swimmers stay with them. Lesson records and payment records stay in our database for tax and audit reasons, but with every identifying field stripped.
                </p>
                <p className="text-text-secondary leading-relaxed">
                  Specifically, after deletion a <strong className="text-text">payment record</strong> keeps only the amount, the Stripe payment identifiers, and the date. No name, no email, no household pointer. There is no way, from our side, to tie an anonymized payment record back to your identity.
                </p>
              </section>

              <section>
                <h2 className="text-xl font-bold text-heading mb-3">Your rights</h2>
                <p className="text-text-secondary leading-relaxed">
                  {LEGAL_PLACEHOLDERS.privacyRights}
                </p>
              </section>

              <section>
                <h2 className="text-xl font-bold text-heading mb-3">Contact</h2>
                <p className="text-text-secondary leading-relaxed">
                  Questions about this policy can be sent to {LEGAL_PLACEHOLDERS.policyEmail}.
                </p>
              </section>

              <section>
                <h2 className="text-xl font-bold text-heading mb-3">Governing law</h2>
                <p className="text-text-secondary leading-relaxed">
                  {LEGAL_PLACEHOLDERS.governingLaw}
                </p>
              </section>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
