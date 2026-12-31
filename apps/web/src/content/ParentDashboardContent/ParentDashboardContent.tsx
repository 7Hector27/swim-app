import Link from "next/link";

import {
  calculateAge,
  todayLA,
  type BalanceResponse,
  type Club,
  type MeResponse,
  type ParentSwimmer,
  type ParentSwimmerSummary,
} from "@swim-app/shared";

import { fetchBalance } from "@/lib/api/balance";
import { fetchClubs } from "@/lib/api/clubs";
import { fetchHousehold } from "@/lib/api/households";
import { fetchLesson, fetchUpcomingLessons } from "@/lib/api/lessons";
import { fetchParentSwimmerSummaries } from "@/lib/api/parentProgress";
import { fetchSwimmers } from "@/lib/api/swimmers";
import InlineError from "@/components/InlineError";
import { CoverageToggle } from "@/components/BalanceCoverage";
import { BookLink } from "@/components/BookGate";
import { formatBalanceCoverage } from "@/lib/formatBalanceCoverage";
import { formatDollars } from "@/lib/formatDollars";
import { removeSwimmer } from "./actions";
import BookingConfirmDialog from "./BookingConfirmDialog";
import {
  bookingDialogStateFor,
  formatRelativeDay,
  parseMovedFrom,
  swimmerClubName,
} from "./helpers";
import NextLessonCard from "./NextLessonCard";
import RemovedSwimmerNotice from "./RemovedSwimmerNotice";
import ReturningFamilyHero from "./ReturningFamilyHero";
import { selectReturningState } from "./returningState";
import SwimmerCard from "./SwimmerCard";
import UpcomingLessonsCard from "./UpcomingLessonsCard";

interface Props {
  profile: MeResponse;
  accessToken: string;
  bookedLessonId?: string;
  rescheduledLessonId?: string;
  rescheduledFrom?: string | string[] | undefined;
}

