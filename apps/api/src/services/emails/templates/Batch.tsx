// Shared React Email template for the three batch events (batch_booked,
// batch_approved, batch_canceled) plus the declined variant. Subject +
// header copy branch on event; the body renders per-lesson sublists
// depending on the snapshotted status of each lesson. See ADR 030.

import { Heading, Row, Section, Text } from "@react-email/components";
import { LESSON_TIME_ZONE } from "../format";
import {
  atBatchPool,
  batchLessonLocation,
  type BatchEmailKind,
  type BatchEmailLesson,
  type BatchEmailPayload,
} from "../batchTypes";
import EmailLayout from "./shared/EmailLayout";
import CtaButton from "./shared/CtaButton";
import { emailTheme } from "./shared/theme";
import { coachDisplay, formatSwimmerList, refundSentence, swimmerBeVerb } from "./shared/copyHelpers";

const LESSON_TIME_ZONE_LABEL =
  LESSON_TIME_ZONE === "America/Los_Angeles" ? "Pacific Time" : LESSON_TIME_ZONE;

interface BatchTemplateProps {
  event: BatchEmailKind;
  payload: BatchEmailPayload;
  siteUrl: string;
  replyToEmail?: string | null;
  // The sender's send-time filter identifies which lessons were "changed
  // since the batch was written." Those are listed in a notice at the top
  // instead of in the main lists.
  changedLessonIds: string[];
  // The sender optionally passes coach first name. Nullable because the
  // batch rows don't snapshot it at write time (unlike per-lesson rows);
  // the renderer resolves it live via the shared helper if needed.
  coachFirstName: string | null;
}

export default function Batch({
  event,
  payload,
  siteUrl,
  replyToEmail,
  changedLessonIds,
  coachFirstName,
}: BatchTemplateProps) {
  const coach = coachDisplay(coachFirstName);
  const swimmers = formatSwimmerList(payload.swimmerFirstNames);
  const swimmerBe = swimmerBeVerb(payload.swimmerFirstNames);
  const changedSet = new Set(changedLessonIds);
  const visibleLessons = payload.lessons.filter((lesson) => !changedSet.has(lesson.lessonId));

  const approvedLessons = visibleLessons.filter((l) => l.status === "approved");
  const pendingLessons = visibleLessons.filter((l) => l.status === "pending");
  const canceledLessons = visibleLessons.filter((l) => l.status === "canceled");
  const declinedLessons = visibleLessons.filter((lesson) => lesson.status === "declined");
  const refundLine = payload.declined
    ? refundSentence(payload.declined.refundAmountCents, payload.declined.newBalanceCents)
    : null;

  const { heading, intro, previewText, deepLinkPath } = buildCopy(event, {
    coach,
    swimmers,
    swimmerBe,
    payload,
    lessons: visibleLessons,
    approvedCount: approvedLessons.length,
    pendingCount: pendingLessons.length,
    canceledCount: canceledLessons.length,
    declinedCount: declinedLessons.length,
  });

  const deepLink = `${siteUrl.replace(/\/+$/, "")}${deepLinkPath}`;

  return (
    <EmailLayout
      siteUrl={siteUrl}
      previewText={previewText}
      coachFirstName={coach}
      replyToEmail={replyToEmail ?? null}
    >
      <Heading style={headingStyle}>{heading}</Heading>
      <Text style={bodyStyle}>{intro}</Text>

      {approvedLessons.length > 0 && event !== "batch_canceled" && (
        <LessonList label="Confirmed lessons" lessons={approvedLessons} payload={payload} />
      )}
      {pendingLessons.length > 0 && event === "batch_booked" && (
        <LessonList
          label="Waiting for Jason"
          lessons={pendingLessons}
          payload={payload}
          secondary
        />
      )}
      {canceledLessons.length > 0 && event === "batch_canceled" && (
        <LessonList
          label="Canceled lessons"
          lessons={canceledLessons}
          payload={payload}
        />
      )}

      {declinedLessons.length > 0 && (
        <LessonList label="Not booked" lessons={declinedLessons} payload={payload} />
      )}
      {refundLine !== null && <Text style={bodyStyle}>{refundLine}</Text>}

      {changedLessonIds.length > 0 && (
        <Text style={noteStyle}>
          Note: {changedLessonIds.length}{" "}
          {changedLessonIds.length === 1 ? "lesson" : "lessons"} changed before this email went
          out. You will receive a separate update for{" "}
          {changedLessonIds.length === 1 ? "it" : "them"}.
        </Text>
      )}

      {renderCtas({
        siteUrl,
        deepLink,
        calendarToken: payload.calendarToken ?? null,
        confirmedCount: approvedLessons.length,
        event,
      })}
    </EmailLayout>
  );
}

