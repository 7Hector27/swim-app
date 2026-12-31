import { publicEnv } from "@/lib/env";
import { siteLinks } from "@/lib/siteLinks";
import ScrollReveal from "@/components/ScrollReveal";

import { COACH_BIO } from "./coachBioCopy";
import CoachPhotoDeck from "./CoachPhotoDeck";
import type { CoachPhoto } from "./CoachPhotoDeck";
import { buildStructuredData, serializeStructuredData } from "./structuredData";
import styles from "./CoachBioSection.module.css";

const coachPhotos: CoachPhoto[] = [
  {
    src: "/images/coach/Jason-1.webp",
    alt: "Coach Jason Guzman smiling beside an outdoor pool",
  },
  {
    src: "/images/coach/Jason-2.webp",
    alt: "Coach Jason Guzman holding a trophy at a swim meet",
  },
  {
    src: "/images/coach/Jason-3.webp",
    alt: "Coach Jason Guzman in front of a full crowd at a swim meet",
  },
  {
    src: "/images/coach/Jason-4.webp",
    alt: "Coach Jason Guzman on the pool deck in a Stonegate Seahawks shirt",
  },
];

export default function CoachBioSection() {
  return (
    <section id="coach" className="scroll-mt-16 bg-background">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeStructuredData(buildStructuredData(publicEnv.siteUrl)),
        }}
      />
      <div className="mx-auto max-w-content px-page py-16 tablet:py-24">
        <div className={styles.layout}>
          <ScrollReveal delay={0} className={styles.deckColumn}>
            <CoachPhotoDeck photos={coachPhotos} />
          </ScrollReveal>

          <ScrollReveal delay={60} className={styles.contentColumn}>
            <div className="flex flex-col gap-2">
              <h2 className="text-heading">Meet the coach, Jason Guzman</h2>
            </div>

            <p className="text-text leading-relaxed">
              {COACH_BIO.paragraphs[0]}
            </p>

            <p className="text-text leading-relaxed">
              {COACH_BIO.paragraphs[1]}
            </p>

            <div>
              <a
                href={siteLinks.booking ?? "/signup"}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center rounded-button bg-button-primary-background text-button-primary-text font-bold text-sm px-6 h-[52px] transition-opacity duration-200 hover:opacity-90 active:scale-[0.97]"
              >
                Book a lesson
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </div>
          </ScrollReveal>
        </div>
      </div>
    </section>
  );
}
