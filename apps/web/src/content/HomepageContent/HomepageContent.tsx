import AccountDeletedModal from "@/components/AccountDeletedModal";
import WaveDivider from "@/components/WaveDivider";

import CoachBioSection from "./CoachBioSection";
import CtaBandSection, { type CtaVariant } from "./CtaBandSection";
import FaqSection from "./FaqSection";
import GoalsSection from "./GoalsSection";
import HeroSection from "./HeroSection";
import HowItWorksSection from "./HowItWorksSection";
import LeaderboardSection from "./LeaderboardSection";

interface Props {
  isAuthenticatedParent: boolean;
  ctaVariant: CtaVariant;
}

export default function HomepageContent({ isAuthenticatedParent, ctaVariant }: Props) {
  return (
    <>
      <main id="main">
        <HeroSection isAuthenticatedParent={isAuthenticatedParent} />
        <WaveDivider from="background" to="section" />
        <GoalsSection />
        <WaveDivider from="section" to="background" />
        <HowItWorksSection />
        <WaveDivider from="background" to="section" />
        <LeaderboardSection />
        <WaveDivider from="section" to="background" />
        <CoachBioSection />
        <WaveDivider from="background" to="section" />
        <FaqSection />
        <WaveDivider from="section" to="background" />
        <CtaBandSection variant={ctaVariant} />
        <WaveDivider from="background" to="section" />
      </main>
      <AccountDeletedModal />
    </>
  );
}