interface CtaInput {
  siteUrl: string;
  deepLink: string;
  calendarToken: string | null;
  confirmedCount: number;
  event: BatchEmailKind;
}

// The primary CTA is "Add all to calendar" whenever we have at least one
// confirmed lesson plus a token; everything else falls back to the
// pre-existing "View your lessons" button. Cancel emails keep the old
// shape — nothing to add there.
function renderCtas(input: CtaInput) {
  const { siteUrl, deepLink, calendarToken, confirmedCount, event } = input;
  if (event === "batch_declined") {
    return <CtaButton href={deepLink} label="Browse open slots" />;
  }
  if (event === "batch_canceled" || calendarToken === null || confirmedCount === 0) {
    return <CtaButton href={deepLink} label="View your lessons" />;
  }
  const calendarHref = `${siteUrl.replace(/\/+$/, "")}/calendar/${encodeURIComponent(calendarToken)}`;
  const label = confirmedCount === 1 ? "Add to calendar" : "Add all to calendar";
  return (
    <>
      <CtaButton href={calendarHref} label={label} />
      <Section style={{ textAlign: "center" as const, margin: "4px 0 8px" }}>
        <Row>
          <a
            href={deepLink}
            style={{
              color: emailTheme.color.text,
              fontSize: "14px",
              fontWeight: 600,
              textDecoration: "underline",
            }}
          >
            View your lessons
          </a>
        </Row>
      </Section>
    </>
  );
}

interface LessonListProps {
  label: string;
  lessons: BatchEmailLesson[];
  payload: BatchEmailPayload;
  secondary?: boolean;
}

function LessonList({ label, lessons, payload, secondary = false }: LessonListProps) {
  // If every lesson in the batch has the same swimmer set, the intro line
  // already names everyone; skip the per-row swimmer suffix to keep the
  // table tight. When sets differ (ADR 030 phase 2), surface each row's
  // kids inline so the parent can tell which lesson is for which swimmer.
  const perLessonSets = new Set(
    lessons.map((lesson) => [...lesson.swimmerFirstNames].sort().join("|")),
  );
  const showPerLessonSwimmers = perLessonSets.size > 1;

  return (
    <Section
      style={{
        borderTop: `1px solid ${emailTheme.color.cardBorder}`,
        borderBottom: `1px solid ${emailTheme.color.cardBorder}`,
        padding: "16px 0",
        margin: "20px 0",
      }}
    >
      <Text style={listLabelStyle(secondary)}>{label}</Text>
      <Text style={listTzHintStyle}>
        All times {LESSON_TIME_ZONE_LABEL === "Pacific Time" ? "Pacific" : LESSON_TIME_ZONE_LABEL}
      </Text>
      {lessons.map((lesson) => (
        <Text key={lesson.lessonId} style={listRowStyle}>
          <span style={{ color: emailTheme.color.text }}>
            {formatLocalDisplay(lesson.startsAtUtc)}
          </span>
          <span style={{ color: emailTheme.color.textSecondary, marginLeft: 8 }}>
            {lesson.durationMinutes} min · {batchLessonLocation(payload, lesson).name}
          </span>
          {showPerLessonSwimmers && lesson.swimmerFirstNames.length > 0 && (
            <span style={{ color: emailTheme.color.textSecondary, marginLeft: 8 }}>
              · {formatSwimmerList(lesson.swimmerFirstNames)}
            </span>
          )}
        </Text>
      ))}
    </Section>
  );
}

interface CopyInput {
  coach: string;
  swimmers: string;
  // "is" / "are" picked to agree with `swimmers` so the copy below
  // reads correctly whether the batch is for one swimmer or several.
  swimmerBe: "is" | "are";
  payload: BatchEmailPayload;
  lessons: BatchEmailLesson[];
  approvedCount: number;
  pendingCount: number;
  canceledCount: number;
  declinedCount: number;
}