export default async function ParentDashboardContent({
  profile,
  accessToken,
  bookedLessonId,
  rescheduledLessonId,
  rescheduledFrom,
}: Props) {
  const firstName = profile.fullName?.trim().split(/\s+/)[0] ?? "there";
  const hasPhone = !!(profile.phone && profile.phone.length > 0);
  const [
    swimmersResult,
    upcomingLessonsResult,
    householdResult,
    bookedLessonResult,
    rescheduledLessonResult,
    clubsResult,
    summariesResult,
    balanceResult,
  ] = await Promise.all([
    fetchSwimmers(accessToken),
    fetchUpcomingLessons(accessToken, { limit: 3 }),
    fetchHousehold(accessToken),
    bookedLessonId ? fetchLesson(accessToken, bookedLessonId) : Promise.resolve(null),
    rescheduledLessonId ? fetchLesson(accessToken, rescheduledLessonId) : Promise.resolve(null),
    fetchClubs(accessToken),
    fetchParentSwimmerSummaries(accessToken),
    fetchBalance(accessToken),
  ]);
  const swimmers = swimmersResult.ok ? swimmersResult.data : [];
  const swimmersFailed = !swimmersResult.ok;
  const upcomingLessons = upcomingLessonsResult.ok ? upcomingLessonsResult.data.items : [];
  const upcomingCount = upcomingLessonsResult.ok ? upcomingLessonsResult.data.total : null;
  const upcomingFailed = !upcomingLessonsResult.ok;
  const clubs = clubsResult.ok ? clubsResult.data : [];
  const bookedDialogState = bookingDialogStateFor(bookedLessonId !== undefined, bookedLessonResult);
  const rescheduledDialogState = bookingDialogStateFor(
    rescheduledLessonId !== undefined,
    rescheduledLessonResult,
  );
  const movedFrom = parseMovedFrom(rescheduledFrom);
  const today = todayLA();
  const now = new Date();
  const showFinishSetup = !hasPhone;
  const headerNextLesson = upcomingLessons[0];
  const isViewer = !(
    householdResult.ok &&
    householdResult.household !== null &&
    (householdResult.household.myRole === "owner" ||
      householdResult.household.myRole === "manager")
  );

  // Removing a swimmer is owner-only in the API.
  const isOwner = householdResult.ok && householdResult.household?.myRole === "owner";

  const summariesBySwimmer = new Map<string, ParentSwimmerSummary>();
  if (summariesResult.ok) {
    for (const summary of summariesResult.data.summaries) {
      summariesBySwimmer.set(summary.swimmerId, summary);
    }
  }

  // Returning-family state: at least one completed lesson AND nothing
  // upcoming. When it fires, the hero + Coming Up section swap to the
  // "Keep it going" variant; everything else on /dashboard is unchanged.
  // See docs/plans/dashboard-returning.md.
  const returningState = selectReturningState(
    swimmers,
    summariesBySwimmer,
    upcomingLessons,
  );

  return (
    <div className="flex flex-col flex-1 bg-background">
      {bookedDialogState.kind !== "none" && (
        <BookingConfirmDialog
          {...(bookedDialogState.kind === "detail" && { lesson: bookedDialogState.lesson })}
        />
      )}
      {rescheduledDialogState.kind !== "none" && (
        <BookingConfirmDialog
          isRescheduled
          {...(rescheduledDialogState.kind === "detail" && {
            lesson: rescheduledDialogState.lesson,
          })}
          {...(movedFrom !== undefined && { movedFrom })}
        />
      )}

      <main id="main-content" className="flex-1">
        <div className="mx-auto w-full max-w-content px-page pt-6 pb-tab-safe min-[1024px]:pt-11 min-[1024px]:pb-20">
          {/* Greeting row — on desktop also carries Add a swimmer + Book a
              lesson action buttons; on phone/tablet those collapse out
              (Add a swimmer lives inline below the swimmer cards, Book
              is reachable via the bottom tab bar). */}
          <div className="flex flex-col gap-4 tablet:w-full tablet:max-w-[600px] tablet:mx-auto min-[1024px]:max-w-none min-[1024px]:flex-row min-[1024px]:items-center min-[1024px]:justify-between">
            <h1 className="font-heading font-bold text-4xl leading-tight text-heading">
              Hi, {firstName}.
            </h1>
            <div className="hidden min-[1024px]:flex items-center gap-3 flex-shrink-0">
              {!isViewer && (
                <Link
                  href="/dashboard/swimmers/new"
                  className="inline-flex items-center justify-center rounded-full border-2 border-button-outline text-button-outline font-bold text-base px-6 h-11 transition-opacity duration-150 hover:opacity-80"
                >
                  Add a swimmer
                </Link>
              )}
              {isViewer ? (
                <span
                  aria-disabled="true"
                  title="Ask the household owner to book."
                  className="inline-flex items-center justify-center rounded-full bg-button-primary-background text-button-primary-text font-bold text-base px-6 h-11 opacity-50 cursor-not-allowed select-none"
                >
                  Book a lesson
                </span>
              ) : (
                <BookLink
                  href="/dashboard/book"
                  className="inline-flex items-center justify-center rounded-full bg-button-primary-background text-button-primary-text font-bold text-base px-6 h-11 transition-opacity hover:opacity-90"
                >
                  Book a lesson
                </BookLink>
              )}
            </div>
          </div>

          <div className="mt-5 min-[1024px]:mt-7 grid grid-cols-1 min-[1024px]:grid-cols-[minmax(0,1fr)_372px] gap-6 min-[1024px]:gap-7 items-start tablet:max-w-[600px] tablet:mx-auto min-[1024px]:max-w-none min-[1024px]:mx-0">
            {/* Main column */}
            <div className="min-w-0 flex flex-col gap-6">
              {returningState.kind === "returning" ? (
                <ReturningFamilyHero featured={returningState.featured} canBook={!isViewer} />
              ) : (
                headerNextLesson && (
                  <NextLessonCard lesson={headerNextLesson} canReschedule={!isViewer} />
                )
              )}

              {swimmersFailed ? (
                <section>
                  <h2 className="font-heading font-bold text-xl text-heading mb-2.5">
                    Your swimmers
                  </h2>
                  <InlineError message="Couldn't load your swimmers." reloadOnRetry />
                </section>
              ) : (
                <SwimmersSection
                  swimmers={swimmers}
                  today={today}
                  now={now}
                  clubs={clubs}
                  summariesBySwimmer={summariesBySwimmer}
                  canManage={!isViewer}
                  canRemove={isOwner}
                />
              )}

              {upcomingFailed ? (
                <InlineError message="Couldn't load upcoming lessons." reloadOnRetry />
              ) : returningState.kind === "returning" ? (
                <ReturningComingUpCard canBook={!isViewer} />
              ) : (
                <UpcomingLessonsCard
                  lessons={upcomingLessons}
                  total={upcomingCount ?? upcomingLessons.length}
                  canBook={!isViewer}
                />
              )}
            </div>

            {/* Sidebar — on phone/tablet renders after the main column; on
                desktop pins to the right at 372px. */}
            <aside className="min-w-0 flex flex-col gap-4">
              {!isViewer && balanceResult !== null && (
                <BalanceCard balance={balanceResult} />
              )}
              {showFinishSetup && <FinishSetupCard />}
              <AccountCard />
            </aside>
          </div>
        </div>
      </main>
    </div>
  );
}

