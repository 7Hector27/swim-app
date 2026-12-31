import ContactBlock from "@/components/ContactBlock";
import ThemeLogo from "@/components/ThemeLogo";

interface FooterLink {
  label: string;
  href: string;
}

// hasAnyBoard is passed down from the root layout, which already fetched
// /leaderboard/summary once per render. Reading it here as a prop keeps
// NavController + SiteFooter + HomepageContent on one source of truth
// rather than each independently calling fetchLeaderboardSummary and
// relying on Next's fetch dedupe to collapse them.
function buildFooterColumns(hasAnyBoard: boolean): Array<{ heading: string; items: FooterLink[] }> {
  const exploreItems: FooterLink[] = [
    { label: "Home", href: "/" },
    { label: "Lessons", href: "/#lessons" },
    { label: "Pricing", href: "/pricing" },
  ];
  if (hasAnyBoard) exploreItems.push({ label: "Leaderboards", href: "/leaderboard" });
  exploreItems.push({ label: "Coach Jason", href: "/#coach" }, { label: "FAQ", href: "/faq" });

  return [
    { heading: "Explore", items: exploreItems },
    {
      heading: "Legal",
      items: [
        { label: "Privacy", href: "/privacy" },
        { label: "Terms", href: "/terms" },
        { label: "Refund policy", href: "/refund-policy" },
      ],
    },
  ];
}

interface SiteFooterProps {
  hasAnyBoard: boolean;
}

export default function SiteFooter({ hasAnyBoard }: SiteFooterProps) {
  const footerColumns = buildFooterColumns(hasAnyBoard);

  return (
    <footer className="bg-section text-text-on-section border-t border-divider-section">
      <div className="mx-auto max-w-content px-page py-12 tablet:py-16">
        <div className="flex flex-col gap-10 tablet:flex-row tablet:items-start tablet:gap-16">
          {/* Logo + contact pills stacked — left column on tablet+ */}
          <div className="flex flex-col gap-6 tablet:flex-1">
            <ThemeLogo variant="lockup" onDark width={140} height={40} />
            <div className="hidden tablet:flex">
              <ContactBlock />
            </div>
          </div>

          {/* Link columns: 2-col grid on mobile, flex row on tablet+ */}
          <div className="grid grid-cols-2 gap-x-8 gap-y-10 tablet:flex tablet:gap-16">
            {footerColumns.map((column) => (
              <div key={column.heading} className="flex flex-col gap-1">
                <p className="text-text-on-section font-bold text-sm uppercase tracking-widest">
                  {column.heading}
                </p>
                <ul className="flex flex-col">
                  {column.items.map((item) => (
                    <li key={item.href}>
                      <a
                        href={item.href}
                        className="inline-flex min-h-11 min-w-11 items-center text-text-secondary-on-section text-sm hover:text-text-on-section transition-colors duration-150"
                      >
                        {item.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        {/* Contact pills below columns on mobile */}
        <div className="mt-10 tablet:hidden">
          <ContactBlock />
        </div>

        <div className="mt-10 pt-6 border-t border-divider-section">
          <p className="text-text-secondary-on-section text-xs">
            &copy; {new Date().getFullYear()} Axiom Aquatics. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
