import { siteLinks } from "@/lib/siteLinks";

const BUSINESS_DESCRIPTION =
  "Private swim lessons in Irvine, at your home pool or a nearby community pool.";

// Ties Jason's name to the business for search engines. The phone number is
// left out on purpose: siteLinks still holds a placeholder.
export function buildStructuredData(siteUrl: string): Record<string, unknown> {
  const homeUrl = new URL("/", siteUrl).href;
  const businessId = `${homeUrl}#business`;
  const coachId = `${homeUrl}#coach`;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SportsActivityLocation",
        "@id": businessId,
        name: "Axiom Aquatics",
        description: BUSINESS_DESCRIPTION,
        url: homeUrl,
        image: new URL("/social/og-image.png", siteUrl).href,
        email: siteLinks.email,
        areaServed: { "@type": "City", name: "Irvine, California" },
        founder: { "@id": coachId },
        sameAs: [siteLinks.instagram.url],
      },
      {
        "@type": "Person",
        "@id": coachId,
        name: "Jason Guzman",
        jobTitle: "Swim coach",
        url: coachId,
        image: new URL("/images/coach/jason-pool-deck.jpg", siteUrl).href,
        worksFor: { "@id": businessId },
        sameAs: [siteLinks.instagram.url],
      },
    ],
  };
}

// "<" is escaped so no value can close the script tag early.
export function serializeStructuredData(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