interface SwimmersSectionProps {
  swimmers: ParentSwimmer[];
  today: string;
  now: Date;
  clubs: Club[];
  summariesBySwimmer: Map<string, ParentSwimmerSummary>;
  // Owners and managers add swimmers and book; only the owner removes.
  canManage: boolean;
  canRemove: boolean;
}

function SwimmersSection({
  swimmers,
  today,
  now,
  clubs,
  summariesBySwimmer,
  canManage,
  canRemove,
}: SwimmersSectionProps) {
  return (
    <section>
      <h2 className="font-heading font-bold text-xl text-heading mb-2.5">Your swimmers</h2>
      <RemovedSwimmerNotice
        swimmers={swimmers.map((swimmer) => ({ id: swimmer.id, firstName: swimmer.firstName }))}
      />
      <div className="flex flex-col gap-3">
        {swimmers.map((swimmer, index) => {
          const age = calculateAge(swimmer.birthDate, today);
          const boundRemove = removeSwimmer.bind(null, swimmer.id);
          const summary = summariesBySwimmer.get(swimmer.id);
          const isNewSwimmer = !summary || summary.lastEvaluatedOn === null;
          const hasUpcomingLesson = !!summary?.nextLesson;
          return (
            <SwimmerCard
              key={swimmer.id}
              id={swimmer.id}
              firstName={swimmer.firstName}
              lastName={swimmer.lastName}
              age={age}
              clubName={swimmerClubName(swimmer, clubs)}
              isNewSwimmer={isNewSwimmer}
              hasUpcomingLesson={hasUpcomingLesson}
              lastEvaluatedLabel={
                summary?.lastEvaluatedOn ? formatRelativeDay(summary.lastEvaluatedOn, now) : null
              }
              bestEvent={summary?.bestEvent ?? null}
              onLeaderboards={summary?.onLeaderboards ?? false}
              colorIndex={index}
              canBook={canManage}
              canRemove={canRemove}
              removeAction={boundRemove}
            />
          );
        })}
        {canManage && <AddSwimmerButton />}
      </div>
    </section>
  );
}

// Coming Up section for the returning-family state: "Past lessons" header
// link in place of "See all" + an empty card with "Nothing booked right
// now" copy and a single Book the next lesson button. See
// docs/mocks/dashboard/dashboard-returning{,-phone}.html.
function ReturningComingUpCard({ canBook }: { canBook: boolean }) {
  return (
    <section>
      <div className="flex items-baseline justify-between mb-2.5">
        <h2 className="font-heading font-bold text-xl text-heading">Coming up</h2>
        <Link
          href="/dashboard/lessons?filter=past"
          className="inline-flex items-center min-h-11 -my-3 text-sm font-bold text-link hover:text-link-hover transition-colors duration-150"
        >
          Past lessons
        </Link>
      </div>
      <div className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6">
        <div className="flex flex-col items-center gap-3 text-center min-[1024px]:flex-row min-[1024px]:items-center min-[1024px]:text-left min-[1024px]:gap-4">
          <span
            aria-hidden="true"
            className="flex-shrink-0 w-12 h-[60px] rounded-2xl border-2 border-dashed border-placeholder-border flex items-center justify-center text-accent"
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="5" width="18" height="16" rx="3" />
              <path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" />
            </svg>
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-base font-bold text-text">Nothing booked right now</p>
            {canBook && (
              <p className="mt-1 text-sm text-text-secondary leading-snug">
                Regular lessons keep the progress steady. Pick a time or set up a weekly spot.
              </p>
            )}
          </div>
          {canBook && (
            <BookLink
              href="/dashboard/book"
              className="w-full min-[1024px]:w-auto inline-flex items-center justify-center rounded-full bg-button-primary-background text-button-primary-text font-bold text-sm px-5 h-11 transition-opacity hover:opacity-90 whitespace-nowrap"
            >
              Book the next lesson
            </BookLink>
          )}
        </div>
      </div>
    </section>
  );
}

