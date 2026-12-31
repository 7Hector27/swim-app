import type {
  DeletionPreviewResponse,
  GoogleCalendarStatusResponse,
  LessonLocation,
  MeResponse,
} from "@swim-app/shared";

import AccountHero, { type AccountHeroStat } from "./AccountHero";
import AccountSectionNav, { type NavItem } from "./AccountSectionNav";
import BalanceSection from "./BalanceSection";
import DeleteAccountSection from "./DeleteAccountSection";
import EditProfileForm from "./EditProfileForm";
import GoogleCalendarCard from "./GoogleCalendarCard";
import HomePoolsSection from "./HomePoolsSection";
import NotificationsSection from "./NotificationsSection";
import SecuritySection from "./SecuritySection";

interface AccountContentProps {
  profile: MeResponse;
  googleCalendarStatus: GoogleCalendarStatusResponse | null;
  googleConnectError: boolean;
  googleDisconnectError: boolean;
  vapidPublicKey: string | undefined;
  deletionPreview: DeletionPreviewResponse | null;
  // Parent-only data for the hero stat tiles + per-section cards. Null
  // when the role isn't parent or when the backing fetch failed; the
  // relevant card renders its own empty state.
  balanceCents: number | null;
  // Viewers don't see the family's money, so every balance surface is hidden.
  isViewer: boolean;
  swimmerCount: number | null;
  nextLesson: { startsAtUtc: string; label: string } | null;
  homePools: LessonLocation[] | null;
}

