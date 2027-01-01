import { Heading, Text } from "@react-email/components";
import type { LessonEmailPayload } from "../types";
import EmailLayout from "./shared/EmailLayout";
import LessonCard from "./shared/LessonCard";
import CtaButton from "./shared/CtaButton";
import { emailTheme } from "./shared/theme";
import { coachDisplay, formatSwimmerList, refundSentence } from "./shared/copyHelpers";

interface Props {
  payload: LessonEmailPayload;
  siteUrl: string;
  replyToEmail?: string | null;
}

export default function LessonCanceled({ payload, siteUrl, replyToEmail }: Props) {
  const coach = coachDisplay(payload.coachFirstName);
  const swimmers = formatSwimmerList(payload.swimmerFirstNames);
  const previewText = `This lesson was canceled.`;
  const sentence =
    payload.actorRole === "coach"
      ? `${coach} canceled this lesson. If you would like to rebook, availability is open in the app.`
      : `A household member canceled this lesson. If this was a mistake, please book again. The slot may still be open.`;
  const refundLine = refundSentence(
    payload.refundAmountCents,
    payload.newBalanceCents,
  );
  return (
    <EmailLayout
      siteUrl={siteUrl}
      previewText={previewText}
      coachFirstName={coach}
      replyToEmail={replyToEmail ?? null}
    >
      <Heading style={headingStyle}>This lesson was canceled.</Heading>
      <Text style={bodyStyle}>{sentence}</Text>
      <LessonCard
        swimmerListDisplay={swimmers}
        whenDisplay={payload.startsAtLocalDisplay}
        location={payload.location}
      />
      {refundLine !== null && (
        <Text style={refundStyle} data-testid="refund-line">
          {refundLine}
        </Text>
      )}
      <CtaButton
        href={`${siteUrl.replace(/\/+$/, "")}/dashboard/book`}
        label="Book another lesson"
      />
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

const refundStyle = {
  fontSize: "14px",
  lineHeight: "20px",
  color: emailTheme.color.text,
  margin: "12px 0 0",
  fontVariantNumeric: "tabular-nums",
};