function AddSwimmerButton() {
  return (
    <Link
      href="/dashboard/swimmers/new"
      className="flex items-center justify-center gap-2.5 h-[58px] rounded-2xl border-2 border-dashed border-placeholder-border text-text-secondary text-base font-semibold transition-colors duration-200 hover:border-accent hover:text-accent"
    >
      <span className="w-7 h-7 rounded-full bg-surface-soft text-accent flex items-center justify-center">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 5v14M5 12h14"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      </span>
      Add a swimmer
    </Link>
  );
}

function FinishSetupCard() {
  return (
    <section className="rounded-card border border-border bg-surface-soft p-4">
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="flex-shrink-0 w-10 h-10 rounded-full bg-surface-raised text-accent flex items-center justify-center"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />
          </svg>
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold tracking-wider text-accent uppercase">Finish setup</p>
          <p className="mt-0.5 text-base font-bold text-text">Add a phone number</p>
          <p className="mt-0.5 text-sm leading-snug text-text-secondary">
            So Jason can reach you on lesson day.
          </p>
          <Link
            href="/account"
            className="mt-3 inline-flex items-center justify-center h-11 px-4 rounded-full border-2 border-button-outline bg-surface-raised text-button-outline font-bold text-sm transition-opacity hover:opacity-90"
          >
            Add phone
          </Link>
        </div>
      </div>
    </section>
  );
}

interface BalanceCardProps {
  balance: BalanceResponse;
}

function BalanceCard({ balance }: BalanceCardProps) {
  const coverageLine =
    balance.balanceCents <= 0
      ? "Add funds before booking your next lesson."
      : formatBalanceCoverage(balance.balanceCents, balance.approximatePrivateHours);

  return (
    <section
      data-testid="dashboard-balance-tile"
      className="rounded-card border border-border bg-surface-raised p-5"
    >
      <p className="text-xs font-bold tracking-wider text-text-secondary uppercase">Balance</p>
      <p
        data-testid="dashboard-balance-dollars"
        className="mt-1.5 font-heading font-bold text-4xl leading-none text-heading"
      >
        {formatDollars(balance.balanceCents)}
      </p>
      <p className="mt-1.5 text-sm text-text-secondary">{coverageLine}</p>
      <Link
        href="/account/balance"
        className="mt-4 flex items-center justify-center h-11 rounded-full bg-button-primary-background text-button-primary-text font-bold text-base transition-opacity hover:opacity-90"
      >
        Add funds
      </Link>
      {balance.balanceCents >= 6_000 ? (
        <CoverageToggle
          balanceCents={balance.balanceCents}
          effectiveGroup={balance.effectiveUsualGroupSize}
          allowFourKidLessons={balance.allowFourKidLessons}
          inlineTrigger={{
            leftSlot: (
              <Link
                href="/account/balance/history"
                className="inline-flex items-center min-h-11 text-link hover:text-link-hover"
              >
                See history
              </Link>
            ),
          }}
        />
      ) : (
        <div className="mt-1 flex items-center text-sm font-semibold">
          <Link
            href="/account/balance/history"
            className="inline-flex items-center min-h-11 text-link hover:text-link-hover"
          >
            See history
          </Link>
        </div>
      )}
    </section>
  );
}

function AccountCard() {
  return (
    <section className="rounded-card border border-border bg-surface-raised overflow-hidden">
      <p className="px-4 pt-4 pb-1.5 text-xs font-bold tracking-wider text-text-secondary uppercase">
        Account
      </p>
      <AccountLink href="/account" label="Profile and contact info" icon={<ProfileIcon />} />
      <AccountLink href="/household" label="Household settings" icon={<HomeIcon />} />
      <AccountLink href="/account/pools" label="Home pools" icon={<PinIcon />} />
      <AccountLink href="/privacy" label="Privacy and data requests" icon={<ShieldIcon />} />
    </section>
  );
}

function AccountLink({
  href,
  label,
  icon,
}: {
  href: string;
  label: string;
  icon: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="flex items-center gap-3 min-h-[50px] px-4 border-t border-border/60 first:border-t-0 text-base font-semibold text-text hover:bg-surface-soft transition-colors"
    >
      <span className="flex-shrink-0 text-text-secondary" aria-hidden="true">
        {icon}
      </span>
      <span className="flex-1">{label}</span>
      <svg
        aria-hidden="true"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="flex-shrink-0 text-text-secondary"
      >
        <path d="M9 6l6 6-6 6" />
      </svg>
    </Link>
  );
}

function ProfileIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </svg>
  );
}

function HomeIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z" />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
    </svg>
  );
}

