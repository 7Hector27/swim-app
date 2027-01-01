import { Heading, Section, Text } from "@react-email/components";
import type { LessonEmailPayload } from "../types";
import EmailLayout from "./shared/EmailLayout";
import LessonCard from "./shared/LessonCard";
import CtaButton from "./shared/CtaButton";
import { emailTheme } from "./shared/theme";
import { coachDisplay, formatMoneyCents, formatSwimmerList } from "./shared/copyHelpers";

interface Props {
  payload: LessonEmailPayload;
  siteUrl: string;
  replyToEmail?: string | null;
}

interface ChangeRow {
  label: string;
  before: string;
  after: string;
}

// Only what is different. Rows written before `change` was stored know the old
// start time and nothing else.
function changeRows(payload: LessonEmailPayload): ChangeRow[] {
  const { change } = payload;
  const previousStart =
    change?.previousStartsAtLocalDisplay ?? payload.previousStartsAtLocalDisplay;
  const rows: ChangeRow[] = [];
  if (previousStart && previousStart !== payload.startsAtLocalDisplay) {
    rows.push({ label: "Time", before: previousStart, after: payload.startsAtLocalDisplay });
  }
  if (!change) return rows;
  if (change.previousDurationMinutes !== payload.durationMinutes) {
    rows.push({
      label: "Length",
      before: `${change.previousDurationMinutes} min`,
      after: `${payload.durationMinutes} min`,
    });
  }
  if (change.previousLocationName !== payload.location.name) {
    rows.push({
      label: "Pool",
      before: change.previousLocationName,
      after: payload.location.name,
    });
  }
  if (change.price) {
    rows.push({
      label: "Price",
      before: formatMoneyCents(change.price.previousCents),
      after: formatMoneyCents(change.price.currentCents),
    });
  }
  return rows;
}

export default function LessonRescheduled({ payload, siteUrl, replyToEmail }: Props) {
  const coach = coachDisplay(payload.coachFirstName);
  const swimmers = formatSwimmerList(payload.swimmerFirstNames);
  const movedForClosure = payload.movedForClosure === true;
  const isPending = payload.change?.isPending === true;
  const thing = isPending ? "request" : "lesson";
  const heading = movedForClosure
    ? "This lesson moved to a new pool."
    : isPending
      ? "Your request was changed."
      : "This lesson was changed.";
  const previewText = movedForClosure
    ? `This lesson moved to ${payload.location.name}.`
    : `Your ${thing} is now ${payload.startsAtLocalDisplay}, ${payload.durationMinutes} min at ${payload.location.name}.`;
  const sentence = movedForClosure
    ? `${coach} moved this lesson to ${payload.location.name} because the original pool is closed on this date. Same day, same time.`
    : payload.actorRole === "coach"
      ? `${coach} changed this ${thing}.`
      : `A household member changed this ${thing}. Every owner and manager in your household gets this email.`;
  return (
    <EmailLayout
      siteUrl={siteUrl}
      previewText={previewText}
      coachFirstName={coach}
      replyToEmail={replyToEmail ?? null}
    >
      <Heading style={headingStyle}>{heading}</Heading>
      <Text style={bodyStyle}>{sentence}</Text>
      {isPending && (
        <Text style={{ ...bodyStyle, marginTop: "12px" }}>
          It is not confirmed yet. We will email you when {coach} answers.
        </Text>
      )}
      {!movedForClosure &&
        changeRows(payload).map((row) => (
          <Section key={row.label} style={{ margin: "16px 0" }}>
            <Text style={labelStyle}>{row.label}</Text>
            <Text style={{ ...valueStyle, fontWeight: 400 }}>Was: {row.before}</Text>
            <Text style={valueStyle}>Now: {row.after}</Text>
          </Section>
        ))}
      <LessonCard
        swimmerListDisplay={swimmers}
        whenDisplay={payload.startsAtLocalDisplay}
        location={payload.location}
        hideAddress={isPending}
      />
      <CtaButton href={payload.deepLink} label={`View ${thing} in app`} />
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

const labelStyle = {
  fontSize: "13px",
  lineHeight: "18px",
  color: emailTheme.color.textSecondary,
  textTransform: "uppercase" as const,
  letterSpacing: "0.05em",
  margin: 0,
};

const valueStyle = {
  fontSize: "16px",
  lineHeight: "22px",
  color: emailTheme.color.text,
  margin: "2px 0 0",
  fontWeight: 600,
};
