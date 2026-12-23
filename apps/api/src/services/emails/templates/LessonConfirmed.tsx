import { Heading, Section, Text } from "@react-email/components";
import type { LessonEmailPayload } from "../types";
import EmailLayout from "./shared/EmailLayout";
import LessonCard from "./shared/LessonCard";
import CtaButton from "./shared/CtaButton";
import { emailTheme } from "./shared/theme";
import { coachDisplay, formatSwimmerList } from "./shared/copyHelpers";

interface Props {
  payload: LessonEmailPayload;
  siteUrl: string;
  replyToEmail?: string | null;
}

export default function LessonConfirmed({ payload, siteUrl, replyToEmail }: Props) {
  const coach = coachDisplay(payload.coachFirstName);
  const swimmers = formatSwimmerList(payload.swimmerFirstNames);
  const isCoachInitiated = payload.initiatedBy === "coach";
  const previewText = isCoachInitiated
    ? `${coach} scheduled a lesson for ${swimmers} on ${payload.startsAtLocalDisplay}.`
    : `Confirmed for ${swimmers} on ${payload.startsAtLocalDisplay}.`;
  // Signed-token URL (./calendar/<token>) that serves the .ics without a
  // session, so iPhone opens Calendar with "Add" directly from the email
  // and desktop browsers download the file. Keeps the attachment as a
  // belt-and-braces for Gmail / Outlook, which still prefer their own
  // inline add-to-calendar flow from the attachment's Content-Type.
  const calendarHref = payload.calendarToken
    ? `${siteUrl.replace(/\/+$/, "")}/calendar/${encodeURIComponent(payload.calendarToken)}`
    : null;
  return (
    <EmailLayout
      siteUrl={siteUrl}
      previewText={previewText}
      coachFirstName={coach}
      replyToEmail={replyToEmail ?? null}
    >
      <Heading style={headingStyle}>
        {isCoachInitiated ? `${coach} booked a lesson for you.` : "You\u2019re on the schedule."}
      </Heading>
      <Text style={bodyStyle}>
        {isCoachInitiated ? (
          <>
            {coach} scheduled a lesson for {swimmers} on{" "}
            <strong>{payload.startsAtLocalDisplay}</strong> at{" "}
            <strong>{payload.location.name}</strong>.{" "}
            {calendarHref
              ? "Tap Add to calendar below to put this lesson on your phone or computer."
              : "A calendar invite is attached."}
          </>
        ) : (
          <>
            Confirmed for {swimmers} on <strong>{payload.startsAtLocalDisplay}</strong> at{" "}
            <strong>{payload.location.name}</strong>.{" "}
            {calendarHref
              ? "Tap Add to calendar below to put this lesson on your phone or computer."
              : "A calendar invite is attached."}
          </>
        )}
      </Text>
      <LessonCard
        swimmerListDisplay={swimmers}
        whenDisplay={payload.startsAtLocalDisplay}
        location={payload.location}
      />
      {calendarHref !== null ? (
        <>
          <CtaButton href={calendarHref} label="Add to calendar" />
          <Section style={secondaryActionStyle}>
            <a href={payload.deepLink} style={secondaryLinkStyle}>
              View your lessons
            </a>
          </Section>
        </>
      ) : (
        <CtaButton href={payload.deepLink} label="View your lessons" />
      )}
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
  margin: 0,
};

const secondaryActionStyle = {
  textAlign: "center" as const,
  margin: "4px 0 8px",
};

const secondaryLinkStyle = {
  color: emailTheme.color.text,
  fontSize: "14px",
  fontWeight: 600,
  textDecoration: "underline",
};
