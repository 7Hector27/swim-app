// Simplified sibling pricing table used inside the /faq "Do you teach
// group lessons?" answer. Three columns only (Swimmers, Per hour, Per
// swimmer); the 10-hour and 20-hour package columns live on /pricing
// and are linked to from the follow-up line underneath. Numbers come
// from FAQ_PRICING_ROWS (shared rate card). Sibling rows render the
// per-swimmer value in text-success to reinforce the per-swimmer
// savings vs the 1-swimmer baseline.
//
// Lives on /faq only (the homepage FAQ never includes the group
// lessons item). Uses on-section tokens; on /faq the accordion's onPage class
// remaps those to theme-aware values, so the table reads as a light
// table on light pages and a dark table on dark pages.

import { formatPrice } from "@/lib/formatPrice";

import { FAQ_PRICING_ROWS } from "./faqPricing";

export default function FaqPricingTable() {
  return (
    <div className="flex flex-col gap-3">
      <div className="w-full overflow-x-auto rounded-card border border-divider-section bg-card text-text-on-section">
        <table className="w-full text-sm text-text-on-section border-collapse">
          <caption className="text-left px-4 py-2 text-xs font-semibold text-text-secondary-on-section uppercase tracking-[0.06em] border-b border-divider-section">
            Family lesson pricing
          </caption>
          <thead>
            <tr className="border-b border-divider-section text-text-on-section">
              <th scope="col" className="px-3 tablet:px-4 py-2.5 text-left font-semibold whitespace-nowrap">
                Swimmers
              </th>
              <th scope="col" className="px-3 tablet:px-4 py-2.5 text-right font-semibold">
                Per hour
              </th>
              <th scope="col" className="px-3 tablet:px-4 py-2.5 text-right font-semibold">
                Per swimmer
              </th>
            </tr>
          </thead>
          <tbody>
            {FAQ_PRICING_ROWS.map((row) => {
              const perSwimmerClass =
                row.swimmerCount > 1
                  ? "text-success font-semibold"
                  : "text-text-on-section";
              return (
                <tr
                  key={row.label}
                  className="border-b border-divider-section last:border-0"
                >
                  <td className="px-3 tablet:px-4 py-2.5 whitespace-nowrap">{row.label}</td>
                  <td className="px-3 tablet:px-4 py-2.5 text-right whitespace-nowrap tabular-nums">
                    {formatPrice(row.hourlyCents)}
                  </td>
                  <td
                    className={`px-3 tablet:px-4 py-2.5 text-right whitespace-nowrap tabular-nums ${perSwimmerClass}`}
                  >
                    {formatPrice(row.perPersonCents)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-text-secondary-on-section leading-relaxed">
        <span className="inline-flex items-center rounded-button border border-success/30 text-success text-xs font-semibold px-2.5 py-1">
          Save 10% or 20%
        </span>
        <span>with a Cannonball or Deep End package.</span>
        <a
          href="/pricing"
          className="text-accent-on-section font-semibold hover:underline transition-colors duration-150"
        >
          See full pricing
        </a>
      </p>
    </div>
  );
}
