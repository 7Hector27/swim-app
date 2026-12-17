// Notification email to owner + managers when the coach links a
// previously-unlinked swimmer into their household (ADR 038 Phase 2).
// First names only across the transport — no last name, no birth date.

import { Heading, Text } from "@react-email/components";

import type { CoachLinkedSwimmerEmailPayload } from "../coachLinkedSwimmerTypes";
import EmailLayout from "./shared/EmailLayout";
import CtaButton from "./shared/CtaButton";
import { emailTheme } from "./shared/theme";

interface Props {
  payload: CoachLinkedSwimmerEmailPayload;
  siteUrl: string;
  replyToEmail?: string | null;
}

export default function CoachLinkedSwimmer({ payload, siteUrl, replyToEmail }: Props) {
  const coachLabel = payload.coachFirstName ?? "Your coach";
  return (
    <EmailLayout
      siteUrl={siteUrl}
      previewText={`${coachLabel} added ${payload.swimmerFirstName} to your family.`}
      coachFirstName={payload.coachFirstName ?? "Axiom Aquatics"}
      replyToEmail={replyToEmail ?? null}
    >
      <Heading style={headingStyle}>
        {coachLabel} added {payload.swimmerFirstName} to your family.
      </Heading>
      <Text style={bodyStyle}>
        You can see {payload.swimmerFirstName} on your dashboard now, along
        with any evaluations, notes, and meet times the coach has already
        recorded.
      </Text>
      <CtaButton href={payload.deepLink} label="Open your dashboard" />
    </EmailLayout>
  );
}

const headingStyle = {
  fontFamily: emailTheme.font.heading,
  fontSize: "22px",
  lineHeight: "28px",
  color: emailTheme.color.heading,
  margin: "0 0 12px",
};

const bodyStyle = {
  fontSize: "15px",
  lineHeight: "22px",
  color: emailTheme.color.text,
  margin: "0 0 12px",
};