export default function AccountContent({
  profile,
  googleCalendarStatus,
  googleConnectError,
  googleDisconnectError,
  vapidPublicKey,
  deletionPreview,
  balanceCents,
  isViewer,
  swimmerCount,
  nextLesson,
  homePools,
}: AccountContentProps) {
  const showCalendarCard =
    profile.role === "coach" &&
    googleCalendarStatus !== null &&
    googleCalendarStatus.status !== "not_configured";

  const showNotifications = profile.role === "coach";
  const showDeleteAccount = profile.role === "parent";
  const showBalance = profile.role === "parent" && !isViewer;
  const showPools = profile.role === "parent";
  const isParent = profile.role === "parent";

  const navItems: NavItem[] = [{ id: "profile", label: "Profile", icon: "user" }];
  if (showBalance) navItems.push({ id: "balance", label: "Balance", icon: "wallet" });
  if (showPools) navItems.push({ id: "pools", label: "Home pools", icon: "home" });
  if (showCalendarCard)
    navItems.push({ id: "calendar", label: "Calendar", icon: "calendar" });
  if (showNotifications)
    navItems.push({ id: "notifications", label: "Notifications", icon: "bell" });
  navItems.push({ id: "security", label: "Security", icon: "lock" });
  if (showDeleteAccount)
    navItems.push({
      id: "delete-account",
      label: "Delete account",
      icon: "trash",
      tone: "danger",
    });

  const heroStats: AccountHeroStat[] = isParent
    ? buildHeroStats({
        showBalance,
        balanceCents,
        swimmerCount,
        nextLesson,
      })
    : [];

  const displayName = profile.fullName?.trim() || profile.email;

  return (
    <div className="flex flex-col flex-1">
      <main id="main-content" className="flex-1">
        <AccountHero fullName={displayName} email={profile.email} stats={heroStats} />

        <div className="mx-auto max-w-content px-page pt-6 pb-16 desktop:pt-10 desktop:pb-24">
          <div className="flex flex-col gap-4 desktop:flex-row desktop:items-start desktop:gap-10">
            <AccountSectionNav items={navItems} />

            <div className="flex flex-col gap-4 flex-1 min-w-0">
              <SectionCard
                id="profile"
                headingId="account-profile-heading"
                icon="user"
                title="Profile"
              >
                <EditProfileForm
                  initialFullName={profile.fullName}
                  initialPhone={profile.phone}
                  email={profile.email}
                />
              </SectionCard>

              {showBalance && (
                <BalanceSection balanceCents={balanceCents} />
              )}

              {showPools && <HomePoolsSection pools={homePools} />}

              {showCalendarCard && (
                <div
                  id="calendar"
                  className="scroll-mt-32 desktop:scroll-mt-[calc(var(--header-height)+1rem)]"
                >
                  <GoogleCalendarCard
                    status={googleCalendarStatus}
                    connectError={googleConnectError}
                    disconnectError={googleDisconnectError}
                  />
                </div>
              )}

              {showNotifications && (
                <div
                  id="notifications"
                  className="scroll-mt-32 desktop:scroll-mt-[calc(var(--header-height)+1rem)]"
                >
                  <NotificationsSection vapidPublicKey={vapidPublicKey} />
                </div>
              )}

              <SecuritySection />

              {showDeleteAccount && (
                <div
                  id="delete-account"
                  className="scroll-mt-32 desktop:scroll-mt-[calc(var(--header-height)+1rem)]"
                >
                  <DeleteAccountSection preview={deletionPreview} />
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

// ── Helpers ────────────────────────────────────────────────────────────────

function buildHeroStats({
  showBalance,
  balanceCents,
  swimmerCount,
  nextLesson,
}: {
  showBalance: boolean;
  balanceCents: number | null;
  swimmerCount: number | null;
  nextLesson: { startsAtUtc: string; label: string } | null;
}): AccountHeroStat[] {
  const stats: AccountHeroStat[] = [];
  if (showBalance) {
    stats.push({
      label: "Balance",
      value: balanceCents === null ? "..." : formatWholeDollars(balanceCents),
      href: "/account/balance",
    });
  }
  stats.push({
    label: "Swimmers",
    value: swimmerCount === null ? "..." : String(swimmerCount),
    href: "/dashboard",
  });
  if (nextLesson !== null) {
    stats.push({
      label: "Next lesson",
      value: nextLesson.label,
      valueSize: "sm",
      href: "/dashboard/lessons",
    });
  }
  return stats;
}

function formatWholeDollars(cents: number): string {
  return `$${Math.round(cents / 100).toLocaleString("en-US")}`;
}

// ── Shared section card wrapper ────────────────────────────────────────────

function SectionCard({
  id,
  headingId,
  icon,
  title,
  description,
  children,
}: {
  id: string;
  headingId: string;
  icon: "user" | "wallet" | "home" | "lock";
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className="flex flex-col gap-5 rounded-card border border-border p-6 scroll-mt-32 desktop:scroll-mt-[calc(var(--header-height)+1rem)]"
    >
      <div className="flex items-start gap-3.5">
        <span
          aria-hidden="true"
          className="w-10 h-10 rounded-[12px] bg-surface-soft text-heading grid place-items-center shrink-0"
        >
          <SectionIcon name={icon} />
        </span>
        <div>
          <h2
            id={headingId}
            className="font-heading text-2xl text-heading"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            {title}
          </h2>
          {description ? (
            <p className="text-text-secondary leading-relaxed mt-1">{description}</p>
          ) : null}
        </div>
      </div>
      {children}
    </section>
  );
}

function SectionIcon({ name }: { name: "user" | "wallet" | "home" | "lock" }) {
  const common = {
    width: 20,
    height: 20,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (name) {
    case "user":
      return (
        <svg {...common}>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6" />
        </svg>
      );
    case "wallet":
      return (
        <svg {...common}>
          <rect x="3" y="6" width="18" height="13" rx="2" />
          <path d="M3 10h18M16 14.5h2" />
        </svg>
      );
    case "home":
      return (
        <svg {...common}>
          <path d="M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9z" />
        </svg>
      );
    case "lock":
      return (
        <svg {...common}>
          <rect x="5" y="11" width="14" height="10" rx="2" />
          <path d="M8 11V8a4 4 0 018 0v3" />
        </svg>
      );
  }
}