function buildCopy(
  event: BatchEmailKind,
  input: CopyInput,
): { heading: string; intro: string; previewText: string; deepLinkPath: string } {
  const {
    coach,
    swimmers,
    swimmerBe,
    payload,
    lessons,
    approvedCount,
    pendingCount,
    canceledCount,
    declinedCount,
  } = input;
  const atPool = atBatchPool(payload, lessons);
  const modeWord = payload.mode === "weekly" ? "weekly " : "";
  const total = approvedCount + pendingCount + canceledCount;
  if (event === "batch_booked") {
    if (pendingCount === 0) {
      return {
        heading:
          approvedCount === 1
            ? `Your ${modeWord}lesson${atPool} is booked.`
            : `Your ${modeWord}lessons${atPool} are booked.`,
        intro: `${swimmers} ${swimmerBe} set for ${approvedCount} ${modeWord}${
          approvedCount === 1 ? "lesson" : "lessons"
        }${atPool}. The calendar invite is attached.`,
        previewText: `${approvedCount} ${modeWord}${
          approvedCount === 1 ? "lesson" : "lessons"
        } booked${atPool}.`,
        deepLinkPath: "/dashboard",
      };
    }
    if (approvedCount === 0) {
      return {
        heading: `${coach} will confirm your ${modeWord}${pendingCount === 1 ? "lesson" : "lessons"}.`,
        intro: `Your request for ${pendingCount} ${modeWord}${
          pendingCount === 1 ? "lesson" : "lessons"
        }${atPool} is in. ${coach} will approve ${pendingCount === 1 ? "it" : "each one"}.`,
        previewText: `${pendingCount} ${modeWord}${
          pendingCount === 1 ? "lesson" : "lessons"
        } waiting for ${coach}.`,
        deepLinkPath: "/dashboard",
      };
    }
    return {
      heading: `Your lessons${atPool}: ${approvedCount} confirmed, ${pendingCount} waiting.`,
      intro: `${approvedCount} ${modeWord}${
        approvedCount === 1 ? "lesson is" : "lessons are"
      } confirmed; ${pendingCount} ${
        pendingCount === 1 ? "needs" : "need"
      } ${coach}'s approval. The confirmed ${
        approvedCount === 1 ? "lesson has an invite" : "lessons have invites"
      } attached.`,
      previewText: `${total} lessons${atPool}: ${approvedCount} confirmed, ${pendingCount} waiting.`,
      deepLinkPath: "/dashboard",
    };
  }
  if (event === "batch_approved") {
    return {
      heading: `${coach} confirmed ${approvedCount} ${
        approvedCount === 1 ? "lesson" : "more lessons"
      }${atPool}.`,
      intro: `${swimmers} ${swimmerBe} set. ${
        approvedCount === 1 ? "A calendar invite is" : "Calendar invites are"
      } attached.`,
      previewText: `${coach} confirmed ${approvedCount} ${
        approvedCount === 1 ? "lesson" : "lessons"
      }${atPool}.`,
      deepLinkPath: "/dashboard",
    };
  }
  if (event === "batch_declined") {
    const requestWord = declinedCount === 1 ? "request" : "requests";
    const reason = payload.declined?.reason;
    return {
      heading: `Your lesson ${requestWord}${atPool} ${
        declinedCount === 1 ? "was" : "were"
      } not booked.`,
      intro: `${coach} was not able to confirm ${declinedCount} ${requestWord} for ${swimmers}${
        reason ? `: ${reason}` : ""
      }. You are welcome to try another slot.`,
      previewText: `${coach} was not able to confirm ${declinedCount} lesson ${requestWord}.`,
      deepLinkPath: "/dashboard/book",
    };
  }
  // batch_canceled
  return {
    heading: `${canceledCount} ${
      canceledCount === 1 ? "lesson" : "lessons"
    }${atPool} canceled.`,
    intro:
      `We canceled ${canceledCount} ${
        canceledCount === 1 ? "upcoming lesson" : "upcoming lessons"
      } for ${swimmers}. ${
        canceledCount === 1 ? "A cancellation is" : "Cancellations are"
      } attached so your calendar stays in sync.`,
    previewText: `${canceledCount} ${
      canceledCount === 1 ? "lesson" : "lessons"
    } canceled${atPool}.`,
    deepLinkPath: "/dashboard",
  };
}

function formatLocalDisplay(startsAtUtc: string): string {
  const date = new Date(startsAtUtc);
  const datePart = new Intl.DateTimeFormat("en-US", {
    timeZone: LESSON_TIME_ZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
  const timePart = new Intl.DateTimeFormat("en-US", {
    timeZone: LESSON_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
  // Timezone is pinned to the list header ("All times Pacific") above
  // each LessonList, so we don't repeat it on every row.
  return `${datePart} at ${timePart}`;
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

const noteStyle = {
  fontSize: "13px",
  lineHeight: "20px",
  color: emailTheme.color.textSecondary,
  margin: "12px 0",
  fontStyle: "italic",
} as const;

function listLabelStyle(secondary: boolean) {
  return {
    fontFamily: emailTheme.font.heading,
    fontSize: "14px",
    lineHeight: "18px",
    textTransform: "uppercase" as const,
    letterSpacing: "0.08em",
    color: secondary ? emailTheme.color.textSecondary : emailTheme.color.heading,
    margin: "0 0 8px",
  };
}

const listRowStyle = {
  fontSize: "15px",
  lineHeight: "22px",
  margin: "4px 0",
};

// Quiet "All times Pacific" line that sits under each list label so the
// rows below can drop their per-line "(Pacific Time)" suffix.
const listTzHintStyle = {
  fontSize: "12px",
  lineHeight: "16px",
  color: emailTheme.color.textSecondary,
  margin: "0 0 10px",
};
